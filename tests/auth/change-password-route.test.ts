import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { id: "u1", email: "riya@foodmonk.in", name: "Riya Shah", role: "PROJECT_LEAD" } as Record<string, unknown>,
  twoStepOn: false,
  codesSeen: [] as string[],
  passwordHash: "",
  limited: false,
  revoked: [] as string[],
  created: [] as string[],
  audits: [] as string[],
}));

vi.mock("@/lib/auth/rbac", () => ({ requireUser: async () => state.user }));
vi.mock("@/lib/security/origin", () => ({ isSameOrigin: () => true }));
vi.mock("@/lib/security/rate-limit", () => ({
  clientIp: () => "1.2.3.4",
  isLoginRateLimited: async () => state.limited,
}));
vi.mock("@/lib/auth/session", () => ({
  revokeAllSessionsForUser: async (id: string) => void state.revoked.push(id),
  createSession: async (id: string) => {
    state.created.push(id);
    return "new-token";
  },
  setSessionCookie: async () => {},
}));
vi.mock("@/lib/audit", () => ({ logAudit: async (e: { action: string }) => void state.audits.push(e.action) }));
vi.mock("@/lib/prisma", () => {
  const user = {
    findUnique: async () => ({
      id: "u1",
      passwordHash: state.passwordHash,
      totpSecretEnc: state.twoStepOn ? "v1:secret" : null,
      totpLastStep: null,
      totpEnabledAt: state.twoStepOn ? new Date() : null,
    }),
    update: async ({ data }: { data: { passwordHash: string } }) => {
      state.passwordHash = data.passwordHash;
    },
  };
  return { prisma: { user, $transaction: async (fn: (tx: unknown) => unknown) => fn({ user }) } };
});

vi.mock("@/lib/auth/two-step", () => ({
  verifySecondFactor: async (_u: unknown, code: string) => {
    state.codesSeen.push(code);
    return code === "123456" ? { ok: true, method: "app" } : { ok: false };
  },
}));

import { POST } from "@/app/api/auth/password/route";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

function call(body: unknown) {
  return POST(new Request("http://localhost/api/auth/password", { method: "POST", body: JSON.stringify(body) }));
}

describe("POST /api/auth/password", () => {
  beforeEach(async () => {
    state.passwordHash = await hashPassword("old-password-1");
    state.limited = false;
    state.revoked = [];
    state.created = [];
    state.audits = [];
    state.twoStepOn = false;
    state.codesSeen = [];
    state.user = { id: "u1", email: "riya@foodmonk.in", name: "Riya Shah", role: "PROJECT_LEAD" };
  });

  it("lets the main admin change their own password", async () => {
    state.user = { id: "u1", email: "admin@gmail.com", name: "Admin", role: "ADMIN", isMainAdmin: true };
    const res = await call({ currentPassword: "old-password-1", newPassword: "mango lassi at 4pm" });
    expect(res.status).toBe(200);
    expect(state.revoked).toEqual(["u1"]);
    expect(state.audits).toEqual(["PASSWORD_CHANGED"]);
  });

  it("asks for the two-step code when two-step is on", async () => {
    state.twoStepOn = true;
    const missing = await call({ currentPassword: "old-password-1", newPassword: "mango lassi at 4pm" });
    expect(missing.status).toBe(400);
    expect((await missing.json()).twoStepRequired).toBe(true);
    const wrong = await call({ currentPassword: "old-password-1", newPassword: "mango lassi at 4pm", code: "000000" });
    expect(wrong.status).toBe(400);
    expect(await verifyPassword("old-password-1", state.passwordHash)).toBe(true);
    expect(state.revoked).toEqual([]);
    const ok = await call({ currentPassword: "old-password-1", newPassword: "mango lassi at 4pm", code: "123456" });
    expect(ok.status).toBe(200);
    expect(await verifyPassword("mango lassi at 4pm", state.passwordHash)).toBe(true);
  });

  it("doesn't use up a two-step code when the new password is refused", async () => {
    state.twoStepOn = true;
    const res = await call({ currentPassword: "old-password-1", newPassword: "short", code: "123456" });
    expect(res.status).toBe(400);
    expect(state.codesSeen).toEqual([]);
  });

  it("changes the password, ends other sessions and logs it", async () => {
    const res = await call({ currentPassword: "old-password-1", newPassword: "mango lassi at 4pm" });
    expect(res.status).toBe(200);
    expect(await verifyPassword("mango lassi at 4pm", state.passwordHash)).toBe(true);
    expect(state.revoked).toEqual(["u1"]);
    expect(state.created).toEqual(["u1"]);
    expect(state.audits).toEqual(["PASSWORD_CHANGED"]);
  });

  it("refuses a wrong current password", async () => {
    const res = await call({ currentPassword: "nope", newPassword: "mango lassi at 4pm" });
    expect(res.status).toBe(400);
    expect(await verifyPassword("old-password-1", state.passwordHash)).toBe(true);
    expect(state.revoked).toEqual([]);
  });

  it("refuses a weak new password with the reasons", async () => {
    const res = await call({ currentPassword: "old-password-1", newPassword: "riya12345678" });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.problems).toContain("Don't use your email or name in the password.");
  });

  it("refuses reusing the current password", async () => {
    const res = await call({ currentPassword: "old-password-1", newPassword: "old-password-1" });
    expect(res.status).toBe(400);
  });

  it("is rate limited like sign-in", async () => {
    state.limited = true;
    const res = await call({ currentPassword: "old-password-1", newPassword: "mango lassi at 4pm" });
    expect(res.status).toBe(429);
  });
});
