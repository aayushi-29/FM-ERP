import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { clientIp, isLoginRateLimited } from "@/lib/security/rate-limit";

// 17 Dec 2026: asks for the current password again before a security
// change (two-step settings). Guesses count against the sign-in limit.
export type ReauthResult = "ok" | "wrong" | "rate_limited";

export async function confirmCurrentPassword(
  user: { id: string; email: string },
  password: string,
  request: Request
): Promise<ReauthResult> {
  if (await isLoginRateLimited(user.email, clientIp(request.headers))) return "rate_limited";
  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!record || !(await verifyPassword(password, record.passwordHash))) return "wrong";
  return "ok";
}

export function reauthErrorBody(result: Exclude<ReauthResult, "ok">) {
  return result === "rate_limited"
    ? { body: { error: "Too many attempts. Try again later." }, status: 429 }
    : { body: { error: "Your current password isn't right." }, status: 400 };
}
