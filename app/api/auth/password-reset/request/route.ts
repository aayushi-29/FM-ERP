import { NextResponse, after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/security/origin";
import { clientIp, countAttempt } from "@/lib/security/rate-limit";
import { canResetPasswordByEmail } from "@/lib/auth/account-type";
import {
  RESET_REQUESTS_PER_EMAIL,
  RESET_REQUESTS_PER_IP,
  issueResetToken,
  sendResetEmail,
} from "@/lib/auth/password-reset";
import { emailConfigured } from "@/lib/email/send";
import { logAudit } from "@/lib/audit";
import { requestMeta } from "@/lib/auth/sign-in-log";

// 17 Dec 2026: step one of "Forgot password". The answer is the same
// whether or not the email has an account, and the lookup and email happen
// after the response is sent, so neither the words nor the timing give it
// away. The root admin never gets a link (lib/auth/account-type.ts).
const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

const DONE_MESSAGE =
  "If an Admin or User account uses that email, we've sent it a link to choose a new password. The link works for 30 minutes.";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the email address you sign in with." }, { status: 400 });
  }
  const { email } = parsed.data;
  const ip = clientIp(request.headers);

  const [emailCount, ipCount] = await Promise.all([
    countAttempt(`reset:email:${email}`),
    countAttempt(`reset:ip:${ip}`),
  ]);
  if (emailCount > RESET_REQUESTS_PER_EMAIL || ipCount > RESET_REQUESTS_PER_IP) {
    return NextResponse.json({ error: "Too many requests. Try again in 15 minutes." }, { status: 429 });
  }

  const meta = requestMeta(request.headers);

  after(async () => {
    try {
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, name: true, role: true, isMainAdmin: true, active: true, deletedAt: true },
      });

      if (!user || !user.active || user.deletedAt) {
        await logAudit({
          actorId: null,
          action: "auth.password_reset_requested",
          targetType: "Auth",
          targetId: "unknown",
          after: { email, result: user ? "inactive_account" : "no_account", ...meta },
        });
        return;
      }

      if (!canResetPasswordByEmail(user)) {
        await logAudit({
          actorId: user.id,
          action: "auth.password_reset_refused",
          targetType: "User",
          targetId: user.id,
          after: { email, reason: "root_admin", ...meta },
        });
        return;
      }

      const token = await issueResetToken(user.id);
      const sent = await sendResetEmail(user, token);
      await logAudit({
        actorId: user.id,
        action: "auth.password_reset_requested",
        targetType: "User",
        targetId: user.id,
        after: { email, emailSent: sent.sent, ...(sent.sent ? {} : { reason: sent.reason }), ...meta },
      });
    } catch (err) {
      console.error("[password reset] request failed:", err instanceof Error ? err.message : "unknown error");
    }
  });

  // Saying email isn't set up reveals nothing about any account, and saves
  // people waiting for a message that won't come.
  return NextResponse.json({ ok: true, message: DONE_MESSAGE, emailReady: emailConfigured() });
}
