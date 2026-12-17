import type { Role } from "@prisma/client";

// 17 Dec 2026: who may manage which account. Pure functions so the rules
// are unit-tested on their own (tests/users/permissions.test.ts); the
// /api/users routes call them before every write, so hiding a button in
// the UI is never the only thing standing in the way.
//
// The rules, in plain words:
// - Only Admins manage users at all.
// - Only a main admin creates, changes or removes Admin accounts, grants or
//   removes main admin, and deletes any user.
// - Any Admin still creates and manages Project Lead, NPD and Client
//   accounts (activate, deactivate, change between those roles).
// - Nobody can change, deactivate, demote or delete a main admin while it
//   is one. A main admin first hands the flag over (there must always be at
//   least one main admin left), then the account becomes an ordinary Admin.
// - Nobody deletes or deactivates their own account.

export type Actor = { id: string; role: Role; isMainAdmin: boolean };
export type Target = { id: string; role: Role; isMainAdmin: boolean; active: boolean; deletedAt: Date | null };

export type Decision = { ok: true } | { ok: false; status: 403 | 404 | 409 | 400; error: string };

const OK: Decision = { ok: true };
const deny = (status: 403 | 404 | 409 | 400, error: string): Decision => ({ ok: false, status, error });

export function canCreateUser(actor: Actor, role: Role): Decision {
  if (actor.role !== "ADMIN") return deny(403, "Only Admins can add users");
  if (role === "ADMIN" && !actor.isMainAdmin) {
    return deny(403, "Only the main admin can add another Admin");
  }
  return OK;
}

export type UserChange = {
  name?: string;
  role?: Role;
  active?: boolean;
  clientOrgId?: string | null;
  isMainAdmin?: boolean;
};

export function canUpdateUser(
  actor: Actor,
  target: Target,
  change: UserChange,
  counts: { mainAdmins: number }
): Decision {
  if (actor.role !== "ADMIN") return deny(403, "Only Admins can change users");
  if (target.deletedAt) return deny(404, "User not found");

  const isSelf = actor.id === target.id;
  const roleChanges = change.role !== undefined && change.role !== target.role;
  const touchesAdmin = target.role === "ADMIN" || change.role === "ADMIN";

  if (target.isMainAdmin && !actor.isMainAdmin) {
    return deny(403, "Only a main admin can change the main admin's account");
  }
  if (touchesAdmin && !actor.isMainAdmin && !isSelf) {
    return deny(403, "Only the main admin can change Admin accounts");
  }
  if (touchesAdmin && roleChanges && !actor.isMainAdmin) {
    return deny(403, "Only the main admin can change Admin roles");
  }

  if (change.isMainAdmin !== undefined && change.isMainAdmin !== target.isMainAdmin) {
    if (!actor.isMainAdmin) return deny(403, "Only the main admin can grant or remove main admin");
    if (change.isMainAdmin) {
      const finalRole = change.role ?? target.role;
      const finalActive = change.active ?? target.active;
      if (finalRole !== "ADMIN" || !finalActive) {
        return deny(400, "Only an active Admin can be made main admin");
      }
    } else if (counts.mainAdmins <= 1) {
      return deny(409, "There must always be a main admin. Make another Admin main admin first");
    }
  }

  // A main admin stays an active Admin while it holds the flag.
  const keepsMainAdmin = change.isMainAdmin ?? target.isMainAdmin;
  if (keepsMainAdmin) {
    if (roleChanges) return deny(409, "Remove main admin from this account before changing its role");
    if (change.active === false) return deny(409, "Remove main admin from this account before deactivating it");
  }

  if (isSelf && change.active === false) return deny(400, "You can't deactivate your own account");

  return OK;
}

export function canDeleteUser(actor: Actor, target: Target): Decision {
  if (actor.role !== "ADMIN" || !actor.isMainAdmin) {
    return deny(403, "Only the main admin can delete users");
  }
  if (target.deletedAt) return deny(404, "User not found");
  if (actor.id === target.id) return deny(400, "You can't delete your own account");
  if (target.isMainAdmin) {
    return deny(409, "Remove main admin from this account before deleting it");
  }
  return OK;
}

// What the users page offers for one account card. Mirrors the checks
// above so a button is only shown when the server would allow it.
export function userCardAbilities(actor: Actor, target: Target) {
  const toggle = canUpdateUser(actor, target, { active: !target.active }, { mainAdmins: 2 });
  return {
    canToggleActive: toggle.ok,
    canDelete: canDeleteUser(actor, target).ok,
    canGrantMainAdmin:
      actor.isMainAdmin && !target.isMainAdmin && target.role === "ADMIN" && target.active && !target.deletedAt,
    canRemoveMainAdmin: actor.isMainAdmin && target.isMainAdmin,
  };
}
