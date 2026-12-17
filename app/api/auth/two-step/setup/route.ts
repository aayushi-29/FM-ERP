import { NextResponse } from "next/server";
import { z } from "zod";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { confirmCurrentPassword, reauthErrorBody } from "@/lib/auth/reauth";
import { encryptTotpSecret, isTwoStepAvailable } from "@/lib/auth/two-step";
import { formatSecretForDisplay, generateTotpSecret, totpUri } from "@/lib/auth/totp";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";

// Step 1 of turning on two-step sign-in: makes a new secret and returns it
// as a QR code for the authenticator app. Nothing changes for sign-in until
// /api/auth/two-step/enable gets a working code from the app.
const bodySchema = z.object({ currentPassword: z.string().min(1).max(500) });

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    const user = await requireRole(["ADMIN"]);
    if (!isTwoStepAvailable()) {
      return NextResponse.json({ error: "Two-step sign-in isn't switched on for this server yet." }, { status: 503 });
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Enter your current password." }, { status: 400 });

    const check = await confirmCurrentPassword(user, parsed.data.currentPassword, request);
    if (check !== "ok") {
      const { body, status } = reauthErrorBody(check);
      return NextResponse.json(body, { status });
    }

    const record = await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true } });
    if (record?.totpEnabledAt) {
      return NextResponse.json({ error: "Two-step sign-in is already on." }, { status: 409 });
    }

    const secret = generateTotpSecret();
    await prisma.user.update({
      where: { id: user.id },
      data: { totpPendingSecretEnc: encryptTotpSecret(secret) },
    });

    const uri = totpUri(secret, user.email);
    const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    return NextResponse.json({ secret: formatSecretForDisplay(secret), uri, qrSvg });
  } catch (err) {
    return errorResponse(err);
  }
}
