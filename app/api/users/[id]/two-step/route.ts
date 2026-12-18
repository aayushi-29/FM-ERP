import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { canResetTwoStep, clearTwoStep } from "@/lib/auth/two-step";
import { logAudit } from "@/lib/audit";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";

// 17 Dec 2026: the Root admin turns off another admin's two-step sign-in,
// for an admin who lost both their phone and their backup codes. They sign
// in with the password and can set two-step up again. All their sessions
// end, and the reset is in the audit log.
export async function DELETE(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    const actor = await requireRole(["ADMIN"]);
    const target = await prisma.user.findUnique({
      where: { id: params.id },
      select: { id: true, email: true, isRootAdmin: true, deletedAt: true, totpEnabledAt: true },
    });
    if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

    const decision = canResetTwoStep(actor, target);
    if (!decision.ok) return NextResponse.json({ error: decision.error }, { status: decision.status });
    if (!target.totpEnabledAt) {
      return NextResponse.json({ error: "Two-step sign-in is already off for this account" }, { status: 409 });
    }

    await prisma.$transaction(async (tx) => {
      await clearTwoStep(target.id, tx);
      await tx.session.deleteMany({ where: { userId: target.id } });
      await logAudit(
        {
          actorId: actor.id,
          action: "auth.two_step_reset",
          targetType: "User",
          targetId: target.id,
          after: { email: target.email },
        },
        tx
      );
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
