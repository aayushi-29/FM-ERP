import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { confirmCurrentPassword, reauthErrorBody } from "@/lib/auth/reauth";
import { replaceBackupCodes } from "@/lib/auth/two-step";
import { logAudit } from "@/lib/audit";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";

// Makes ten new backup codes and cancels the old ones. Needs the password.
const bodySchema = z.object({ currentPassword: z.string().min(1).max(500) });

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    const user = await requireRole(["ADMIN"]);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Enter your current password." }, { status: 400 });

    const check = await confirmCurrentPassword(user, parsed.data.currentPassword, request);
    if (check !== "ok") {
      const { body, status } = reauthErrorBody(check);
      return NextResponse.json(body, { status });
    }

    const record = await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true } });
    if (!record?.totpEnabledAt) {
      return NextResponse.json({ error: "Turn on two-step sign-in first." }, { status: 409 });
    }

    const backupCodes = await prisma.$transaction(async (tx) => {
      const codes = await replaceBackupCodes(user.id, tx);
      await logAudit(
        { actorId: user.id, action: "auth.backup_codes_replaced", targetType: "User", targetId: user.id },
        tx
      );
      return codes;
    });
    return NextResponse.json({ ok: true, backupCodes });
  } catch (err) {
    return errorResponse(err);
  }
}
