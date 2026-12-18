import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { totpLastStep: null as number | null },
  codes: [] as { userId: string; codeHash: string; usedAt: Date | null }[],
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      updateMany: async ({ where, data }: { where: { OR: { totpLastStep: null | { lt: number } }[] }; data: { totpLastStep: number } }) => {
        const last = db.user.totpLastStep;
        const allowed = last === null || last < data.totpLastStep;
        if (!allowed || !where) return { count: 0 };
        db.user.totpLastStep = data.totpLastStep;
        return { count: 1 };
      },
    },
    mfaBackupCode: {
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        db.codes = db.codes.filter((c) => c.userId !== where.userId);
      },
      createMany: async ({ data }: { data: { userId: string; codeHash: string }[] }) => {
        db.codes.push(...data.map((d) => ({ ...d, usedAt: null })));
      },
      updateMany: async ({ where, data }: { where: { userId: string; codeHash: string }; data: { usedAt: Date } }) => {
        const hit = db.codes.find((c) => c.userId === where.userId && c.codeHash === where.codeHash && c.usedAt === null);
        if (!hit) return { count: 0 };
        hit.usedAt = data.usedAt;
        return { count: 1 };
      },
    },
  },
}));

import {
  canResetTwoStep,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  hashBackupCode,
  isTwoStepAvailable,
  replaceBackupCodes,
  verifySecondFactor,
} from "@/lib/auth/two-step";
import { generateTotpSecret, totpCodeForStep, totpStep } from "@/lib/auth/totp";

describe("two-step sign-in", () => {
  beforeEach(() => {
    process.env.MFA_ENCRYPTION_KEY = "test-key-that-is-at-least-32-characters-long";
    db.user.totpLastStep = null;
    db.codes = [];
  });

  it("is unavailable without a long enough server key", () => {
    process.env.MFA_ENCRYPTION_KEY = "short";
    expect(isTwoStepAvailable()).toBe(false);
    expect(() => encryptTotpSecret("ABC")).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  it("encrypts the app secret and refuses it under another key", () => {
    const stored = encryptTotpSecret("JBSWY3DPEHPK3PXP");
    expect(stored).toMatch(/^v1:/);
    expect(stored).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptTotpSecret(stored)).toBe("JBSWY3DPEHPK3PXP");
    process.env.MFA_ENCRYPTION_KEY = "a-different-key-that-is-also-32-chars-plus";
    expect(() => decryptTotpSecret(stored)).toThrow();
  });

  it("makes ten readable, unique backup codes and matches them loosely", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[2-9a-hj-km-np-z]{4}-[2-9a-hj-km-np-z]{4}$/);
    expect(hashBackupCode("ABCD EFGH")).toBe(hashBackupCode("abcd-efgh"));
  });

  it("accepts an app code once", async () => {
    const secret = generateTotpSecret();
    const user = { id: "u1", totpSecretEnc: encryptTotpSecret(secret), totpLastStep: null };
    const now = new Date();
    const code = totpCodeForStep(secret, totpStep(now));
    expect(await verifySecondFactor(user, code, now)).toEqual({ ok: true, method: "app" });
    expect(await verifySecondFactor({ ...user, totpLastStep: db.user.totpLastStep }, code, now)).toEqual({ ok: false });
    expect(await verifySecondFactor(user, "000000", now)).toEqual({ ok: false });
  });

  it("accepts each backup code once", async () => {
    const codes = await replaceBackupCodes("u1");
    const user = { id: "u1", totpSecretEnc: encryptTotpSecret(generateTotpSecret()), totpLastStep: null };
    expect(await verifySecondFactor(user, codes[0]!.toUpperCase())).toEqual({ ok: true, method: "backup_code" });
    expect(await verifySecondFactor(user, codes[0]!)).toEqual({ ok: false });
    expect(await verifySecondFactor(user, "zzzz-zzzz")).toEqual({ ok: false });
  });

  it("a backup code still works if the server key changed", async () => {
    const codes = await replaceBackupCodes("u1");
    const user = { id: "u1", totpSecretEnc: encryptTotpSecret(generateTotpSecret()), totpLastStep: null };
    process.env.MFA_ENCRYPTION_KEY = "a-different-key-that-is-also-32-chars-plus";
    expect(await verifySecondFactor(user, codes[1]!)).toEqual({ ok: true, method: "backup_code" });
  });

  it("lets only the Root admin reset another Admin's two-step", () => {
    const main = { id: "m", role: "ADMIN", isRootAdmin: true };
    const admin = { id: "a", role: "ADMIN", isRootAdmin: false };
    const target = { id: "t", isRootAdmin: false, deletedAt: null };
    expect(canResetTwoStep(main, target).ok).toBe(true);
    expect(canResetTwoStep(admin, target).ok).toBe(false);
    expect(canResetTwoStep(main, { ...target, id: "m" }).ok).toBe(false);
    expect(canResetTwoStep(main, { id: "m2", isRootAdmin: true, deletedAt: null }).ok).toBe(false);
  });
});
