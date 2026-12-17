import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/security/origin";
import { clientIp, countAttempt } from "@/lib/security/rate-limit";
import { hashPassword } from "@/lib/auth/password";
import { checkNewPassword } from "@/lib/auth/password-policy";
import { revokeAllSessionsForUser } from "@/lib/auth/session";
import { clearEmailAttempts } from "@/lib/security/rate-limit";
import { canResetPasswordByEmail } from "@/lib/auth/account-type";
import { findUsableToken, hashResetToken } from "@/lib/auth/password-reset";
import { logAudit } from "@/lib/audit";
import { requestMeta } from "@/lib/auth/sign-in-log";

// 17 Dec 2026: step two of "Forgot password". With only a token it says
// whether the link still works (so the page can say so up front); with a
// new password too, it sets it, uses the link up and signs the account out
// everywhere. It doesn't sign this browser in: the person signs in with
// the new password, including their two-step code if they use one.
const bodySchema = z.object({
  token: z.string().min(1).max(100),
  password: z.string().max(500).optional(),
});

const EXPIRED = "This link has expired or has already been used. Ask for a new one from the sign-in page.";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: EXPIRED, expired: true }, { status: 400 });
  }
  const { token, password } = parsed.data;

  // Guessing tokens is hopeless (256 random bits), but cap tries anyway.
  if ((await countAttempt(`reset-confirm:ip:${clientIp(request.headers)}`)) > 30) {
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }

  const row = await findUsableToken(token);
  const user = row?.user;
  if (!row || !user || !user.active || user.deletedAt || !canResetPasswordByEmail(user)) {
    return NextResponse.json({ error: EXPIRED, expired: true }, { status: 400 });
  }

  if (password === undefined) {
    return NextResponse.json({ ok: true, email: user.email });
  }

  const problems = checkNewPassword(password, { email: user.email, name: user.name });
  if (problems.length > 0) {
    return NextResponse.json({ error: problems.join(" "), problems }, { status: 400 });
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();
  const used = await prisma.$transaction(async (tx) => {
    // Uses the link up only if nobody else did first (two tabs, a replay).
    const claim = await tx.passwordResetToken.updateMany({
      where: { tokenHash: hashResetToken(token), usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claim.count !== 1) return false;
    await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
    return true;
  });
  if (!used) {
    return NextResponse.json({ error: EXPIRED, expired: true }, { status: 400 });
  }

  await revokeAllSessionsForUser(user.id);
  await clearEmailAttempts(user.email);
  await logAudit({
    actorId: user.id,
    action: "auth.password_reset",
    targetType: "User",
    targetId: user.id,
    after: { email: user.email, ...requestMeta(request.headers) },
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
