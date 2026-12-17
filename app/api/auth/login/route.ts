import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyPassword, burnPasswordCheckTime, hashPassword, needsRehash } from "@/lib/auth/password";
import { cookies } from "next/headers";
import { createSession, destroySession, setSessionCookie, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/security/origin";
import { createTwoStepChallenge } from "@/lib/auth/two-step";
import { isLoginRateLimited, clearEmailAttempts, clientIp } from "@/lib/security/rate-limit";
import { logSignIn, logSignInFailure } from "@/lib/auth/sign-in-log";
import { accountTypeLabel, accountTypeOf } from "@/lib/auth/account-type";

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
  // 17 Dec 2026: which kind of account the person chose on the sign-in
  // screen. Checked against the account below; it grants nothing.
  accountType: z.enum(["root", "admin", "user"]),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose an account type, then enter your email and password." }, { status: 400 });
  }
  const { email, password, accountType } = parsed.data;

  // Rate-limited per email and, more loosely, per network address, with
  // counts kept in the database so every server instance shares them
  // (lib/security/rate-limit.ts). The per-address limit is generous so a
  // shared office connection doesn't lock out everyone behind it.
  if (await isLoginRateLimited(email, clientIp(request.headers))) {
    await logSignInFailure(email, "rate_limited", null);
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429 }
    );
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  // Same generic error whether the email doesn't exist or the password is
  // wrong, and the same response shape either way — don't let a timing or
  // message difference reveal which emails are registered.
  const genericError = NextResponse.json(
    { error: "Invalid email or password" },
    { status: 401 }
  );

  if (!user || !user.active || user.deletedAt) {
    // Spend the same bcrypt time as a real check (lib/auth/password.ts).
    await burnPasswordCheckTime(password);
    await logSignInFailure(email, user ? "inactive_account" : "unknown_email", user);
    return genericError;
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    await logSignInFailure(email, "wrong_password", user);
    return genericError;
  }

  // Only told once the password is right, so it reveals nothing to someone
  // guessing. The person simply picked the wrong option above the form.
  const actualType = accountTypeOf(user);
  if (actualType !== accountType) {
    await logSignInFailure(email, "wrong_account_type", user);
    return NextResponse.json(
      {
        error: `This is not ${accountType === "admin" ? "an" : "a"} ${accountTypeLabel(accountType)} account. Choose ${accountTypeLabel(actualType)} and sign in again.`,
        accountType: actualType,
      },
      { status: 401 }
    );
  }

  // Upgrade an older, weaker hash now that we have the correct password.
  // Best-effort: a failed upgrade must not block a valid sign-in.
  if (needsRehash(user.passwordHash)) {
    const upgraded = await hashPassword(password);
    await prisma.user
      .update({ where: { id: user.id }, data: { passwordHash: upgraded } })
      .catch(() => {});
  }

  // 17 Dec 2026: an admin with two-step sign-in turned on isn't signed in
  // yet. The browser gets a short-lived challenge and must send the code
  // from their app (or a backup code) to /api/auth/two-step/verify.
  // Attempts for this email aren't cleared until that step succeeds.
  if (user.totpEnabledAt && user.totpSecretEnc) {
    const challenge = await createTwoStepChallenge(user.id);
    return NextResponse.json({ twoStepRequired: true, challenge });
  }

  // A fresh sign-in never reuses whatever session this browser held before
  // (e.g. someone else's on a shared computer): end that one first.
  const previousToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (previousToken) await destroySession(previousToken);

  await clearEmailAttempts(email);

  const token = await createSession(user.id);
  await setSessionCookie(token);
  await logSignIn(user);

  return NextResponse.json({
    user: { id: user.id, name: user.name, role: user.role },
  });
}
