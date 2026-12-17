import { headers } from "next/headers";
import { logAudit } from "@/lib/audit";

// 17 Dec 2026: sign-ins, failed sign-ins and sign-outs go into the audit
// log under "Sign-ins & security" (lib/audit-categories.ts).
//
// What is stored: the email that was typed (lower-cased), the outcome, the
// IP address and browser the request came from. What is never stored: the
// password, or anything derived from it. Writing the row is best-effort, so
// a logging failure never blocks or slows down a real sign-in.

export type SignInFailureReason =
  | "unknown_email"
  | "wrong_password"
  | "inactive_account"
  | "wrong_account_type"
  | "rate_limited"
  | "wrong_two_step_code";

const MAX_EMAIL = 254;
const MAX_USER_AGENT = 200;

export function requestMeta(h: { get(name: string): string | null }) {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || h.get("x-real-ip")?.trim() || null;
  const userAgent = h.get("user-agent")?.slice(0, MAX_USER_AGENT) || null;
  return { ip, userAgent };
}

async function currentMeta() {
  try {
    return requestMeta(await headers());
  } catch {
    return { ip: null, userAgent: null };
  }
}

function cleanEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, MAX_EMAIL);
}

export async function logSignIn(
  user: { id: string; email: string },
  // e.g. { twoStep: "app" } when the sign-in also passed two-step.
  extra: Record<string, string> = {}
): Promise<void> {
  const meta = await currentMeta();
  await logAudit({
    actorId: user.id,
    action: "auth.sign_in",
    targetType: "User",
    targetId: user.id,
    after: { email: cleanEmail(user.email), ...extra, ...meta },
  }).catch(() => {});
}

export async function logSignInFailure(
  email: string,
  reason: SignInFailureReason,
  user: { id: string } | null
): Promise<void> {
  const meta = await currentMeta();
  await logAudit({
    // An unknown email has no account to point at.
    actorId: user?.id ?? null,
    action: "auth.sign_in_failed",
    targetType: user ? "User" : "Auth",
    targetId: user?.id ?? "unknown",
    after: { email: cleanEmail(email), reason, ...meta },
  }).catch(() => {});
}

export async function logSignOut(user: { id: string; email: string }): Promise<void> {
  const meta = await currentMeta();
  await logAudit({
    actorId: user.id,
    action: "auth.sign_out",
    targetType: "User",
    targetId: user.id,
    after: { email: cleanEmail(user.email), ...meta },
  }).catch(() => {});
}
