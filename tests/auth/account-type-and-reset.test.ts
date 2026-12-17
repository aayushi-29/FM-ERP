import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { accountTypeOf, canResetPasswordByEmail, isAccountType } from "@/lib/auth/account-type";
import { hashResetToken, looksLikeResetToken, newResetToken, resetLink, RESET_TOKEN_TTL_MS } from "@/lib/auth/password-reset";

describe("account type on the sign-in screen", () => {
  it("maps each account to the choice it must match", () => {
    expect(accountTypeOf({ role: "ADMIN", isMainAdmin: true })).toBe("root");
    expect(accountTypeOf({ role: "ADMIN", isMainAdmin: false })).toBe("admin");
    for (const role of ["PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"] as const) {
      expect(accountTypeOf({ role, isMainAdmin: false })).toBe("user");
    }
    // A stray main-admin flag on a non-admin never makes it the root admin.
    expect(accountTypeOf({ role: "CLIENT", isMainAdmin: true })).toBe("user");
  });

  it("only knows the three choices", () => {
    expect(isAccountType("root")).toBe(true);
    expect(isAccountType("superuser")).toBe(false);
  });

  it("never lets the root admin reset from outside", () => {
    expect(canResetPasswordByEmail({ role: "ADMIN", isMainAdmin: true })).toBe(false);
    expect(canResetPasswordByEmail({ role: "ADMIN", isMainAdmin: false })).toBe(true);
    expect(canResetPasswordByEmail({ role: "CLIENT", isMainAdmin: false })).toBe(true);
  });
});

describe("password reset tokens", () => {
  it("makes long, unguessable tokens and stores only a hash", () => {
    const a = newResetToken();
    const b = newResetToken();
    expect(a).not.toBe(b);
    expect(looksLikeResetToken(a)).toBe(true);
    expect(hashResetToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashResetToken(a)).not.toContain(a);
  });

  it("rejects anything that isn't a token", () => {
    expect(looksLikeResetToken("short")).toBe(false);
    expect(looksLikeResetToken("x".repeat(43) + "!")).toBe(false);
    expect(looksLikeResetToken(42)).toBe(false);
  });

  it("puts the token after # so it never reaches server logs", () => {
    const link = resetLink("tok_abc", { NEXT_PUBLIC_APP_URL: "https://erp.example.com" } as unknown as NodeJS.ProcessEnv);
    expect(link).toBe("https://erp.example.com/reset-password#token=tok_abc");
  });

  it("expires within half an hour", () => {
    expect(RESET_TOKEN_TTL_MS).toBeLessThanOrEqual(30 * 60 * 1000);
  });
});
