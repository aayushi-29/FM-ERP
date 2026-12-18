import type { Role } from "@prisma/client";

// Who may manage which account. Pure functions so the rules are
// unit-tested on their own (tests/users/permissions.test.ts); the
// /api/users routes call them before every write, so hiding a button in
// the UI is never the only thing standing in the way.
//
// 18 Dec 2026: there is one Root admin (admin@gmail.com for now), and
// nothing in the app can make or unmake one. The rules, in plain words:
// - Only Admins manage users at all.
// - The Root admin can add, change, deactivate and delete every other
//   account, Admins included.
// - Nobody can change, deactivate, demote or delete the Root admin's
//   account, and the Root admin can't deactivate, demote or delete itself
//   either. (It can still edit its own name and change its own password.)
// - Other Admins create and manage Project Lead, NPD and Client accounts
//   (activate, deactivate, change between those roles), but can't touch
//   Admin accounts other than their own, and can't delete anyone.
// - Nobody deletes or deactivates their own account.

export type Actor = { id: string; role: Role; isRootAdmin: boolean };
export type Target = { id: string; role: Role; isRootAdmin: boolean; active: boolean; deletedAt: Date | null };

export type Decision = { ok: true } | { ok: false; status: 403 | 404 | 409 | 400; error: string };

const OK: Decision = { ok: true };
const deny = (status: 403 | 404 | 409 | 400, error: string): Decision => ({ ok: false, status, error });

const isRoot = (u: { role: Role; isRootAdmin: boolean }) => u.role === "ADMIN" && u.isRootAdmin;

export function canCreateUser(actor: Actor, role: Role): Decision {
  if (actor.role !== "ADMIN") return deny(403, "Only Admins can add users");
  if (role === "ADMIN" && !isRoot(actor)) {
    return deny(403, "Only the Root admin can add another Admin");
  }
  return OK;
}

export type UserChange = {
  name?: string;
  role?: Role;
  active?: boolean;
  clientOrgId?: string | null;
};

export function canUpdateUser(actor: Actor, target: Target, change: UserChange): Decision {
  if (actor.role !== "ADMIN") return deny(403, "Only Admins can change users");
  if (target.deletedAt) return deny(404, "User not found");

  const isSelf = actor.id === target.id;
  const roleChanges = change.role !== undefined && change.role !== target.role;
  const touchesAdmin = target.role === "ADMIN" || change.role === "ADMIN";

  if (target.isRootAdmin) {
    if (!isSelf) return deny(403, "Nobody can change the Root admin's account");
    if (roleChanges) return deny(409, "The Root admin's role can't be changed");
    if (change.active === false) return deny(409, "The Root admin can't be deactivated");
    return OK;
  }

  if (touchesAdmin && !isRoot(actor) && !isSelf) {
    return deny(403, "Only the Root admin can change Admin accounts");
  }
  if (touchesAdmin && roleChanges && !isRoot(actor)) {
    return deny(403, "Only the Root admin can change Admin roles");
  }
  if (isSelf && change.active === false) return deny(400, "You can't deactivate your own account");

  return OK;
}

export function canDeleteUser(actor: Actor, target: Target): Decision {
  if (!isRoot(actor)) return deny(403, "Only the Root admin can delete users");
  if (target.deletedAt) return deny(404, "User not found");
  if (target.isRootAdmin) return deny(409, "The Root admin's account can't be deleted");
  if (actor.id === target.id) return deny(400, "You can't delete your own account");
  return OK;
}

// What the users page offers for one account card. Mirrors the checks
// above so a button is only shown when the server would allow it.
export function userCardAbilities(actor: Actor, target: Target) {
  return {
    canToggleActive: canUpdateUser(actor, target, { active: !target.active }).ok,
    canDelete: canDeleteUser(actor, target).ok,
  };
}
