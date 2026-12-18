import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { appUrl, sendEmail, type SendResult } from "@/lib/email/send";
import { renderEmail } from "@/lib/email/layout";

// 17 Dec 2026: "Forgot password" for Admin and User accounts. The root
// admin (Root admin) has no reset from outside the app; they change their
// password from the account menu once signed in.
//
// The emailed link carries a random token after "#", so it never reaches a
// server log or another site as a referrer. Only its SHA-256 is stored.
// A token works once, for 30 minutes, and asking again replaces it.

export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
export const RESET_REQUESTS_PER_EMAIL = 3; // per 15 minutes
export const RESET_REQUESTS_PER_IP = 20;

export function newResetToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashResetToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function looksLikeResetToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

export function resetLink(token: string, env: NodeJS.ProcessEnv = process.env): string {
  return `${appUrl(env)}/reset-password#token=${token}`;
}

/** Issues a fresh token for the user, replacing any earlier unused ones. */
export async function issueResetToken(userId: string, now = new Date()): Promise<string> {
  const token = newResetToken();
  await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { userId, usedAt: null } }),
    prisma.passwordResetToken.create({
      data: { userId, tokenHash: hashResetToken(token), expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MS) },
    }),
  ]);
  return token;
}

/** The unused, unexpired token's row, or null. Doesn't use it up. */
export async function findUsableToken(token: string, now = new Date()) {
  if (!looksLikeResetToken(token)) return null;
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    include: {
      user: {
        select: { id: true, email: true, name: true, role: true, isRootAdmin: true, active: true, deletedAt: true },
      },
    },
  });
  if (!row || row.usedAt || row.expiresAt <= now) return null;
  return row;
}

export async function sendResetEmail(user: { email: string; name: string }, token: string): Promise<SendResult> {
  const link = resetLink(token);
  const { text, html } = renderEmail({
    greeting: `Hi ${user.name},`,
    paragraphs: [
      "Someone asked to reset the password for your Food Monk ERP account. If it was you, use the button below to choose a new password. The link works once and stops working after 30 minutes.",
      "If you didn't ask for this, you can ignore this email. Your password stays the same.",
    ],
    button: { label: "Choose a new password", url: link },
  });
  const result = await sendEmail({ to: user.email, subject: "Reset your Food Monk ERP password", text, html });

  // For local testing only: with no email service set up, print the link
  // to the server console. Never in production.
  if (!result.sent && result.reason === "not_configured" && process.env.NODE_ENV !== "production") {
    console.info(`[password reset] email not configured; link for ${user.email}: ${link}`);
  }
  return result;
}
