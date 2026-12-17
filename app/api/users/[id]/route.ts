import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { revokeAllSessionsForUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";
import { canDeleteUser, canUpdateUser } from "@/lib/users/permissions";

const ROLE_VALUES = ["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"] as const;

// Email and password are deliberately not editable here: nobody changes
// another person's sign-in details through this route, main admin included.
const updateUserSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    role: z.enum(ROLE_VALUES).optional(),
    active: z.boolean().optional(),
    clientOrgId: z.string().cuid().nullable().optional(),
    isMainAdmin: z.boolean().optional(),
  })
  .strict();

const TARGET_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  active: true,
  isMainAdmin: true,
  deletedAt: true,
  clientOrgId: true,
} as const;

// Thrown inside a transaction to roll it back when, after the write, the
// app would be left with no main admin or no active Admin (two Admins
// acting at once can't both slip past the earlier checks).
class InvariantError extends Error {}

async function assertInvariants(tx: Prisma.TransactionClient) {
  const [mainAdmins, activeAdmins] = await Promise.all([
    tx.user.count({ where: { isMainAdmin: true, role: "ADMIN", active: true, deletedAt: null } }),
    tx.user.count({ where: { role: "ADMIN", active: true, deletedAt: null } }),
  ]);
  if (mainAdmins === 0) throw new InvariantError("There must always be an active main admin");
  if (activeAdmins === 0) throw new InvariantError("Can't remove the last active Admin");
}

export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }

    const actor = await requireRole(["ADMIN"]);
    const json = await request.json().catch(() => null);
    const input = updateUserSchema.parse(json);

    const target = await prisma.user.findUnique({ where: { id: params.id }, select: TARGET_SELECT });
    if (!target) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const mainAdmins = await prisma.user.count({
      where: { isMainAdmin: true, role: "ADMIN", active: true, deletedAt: null },
    });
    const decision = canUpdateUser(actor, target, input, { mainAdmins });
    if (!decision.ok) {
      return NextResponse.json({ error: decision.error }, { status: decision.status });
    }

    if (input.role === "CLIENT" && input.clientOrgId === undefined && !target.clientOrgId) {
      return NextResponse.json(
        { error: "clientOrgId is required when setting role to CLIENT" },
        { status: 400 }
      );
    }

    const before = {
      name: target.name,
      role: target.role,
      active: target.active,
      clientOrgId: target.clientOrgId,
      isMainAdmin: target.isMainAdmin,
    };

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.user.update({
        where: { id: target.id },
        data: {
          name: input.name,
          role: input.role,
          active: input.active,
          clientOrgId: input.clientOrgId,
          isMainAdmin: input.isMainAdmin,
        },
      });

      await assertInvariants(tx);

      const mainAdminChanged = input.isMainAdmin !== undefined && input.isMainAdmin !== target.isMainAdmin;
      await logAudit(
        {
          actorId: actor.id,
          action: mainAdminChanged
            ? result.isMainAdmin
              ? "user.main_admin_granted"
              : "user.main_admin_removed"
            : "USER_UPDATED",
          targetType: "User",
          targetId: target.id,
          before,
          after: {
            name: result.name,
            role: result.role,
            active: result.active,
            clientOrgId: result.clientOrgId,
            isMainAdmin: result.isMainAdmin,
          },
        },
        tx
      );

      return result;
    });

    // Decision #9: offboarding (active -> false) revokes access immediately.
    // A role change also revokes sessions — the session's cached scope
    // shouldn't outlive the permission change that invalidated it.
    if (input.active === false || (input.role && input.role !== target.role)) {
      await revokeAllSessionsForUser(target.id);
    }

    return NextResponse.json({
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        active: updated.active,
        isMainAdmin: updated.isMainAdmin,
      },
    });
  } catch (err) {
    if (err instanceof InvariantError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return errorResponse(err);
  }
}

function isForeignKeyBlock(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2003" || err.code === "P2014");
}

// Delete (main admin only, lib/users/permissions.ts).
//
// A user with no history is removed for good. A user whose name is on
// projects, invoices, approvals or audit entries can't be removed without
// rewriting that history, so they are retired instead: the row stays so
// old records still show who did the work, but the account is marked
// deleted, deactivated, signed out everywhere, can't sign in (the password
// is replaced with something that can never match) and its email is freed
// so a new account can use it later. The audit entry keeps the old email.
export async function DELETE(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }

    const actor = await requireRole(["ADMIN"]);

    const target = await prisma.user.findUnique({ where: { id: params.id }, select: TARGET_SELECT });
    if (!target) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const decision = canDeleteUser(actor, target);
    if (!decision.ok) {
      return NextResponse.json({ error: decision.error }, { status: decision.status });
    }

    const before = { email: target.email, name: target.name, role: target.role, active: target.active };

    let mode: "removed" | "retired" = "removed";
    try {
      await prisma.$transaction(async (tx) => {
        // Safe to clear: an optional task assignee and in-app pings.
        await tx.task.updateMany({ where: { assigneeId: target.id }, data: { assigneeId: null } });
        await tx.notification.deleteMany({ where: { recipientId: target.id } });
        await tx.user.delete({ where: { id: target.id } });
        await assertInvariants(tx);

        // targetId is a plain string, not a foreign key, so this row
        // outlives the user it describes.
        await logAudit(
          {
            actorId: actor.id,
            action: "USER_DELETED",
            targetType: "User",
            targetId: target.id,
            before,
            after: { mode: "removed" },
          },
          tx
        );
      });
    } catch (err) {
      if (!isForeignKeyBlock(err)) throw err;
      mode = "retired";
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: {
            deletedAt: new Date(),
            active: false,
            isMainAdmin: false,
            email: `deleted-${target.id}@deleted.invalid`,
            // Not a bcrypt hash, so verifyPassword always refuses it.
            passwordHash: `!deleted:${randomBytes(16).toString("hex")}`,
          },
        });
        // Access scope only; the work they did stays on its own records.
        await tx.projectAssignment.deleteMany({ where: { userId: target.id } });
        await tx.task.updateMany({ where: { assigneeId: target.id }, data: { assigneeId: null } });
        await tx.notification.deleteMany({ where: { recipientId: target.id } });
        await assertInvariants(tx);
        await logAudit(
          {
            actorId: actor.id,
            action: "USER_DELETED",
            targetType: "User",
            targetId: target.id,
            before,
            after: { mode: "retired", note: "Kept as a name on past records; can no longer sign in" },
          },
          tx
        );
      });
    }

    await revokeAllSessionsForUser(target.id).catch(() => {});

    return NextResponse.json({ ok: true, mode });
  } catch (err) {
    if (err instanceof InvariantError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return errorResponse(err);
  }
}
