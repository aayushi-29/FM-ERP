import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import {
  hashPassword,
  verifyPassword,
  needsRehash,
  isBcryptHash,
  isPasswordWithinBcryptLimit,
  isPasswordStrongEnough,
} from "@/lib/auth/password";

// Passwords are stored only as bcrypt hashes (cost 12). These pin that
// down, plus the 17 Dec 2026 hardening: no plain-text fallback, older
// weaker hashes flagged for upgrade, and bcrypt's 72-byte limit.

describe("password hashing", () => {
  it("stores a cost-12 bcrypt hash, never the password itself", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash).not.toContain("correct horse battery");
    expect(isBcryptHash(hash)).toBe(true);
    expect(bcrypt.getRounds(hash)).toBe(12);
    expect(needsRehash(hash)).toBe(false);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
  });

  it("never matches a value that isn't a bcrypt hash, even if it equals the password", async () => {
    expect(await verifyPassword("plain-text-pass", "plain-text-pass")).toBe(false);
    expect(needsRehash("plain-text-pass")).toBe(true);
  });

  it("flags a weaker, older hash for upgrade on next sign-in", async () => {
    const weak = await bcrypt.hash("some password 1", 4);
    expect(await verifyPassword("some password 1", weak)).toBe(true);
    expect(needsRehash(weak)).toBe(true);
  });

  it("keeps the 10-character minimum and refuses passwords bcrypt would cut off", () => {
    expect(isPasswordStrongEnough("123456789")).toBe(false);
    expect(isPasswordStrongEnough("1234567890")).toBe(true);
    expect(isPasswordWithinBcryptLimit("a".repeat(72))).toBe(true);
    expect(isPasswordWithinBcryptLimit("a".repeat(73))).toBe(false);
    // 25 Devanagari letters are 75 bytes in UTF-8.
    expect(isPasswordWithinBcryptLimit("क".repeat(25))).toBe(false);
  });
});
