import { prisma } from "@/lib/prisma";

// Sign-in attempt limit, shared by every server instance (17 Dec 2026).
//
// The old version kept counts in memory, which on Vercel meant each server
// instance had its own count and a new instance started from zero, so it
// barely limited anything. Counts now live in the LoginRateLimit table and
// are bumped with one atomic SQL statement, so two attempts at the same
// moment can't both read the old count.
//
// Two limits apply to every sign-in attempt:
//   - per email: 10 attempts per 15 minutes (guessing one account)
//   - per network address: 50 per 15 minutes (trying many accounts)
// A successful sign-in clears that email's count.

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_ATTEMPTS_PER_EMAIL = 10;
export const MAX_ATTEMPTS_PER_IP = 50;

export function emailKey(email: string): string {
  return `login-email:${email.trim().toLowerCase()}`;
}

export function ipKey(ip: string): string {
  return `login-ip:${ip}`;
}

// Vercel sets x-real-ip and puts the client first in x-forwarded-for.
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

// Counts this attempt and returns how many attempts the key has made in the
// current window (including this one).
export async function countAttempt(key: string, now = new Date()): Promise<number> {
  const resetAt = new Date(now.getTime() + LOGIN_WINDOW_MS);
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "LoginRateLimit" ("key", "count", "resetAt")
    VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "LoginRateLimit"."resetAt" <= ${now} THEN 1 ELSE "LoginRateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "LoginRateLimit"."resetAt" <= ${now} THEN ${resetAt} ELSE "LoginRateLimit"."resetAt" END
    RETURNING "count"
  `;
  return Number(rows[0]?.count ?? 1);
}

export async function isLoginRateLimited(email: string, ip: string, now = new Date()): Promise<boolean> {
  // Sweep long-expired rows now and then so the table stays small.
  if (Math.random() < 0.05) {
    await prisma.loginRateLimit
      .deleteMany({ where: { resetAt: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } } })
      .catch(() => {});
  }

  const [emailCount, ipCount] = await Promise.all([
    countAttempt(emailKey(email), now),
    countAttempt(ipKey(ip), now),
  ]);
  return emailCount > MAX_ATTEMPTS_PER_EMAIL || ipCount > MAX_ATTEMPTS_PER_IP;
}

export async function clearEmailAttempts(email: string): Promise<void> {
  await prisma.loginRateLimit.deleteMany({ where: { key: emailKey(email) } }).catch(() => {});
}
