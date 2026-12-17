import { describe, expect, it } from "vitest";
import { checkNewPassword, MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";

describe("checkNewPassword", () => {
  it("accepts a long password with a letter and a number", () => {
    expect(checkNewPassword("mango lassi at 4pm", { email: "riya@foodmonk.in", name: "Riya Shah" })).toEqual([]);
    expect(checkNewPassword("Kx7#pq2Lm9vR")).toEqual([]);
  });

  it("needs the minimum length", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
    expect(checkNewPassword("short1pass")).toContain("Use at least 12 characters.");
  });

  it("needs a letter and a number", () => {
    expect(checkNewPassword("onlyletterslonger")).toContain("Include at least one letter and one number.");
    expect(checkNewPassword("98765432109876")).toContain("Include at least one letter and one number.");
  });

  it("rejects common and patterned passwords", () => {
    for (const pw of ["Password123456", "foodmonk2026!!", "123456789012a", "aaaaaaaaaaaa1", "qwertyuiop12"]) {
      expect(checkNewPassword(pw).join(" ")).toMatch(/too easy to guess/);
    }
  });

  it("rejects the person's email or name", () => {
    const ctx = { email: "aayushi.k@example.com", name: "Aayushi Kumar" };
    expect(checkNewPassword("aayushi2026xyz", ctx)).toContain("Don't use your email or name in the password.");
    expect(checkNewPassword("kumar-rocks-99", ctx)).toContain("Don't use your email or name in the password.");
  });

  it("rejects leading or trailing spaces and over-long passwords", () => {
    expect(checkNewPassword(" spaced out 123")).toContain("Don't start or end the password with a space.");
    expect(checkNewPassword("a1".repeat(40)).join(" ")).toMatch(/at most 72 bytes/);
  });
});
