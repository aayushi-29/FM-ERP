import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession, destroySession, setSessionCookie, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import {
  deleteChallenge,
  findTwoStepChallenge,
  recordChallengeFailure,
  remainingBackupCodes,
  verifySecondFactor,
} from "@/lib/auth/two-step";
import { logSignIn, logSignInFailure } from "@/lib/auth/sign-in-log";
import { isSameOrigin } from "@/lib/security/origin";
import { clearEmailAttempts, clientIp, isLoginRateLimited } from "@/lib/security/rate-limit";

// 17 Dec 2026: the second half of an admin's sign-in when two-step is on
// (lib/auth/two-step.ts). The browser sends the challenge it got from
// /api/auth/login with the code from the authenticator app or a backup
// code. Every try counts against the same per-email limit as passwords, and
// each challenge allows five tries before the password is needed again.
const bodySchema = z.object({
  challenge: z.string().regex(/^[0-9a-f]{64}$/),
  code: z.string().trim().min(1).max(20),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the code from your app." }, { status: 400 });
  }

  const expired = NextResponse.json(
    { error: "This sign-in has timed out. Please enter your email and password again.", restart: true },
    { status: 401 }
  );

  const challenge = await findTwoStepChallenge(parsed.data.challenge);
  if (!challenge) return expired;

  const user = await prisma.user.findUnique({ where: { id: challenge.userId } });
  if (!user || !user.active || user.deletedAt || !user.totpEnabledAt) {
    await deleteChallenge(challenge.id);
    return expired;
  }

  if (await isLoginRateLimited(user.email, clientIp(request.headers))) {
    await logSignInFailure(user.email, "rate_limited", user);
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  let result;
  try {
    result = await verifySecondFactor(user, parsed.data.code);
  } catch {
    // The stored secret couldn't be read (for example MFA_ENCRYPTION_KEY
    // changed). Refuse rather than let anyone in; a backup code still works
    // because it doesn't need the key, and scripts/reset-two-step.ts is the
    // way back for the Root admin.
    result = { ok: false as const };
  }

  if (!result.ok) {
    await recordChallengeFailure(challenge.id);
    await logSignInFailure(user.email, "wrong_two_step_code", user);
    return NextResponse.json({ error: "That code isn't right. Try the newest code in your app." }, { status: 401 });
  }

  await deleteChallenge(challenge.id);

  const previousToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (previousToken) await destroySession(previousToken);
  await clearEmailAttempts(user.email);

  const token = await createSession(user.id);
  await setSessionCookie(token);
  await logSignIn(user, { twoStep: result.method });

  const backupCodesLeft = result.method === "backup_code" ? await remainingBackupCodes(user.id) : undefined;
  return NextResponse.json({
    user: { id: user.id, name: user.name, role: user.role },
    backupCodesLeft,
  });
}
