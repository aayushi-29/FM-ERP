import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { cookies } from "next/headers";
import { encryptTotpSecret, decryptTotpSecret, replaceBackupCodes } from "@/lib/auth/two-step";
import { verifyTotp } from "@/lib/auth/totp";
import { logAudit } from "@/lib/audit";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { createHash } from "crypto";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";

// Step 2: the admin types the code their app now shows. If it's right,
// two-step is on from the next sign-in, ten backup codes are made and shown
// once, and every other session for the account ends.
const bodySchema = z.object({ code: z.string().trim().min(6).max(12) });

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    const user = await requireRole(["ADMIN"]);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Enter the six-digit code from your app." }, { status: 400 });

    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { totpPendingSecretEnc: true, totpEnabledAt: true },
    });
    if (record?.totpEnabledAt) {
      return NextResponse.json({ error: "Two-step sign-in is already on." }, { status: 409 });
    }
    if (!record?.totpPendingSecretEnc) {
      return NextResponse.json({ error: "Start the setup again to get a new QR code." }, { status: 400 });
    }

    const secret = decryptTotpSecret(record.totpPendingSecretEnc);
    const step = verifyTotp(secret, parsed.data.code);
    if (step === null) {
      return NextResponse.json({ error: "That code isn't right. Check the app shows Food Monk ERP and try the newest code." }, { status: 400 });
    }

    const currentToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const currentHash = currentToken ? createHash("sha256").update(currentToken).digest("hex") : "";

    const backupCodes = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          totpSecretEnc: encryptTotpSecret(secret),
          totpPendingSecretEnc: null,
          totpEnabledAt: new Date(),
          totpLastStep: step,
        },
      });
      const codes = await replaceBackupCodes(user.id, tx);
      // Other devices signed in with only the password are signed out.
      await tx.session.deleteMany({ where: { userId: user.id, NOT: { tokenHash: currentHash } } });
      await logAudit(
        { actorId: user.id, action: "auth.two_step_enabled", targetType: "User", targetId: user.id },
        tx
      );
      return codes;
    });

    return NextResponse.json({ ok: true, backupCodes });
  } catch (err) {
    return errorResponse(err);
  }
}
