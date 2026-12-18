import { describe, it, expect } from "vitest";
import type { Role } from "@prisma/client";
import { canCreateUser, canDeleteUser, canUpdateUser, userCardAbilities } from "@/lib/users/permissions";

const root = { id: "root", role: "ADMIN" as Role, isRootAdmin: true };
const admin = { id: "adm", role: "ADMIN" as Role, isRootAdmin: false };
const lead = { id: "lead", role: "PROJECT_LEAD" as Role, isRootAdmin: false };

function target(over: Partial<{ id: string; role: Role; isRootAdmin: boolean; active: boolean; deletedAt: Date | null }> = {}) {
  return { id: "t", role: "NPD_EXECUTIVE" as Role, isRootAdmin: false, active: true, deletedAt: null, ...over };
}
const rootTarget = target({ id: "root", role: "ADMIN", isRootAdmin: true });
const otherAdmin = target({ id: "adm2", role: "ADMIN" });

describe("creating users", () => {
  it("lets the Root admin add every role", () => {
    for (const r of ["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"] as Role[]) {
      expect(canCreateUser(root, r).ok).toBe(true);
    }
  });
  it("lets other Admins add non-Admin roles only", () => {
    expect(canCreateUser(admin, "CLIENT").ok).toBe(true);
    expect(canCreateUser(admin, "NPD_EXECUTIVE").ok).toBe(true);
    expect(canCreateUser(admin, "ADMIN")).toMatchObject({ ok: false, status: 403 });
  });
  it("refuses non-Admins", () => {
    expect(canCreateUser(lead, "CLIENT").ok).toBe(false);
  });
});

describe("nobody can remove the Root admin", () => {
  it("other Admins can't change, deactivate, demote or delete it", () => {
    expect(canUpdateUser(admin, rootTarget, { active: false }).ok).toBe(false);
    expect(canUpdateUser(admin, rootTarget, { role: "CLIENT" }).ok).toBe(false);
    expect(canUpdateUser(admin, rootTarget, { name: "x" }).ok).toBe(false);
    expect(canDeleteUser(admin, rootTarget).ok).toBe(false);
  });
  it("the Root admin can't deactivate, demote or delete itself", () => {
    expect(canUpdateUser(root, rootTarget, { active: false })).toMatchObject({ ok: false, status: 409 });
    expect(canUpdateUser(root, rootTarget, { role: "PROJECT_LEAD" })).toMatchObject({ ok: false, status: 409 });
    expect(canDeleteUser(root, rootTarget)).toMatchObject({ ok: false, status: 409 });
  });
  it("the Root admin can still edit its own name", () => {
    expect(canUpdateUser(root, rootTarget, { name: "Aayushi" }).ok).toBe(true);
  });
  it("a second Root admin (never made by the app) is protected too", () => {
    const other = target({ id: "r2", role: "ADMIN", isRootAdmin: true });
    expect(canDeleteUser(root, other).ok).toBe(false);
    expect(canUpdateUser(root, other, { active: false }).ok).toBe(false);
  });
  it("there is no way to grant or remove Root admin", () => {
    // The flag isn't part of a change at all; the route's schema is strict
    // and rejects an isRootAdmin field outright.
    expect(Object.keys(userCardAbilities(root, otherAdmin)).sort()).toEqual(["canDelete", "canToggleActive"]);
  });
});

describe("the Root admin removes anyone else", () => {
  it("deletes and deactivates every other role, Admins included", () => {
    for (const r of ["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"] as Role[]) {
      const t = target({ role: r });
      expect(canDeleteUser(root, t).ok).toBe(true);
      expect(canUpdateUser(root, t, { active: false }).ok).toBe(true);
    }
    expect(canUpdateUser(root, otherAdmin, { role: "PROJECT_LEAD" }).ok).toBe(true);
    expect(canUpdateUser(root, target(), { role: "ADMIN" }).ok).toBe(true);
  });
  it("gets 404 for an account that's already gone", () => {
    const gone = target({ deletedAt: new Date() });
    expect(canUpdateUser(root, gone, { active: true })).toMatchObject({ ok: false, status: 404 });
    expect(canDeleteUser(root, gone)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("other Admins", () => {
  it("can't delete anyone", () => {
    expect(canDeleteUser(admin, target()).ok).toBe(false);
    expect(canDeleteUser(admin, otherAdmin).ok).toBe(false);
  });
  it("can't change other Admins or make someone an Admin", () => {
    expect(canUpdateUser(admin, otherAdmin, { active: false }).ok).toBe(false);
    expect(canUpdateUser(admin, target(), { role: "ADMIN" }).ok).toBe(false);
  });
  it("still manage Project Lead, NPD and Client accounts", () => {
    expect(canUpdateUser(admin, target(), { active: false }).ok).toBe(true);
    expect(canUpdateUser(admin, target(), { role: "PROJECT_LEAD" }).ok).toBe(true);
  });
  it("can't demote or deactivate themselves", () => {
    const self = target({ id: "adm", role: "ADMIN" });
    expect(canUpdateUser(admin, self, { role: "CLIENT" }).ok).toBe(false);
    expect(canUpdateUser(admin, self, { active: false }).ok).toBe(false);
  });
});

describe("user card buttons", () => {
  it("shows the Root admin Deactivate and Delete on another Admin", () => {
    expect(userCardAbilities(root, otherAdmin)).toEqual({ canToggleActive: true, canDelete: true });
  });
  it("shows nobody any button on the Root admin's card", () => {
    expect(userCardAbilities(admin, rootTarget)).toEqual({ canToggleActive: false, canDelete: false });
    expect(userCardAbilities(root, rootTarget)).toEqual({ canToggleActive: false, canDelete: false });
  });
});
