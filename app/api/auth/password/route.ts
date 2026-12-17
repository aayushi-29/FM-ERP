import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/rbac";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { checkNewPassword } from "@/lib/auth/password-policy";
import { createSession, revokeAllSessionsForUser, setSessionCookie } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { isSameOrigin } from "@/lib/security/origin";
import { clientIp, isLoginRateLimited } from "@/lib/security/rate-limit";
import { errorResponse } from "@/lib/api/respond";
import { verifySecondFactor } from "@/lib/auth/two-step";

// 17 Dec 2026: lets a signed-in person change their own password.
// They must give the current one (so a borrowed, unlocked screen isn't
// enough), the new one must pass lib/auth/password-policy.ts, and every
// other session for the account ends, so a device someone else is using
// is signed out. This browser gets a fresh session.
// If the person has two-step sign-in on, a code from their app (or a
// backup code) is needed too, the same as for signing in.
const bodySchema = z.object({
  currentPassword: z.string().min(1).max(500),
  newPassword: z.string().min(1).max(500),
  code: z.string().trim().max(20).optional(),
});

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }

    const user = await requireUser();
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter your current password and a new password." }, { status: 400 });
    }
    const { currentPassword, newPassword, code } = parsed.data;

    // Guessing the current password here counts against the same limit as
    // the sign-in form, so this page can't be used to get round it.
    if (await isLoginRateLimited(user.email, clientIp(request.headers))) {
      return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
    }

    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, passwordHash: true, totpSecretEnc: true, totpLastStep: true, totpEnabledAt: true },
    });
    if (!record || !(await verifyPassword(currentPassword, record.passwordHash))) {
      return NextResponse.json({ error: "Your current password isn't right." }, { status: 400 });
    }

    if (newPassword === currentPassword) {
      return NextResponse.json({ error: "Choose a password you haven't been using." }, { status: 400 });
    }
    const problems = checkNewPassword(newPassword, { email: user.email, name: user.name });
    if (problems.length > 0) {
      return NextResponse.json({ error: problems.join(" "), problems }, { status: 400 });
    }

    if (record.totpEnabledAt && record.totpSecretEnc) {
      if (!code) {
        return NextResponse.json(
          { error: "Enter the 6-digit code from your authenticator app.", twoStepRequired: true },
          { status: 400 }
        );
      }
      const second = await verifySecondFactor(record, code).catch(() => ({ ok: false as const }));
      if (!second.ok) {
        return NextResponse.json(
          { error: "That code isn't right. Try the newest code in your app.", twoStepRequired: true },
          { status: 400 }
        );
      }
    }

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await logAudit(
        { actorId: user.id, action: "PASSWORD_CHANGED", targetType: "User", targetId: user.id },
        tx
      );
    });

    await revokeAllSessionsForUser(user.id);
    const token = await createSession(user.id);
    await setSessionCookie(token);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
