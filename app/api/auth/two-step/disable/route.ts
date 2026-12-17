import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { confirmCurrentPassword, reauthErrorBody } from "@/lib/auth/reauth";
import { clearTwoStep, verifySecondFactor } from "@/lib/auth/two-step";
import { logAudit } from "@/lib/audit";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";

// Turning two-step off needs both the password and a current code (or a
// backup code), so a borrowed, unlocked laptop isn't enough.
const bodySchema = z.object({
  currentPassword: z.string().min(1).max(500),
  code: z.string().trim().min(1).max(20),
});

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    const user = await requireRole(["ADMIN"]);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter your current password and a code from your app." }, { status: 400 });
    }

    const check = await confirmCurrentPassword(user, parsed.data.currentPassword, request);
    if (check !== "ok") {
      const { body, status } = reauthErrorBody(check);
      return NextResponse.json(body, { status });
    }

    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, totpSecretEnc: true, totpLastStep: true, totpEnabledAt: true },
    });
    if (!record?.totpEnabledAt) {
      return NextResponse.json({ error: "Two-step sign-in is already off." }, { status: 409 });
    }
    const result = await verifySecondFactor(record, parsed.data.code).catch(() => ({ ok: false as const }));
    if (!result.ok) {
      return NextResponse.json({ error: "That code isn't right." }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await clearTwoStep(user.id, tx);
      await logAudit(
        { actorId: user.id, action: "auth.two_step_disabled", targetType: "User", targetId: user.id },
        tx
      );
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
