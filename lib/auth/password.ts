import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

// Cost factor 12: deliberately above bcryptjs's default (10) for an app that
// holds client financial and formulation data. Revisit only with a measured
// reason (e.g. login latency under real load), not by default.
const SALT_ROUNDS = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

// 17 Dec 2026: only a real bcrypt hash can ever match. A value that isn't
// one (e.g. a row someone typed into the database by hand) fails closed —
// there is deliberately no plain-text comparison fallback anywhere.
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export function isBcryptHash(value: string): boolean {
  return BCRYPT_HASH.test(value);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (!isBcryptHash(hash)) return false;
  return bcrypt.compare(plain, hash);
}

// True when a stored hash was made with a lower cost than SALT_ROUNDS (or
// isn't bcrypt at all). The login route re-hashes the password the user
// just typed correctly, so raising SALT_ROUNDS later upgrades every
// account on its next sign-in without anyone resetting a password.
export function needsRehash(hash: string): boolean {
  if (!isBcryptHash(hash)) return true;
  return bcrypt.getRounds(hash) < SALT_ROUNDS;
}

// bcrypt only uses the first 72 bytes of a password; anything after that
// would silently not count. New passwords longer than this are refused.
export const MAX_PASSWORD_BYTES = 72;

export function isPasswordWithinBcryptLimit(plain: string): boolean {
  return Buffer.byteLength(plain, "utf8") <= MAX_PASSWORD_BYTES;
}

// 17 Dec 2026: when the email is unknown or the account is inactive, the
// login route still runs one full bcrypt comparison (against a throwaway
// hash made once per server instance, at the same cost factor), so those
// answers take as long as a wrong password does and response time can't
// be used to find out which emails have accounts.
let dummyHash: Promise<string> | null = null;

export async function burnPasswordCheckTime(plain: string): Promise<void> {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString("hex"), SALT_ROUNDS);
  await bcrypt.compare(plain, await dummyHash);
}

// Minimum bar enforced server-side at signup/password-change time — never
// trust a client-side check alone. Food Monk should confirm this is enough
// or whether a stricter policy (length + complexity + breach-list check) is
// wanted before go-live.
export function isPasswordStrongEnough(plain: string): boolean {
  return plain.length >= 10;
}
