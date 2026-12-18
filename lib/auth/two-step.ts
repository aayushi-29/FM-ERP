import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from "crypto";
import { prisma } from "@/lib/prisma";
import { verifyTotp } from "@/lib/auth/totp";

// 17 Dec 2026: two-step sign-in for Admin accounts. After the password, an
// admin who has turned it on must also give the six-digit code from their
// authenticator app, or one of ten single-use backup codes.
//
// - It is opt-in per admin, from /account/two-step. Nobody is forced into
//   it, so turning it on can never lock out the Root admin by surprise.
// - The app secret is stored encrypted (AES-256-GCM) with the server key
//   MFA_ENCRYPTION_KEY, so a copy of the database alone can't produce codes.
//   Without that key set, the setup page says it isn't available.
// - Recovery, in order: a backup code; the Root admin resets another
//   admin's two-step from the Users page; for the Root admin's own account,
//   someone with database access runs scripts/reset-two-step.ts.
// - Backup codes are random (about 40 bits each) and stored only as SHA-256
//   hashes; each works once.

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_CHALLENGE_ATTEMPTS = 5;
export const BACKUP_CODE_COUNT = 10;
const BACKUP_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"; // no 0/o, 1/l/i

export class TwoStepNotConfiguredError extends Error {
  constructor() {
    super("Two-step sign-in isn't set up on this server (MFA_ENCRYPTION_KEY is missing).");
  }
}

function encryptionKey(): Buffer | null {
  const raw = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (!raw || raw.length < 32) return null;
  return createHash("sha256").update(raw).digest();
}

export function isTwoStepAvailable(): boolean {
  return encryptionKey() !== null;
}

export function encryptTotpSecret(secret: string): string {
  const key = encryptionKey();
  if (!key) throw new TwoStepNotConfiguredError();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}

export function decryptTotpSecret(stored: string): string {
  const key = encryptionKey();
  if (!key) throw new TwoStepNotConfiguredError();
  if (!stored.startsWith("v1:")) throw new Error("Unknown secret format");
  const raw = Buffer.from(stored.slice(3), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizeBackupCode(input: string): string {
  return input.toLowerCase().replace(/[\s-]/g, "");
}

export function hashBackupCode(input: string): string {
  return sha256(`fm-backup:${normalizeBackupCode(input)}`);
}

/** Ten new codes, shown to the admin once, as "abcd-efgh". */
export function generateBackupCodes(count = BACKUP_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const chars = Array.from({ length: 8 }, () => BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)]).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
}

/** Replaces an admin's backup codes; returns the new ones in plain text. */
export async function replaceBackupCodes(
  userId: string,
  db: Pick<typeof prisma, "mfaBackupCode"> = prisma
): Promise<string[]> {
  const codes = generateBackupCodes();
  await db.mfaBackupCode.deleteMany({ where: { userId } });
  await db.mfaBackupCode.createMany({
    data: codes.map((code) => ({ userId, codeHash: hashBackupCode(code) })),
  });
  return codes;
}

export type SecondFactorResult = { ok: true; method: "app" | "backup_code" } | { ok: false };

/**
 * Checks a code from the authenticator app or a backup code for a user who
 * has two-step turned on, and records its use so it can't be replayed.
 */
export async function verifySecondFactor(
  user: { id: string; totpSecretEnc: string | null; totpLastStep: number | null },
  input: string,
  now: Date = new Date()
): Promise<SecondFactorResult> {
  const trimmed = input.trim();
  if (!user.totpSecretEnc || !trimmed) return { ok: false };

  if (/^\d[\d\s]*$/.test(trimmed)) {
    const secret = decryptTotpSecret(user.totpSecretEnc);
    const step = verifyTotp(secret, trimmed, now, user.totpLastStep);
    if (step === null) return { ok: false };
    // Conditional update: two requests racing with the same code can't both win.
    const { count } = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    return count === 1 ? { ok: true, method: "app" } : { ok: false };
  }

  const { count } = await prisma.mfaBackupCode.updateMany({
    where: { userId: user.id, codeHash: hashBackupCode(trimmed), usedAt: null },
    data: { usedAt: now },
  });
  return count === 1 ? { ok: true, method: "backup_code" } : { ok: false };
}

export async function remainingBackupCodes(userId: string): Promise<number> {
  return prisma.mfaBackupCode.count({ where: { userId, usedAt: null } });
}

/** Starts the code step of a sign-in, after the password was right. Returns the token for the browser. */
export async function createTwoStepChallenge(userId: string, now: Date = new Date()): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await prisma.mfaChallenge.deleteMany({ where: { OR: [{ userId }, { expiresAt: { lt: now } }] } });
  await prisma.mfaChallenge.create({
    data: { userId, tokenHash: sha256(token), expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS) },
  });
  return token;
}

export async function findTwoStepChallenge(token: string, now: Date = new Date()) {
  const challenge = await prisma.mfaChallenge.findUnique({ where: { tokenHash: sha256(token) } });
  if (!challenge || challenge.expiresAt < now || challenge.attempts >= MAX_CHALLENGE_ATTEMPTS) return null;
  return challenge;
}

export async function recordChallengeFailure(id: string): Promise<void> {
  await prisma.mfaChallenge.update({ where: { id }, data: { attempts: { increment: 1 } } }).catch(() => {});
}

export async function deleteChallenge(id: string): Promise<void> {
  await prisma.mfaChallenge.deleteMany({ where: { id } });
}

/** Turns two-step off for a user and removes everything that belongs to it. */
export async function clearTwoStep(
  userId: string,
  db: Pick<typeof prisma, "user" | "mfaBackupCode" | "mfaChallenge"> = prisma
): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: { totpSecretEnc: null, totpPendingSecretEnc: null, totpEnabledAt: null, totpLastStep: null },
  });
  await db.mfaBackupCode.deleteMany({ where: { userId } });
  await db.mfaChallenge.deleteMany({ where: { userId } });
}

/**
 * Who may turn off another admin's two-step sign-in (when they've lost
 * their phone and backup codes): only the Root admin, never for their own
 * account (they use their own settings) and never for another Root admin
 * (that account first hands the main-admin flag over, like every other
 * change to the Root admin). A Root admin locked out of their own account
 * uses scripts/reset-two-step.ts.
 */
export function canResetTwoStep(
  actor: { id: string; role: string; isRootAdmin: boolean },
  target: { id: string; isRootAdmin: boolean; deletedAt: Date | null }
): { ok: true } | { ok: false; status: 403 | 400; error: string } {
  if (actor.role !== "ADMIN" || !actor.isRootAdmin) {
    return { ok: false, status: 403, error: "Only the Root admin can reset someone's two-step sign-in" };
  }
  if (actor.id === target.id) {
    return { ok: false, status: 400, error: "Turn off your own two-step sign-in from Account security" };
  }
  if (target.isRootAdmin) {
    return { ok: false, status: 403, error: "A Root admin's two-step sign-in can't be reset from here" };
  }
  if (target.deletedAt) return { ok: false, status: 400, error: "This account has been deleted" };
  return { ok: true };
}
