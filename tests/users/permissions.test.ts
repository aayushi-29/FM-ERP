import { describe, it, expect } from "vitest";
import type { Role } from "@prisma/client";
import { canCreateUser, canDeleteUser, canUpdateUser, userCardAbilities } from "@/lib/users/permissions";

const main = { id: "main", role: "ADMIN" as Role, isMainAdmin: true };
const admin = { id: "adm", role: "ADMIN" as Role, isMainAdmin: false };
const lead = { id: "lead", role: "PROJECT_LEAD" as Role, isMainAdmin: false };

function target(over: Partial<{ id: string; role: Role; isMainAdmin: boolean; active: boolean; deletedAt: Date | null }> = {}) {
  return { id: "t", role: "NPD_EXECUTIVE" as Role, isMainAdmin: false, active: true, deletedAt: null, ...over };
}
const mainTarget = target({ id: "main", role: "ADMIN", isMainAdmin: true });
const otherAdmin = target({ id: "adm2", role: "ADMIN" });

describe("creating users", () => {
  it("lets the main admin add every role", () => {
    for (const r of ["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"] as Role[]) {
      expect(canCreateUser(main, r).ok).toBe(true);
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

describe("other Admins and the main admin", () => {
  it("can't change, demote or deactivate the main admin", () => {
    expect(canUpdateUser(admin, mainTarget, { active: false }, { mainAdmins: 1 }).ok).toBe(false);
    expect(canUpdateUser(admin, mainTarget, { role: "CLIENT" }, { mainAdmins: 1 }).ok).toBe(false);
    expect(canUpdateUser(admin, mainTarget, { name: "x" }, { mainAdmins: 1 }).ok).toBe(false);
    expect(canUpdateUser(admin, mainTarget, { isMainAdmin: false }, { mainAdmins: 2 }).ok).toBe(false);
  });
  it("can't delete the main admin or anyone else", () => {
    expect(canDeleteUser(admin, mainTarget)).toMatchObject({ ok: false, status: 403 });
    expect(canDeleteUser(admin, target())).toMatchObject({ ok: false, status: 403 });
  });
  it("can't touch other Admins or promote anyone to Admin", () => {
    expect(canUpdateUser(admin, otherAdmin, { active: false }, { mainAdmins: 1 }).ok).toBe(false);
    expect(canUpdateUser(admin, target(), { role: "ADMIN" }, { mainAdmins: 1 }).ok).toBe(false);
    expect(canUpdateUser(admin, target(), { isMainAdmin: true }, { mainAdmins: 1 }).ok).toBe(false);
  });
  it("still manage non-Admin accounts", () => {
    expect(canUpdateUser(admin, target(), { active: false }, { mainAdmins: 1 }).ok).toBe(true);
    expect(canUpdateUser(admin, target(), { role: "PROJECT_LEAD" }, { mainAdmins: 1 }).ok).toBe(true);
  });
  it("can't demote themselves", () => {
    const self = target({ id: "adm", role: "ADMIN" });
    expect(canUpdateUser(admin, self, { role: "CLIENT" }, { mainAdmins: 1 }).ok).toBe(false);
    expect(canUpdateUser(admin, self, { active: false }, { mainAdmins: 1 }).ok).toBe(false);
  });
});

describe("the main admin", () => {
  it("manages other Admins", () => {
    expect(canUpdateUser(main, otherAdmin, { active: false }, { mainAdmins: 1 }).ok).toBe(true);
    expect(canUpdateUser(main, otherAdmin, { role: "PROJECT_LEAD" }, { mainAdmins: 1 }).ok).toBe(true);
    expect(canUpdateUser(main, target(), { role: "ADMIN" }, { mainAdmins: 1 }).ok).toBe(true);
    expect(canDeleteUser(main, otherAdmin).ok).toBe(true);
    expect(canDeleteUser(main, target({ role: "CLIENT" })).ok).toBe(true);
  });
  it("can hand main admin to another active Admin", () => {
    expect(canUpdateUser(main, otherAdmin, { isMainAdmin: true }, { mainAdmins: 1 }).ok).toBe(true);
    expect(canUpdateUser(main, target(), { isMainAdmin: true }, { mainAdmins: 1 })).toMatchObject({ ok: false, status: 400 });
    expect(
      canUpdateUser(main, target({ id: "x", role: "ADMIN", active: false }), { isMainAdmin: true }, { mainAdmins: 1 }).ok
    ).toBe(false);
  });
  it("can never leave the app without a main admin", () => {
    expect(canUpdateUser(main, mainTarget, { isMainAdmin: false }, { mainAdmins: 1 })).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(canUpdateUser(main, mainTarget, { isMainAdmin: false }, { mainAdmins: 2 }).ok).toBe(true);
  });
  it("must remove the flag before demoting, deactivating or deleting a main admin", () => {
    const other = target({ id: "m2", role: "ADMIN", isMainAdmin: true });
    expect(canUpdateUser(main, other, { role: "CLIENT" }, { mainAdmins: 2 }).ok).toBe(false);
    expect(canUpdateUser(main, other, { active: false }, { mainAdmins: 2 }).ok).toBe(false);
    expect(canDeleteUser(main, other)).toMatchObject({ ok: false, status: 409 });
  });
  it("can't delete or deactivate their own account", () => {
    expect(canDeleteUser(main, mainTarget).ok).toBe(false);
    expect(canUpdateUser(main, mainTarget, { active: false }, { mainAdmins: 2 }).ok).toBe(false);
  });
  it("treats deleted accounts as gone", () => {
    const gone = target({ deletedAt: new Date() });
    expect(canDeleteUser(main, gone)).toMatchObject({ ok: false, status: 404 });
    expect(canUpdateUser(main, gone, { active: true }, { mainAdmins: 1 })).toMatchObject({ ok: false, status: 404 });
  });
});

describe("user card buttons", () => {
  it("shows the main admin everything it can do on another Admin", () => {
    expect(userCardAbilities(main, otherAdmin)).toEqual({
      canToggleActive: true,
      canDelete: true,
      canGrantMainAdmin: true,
      canRemoveMainAdmin: false,
    });
  });
  it("shows another Admin nothing on the main admin's card", () => {
    expect(userCardAbilities(admin, mainTarget)).toEqual({
      canToggleActive: false,
      canDelete: false,
      canGrantMainAdmin: false,
      canRemoveMainAdmin: false,
    });
  });
});
