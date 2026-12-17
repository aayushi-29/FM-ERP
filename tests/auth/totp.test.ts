import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  formatSecretForDisplay,
  generateTotpSecret,
  totpCodeForStep,
  totpStep,
  totpUri,
  verifyTotp,
} from "@/lib/auth/totp";

// RFC 6238 appendix B: the SHA-1 secret is the ASCII bytes "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("totp", () => {
  it("matches the RFC 6238 test vectors (last six digits)", () => {
    expect(totpCodeForStep(RFC_SECRET, totpStep(new Date(59_000)))).toBe("287082");
    expect(totpCodeForStep(RFC_SECRET, totpStep(new Date(1_111_111_109_000)))).toBe("081804");
    expect(totpCodeForStep(RFC_SECRET, totpStep(new Date(1_234_567_890_000)))).toBe("005924");
    expect(totpCodeForStep(RFC_SECRET, totpStep(new Date(2_000_000_000_000)))).toBe("279037");
  });

  it("round-trips base32", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(base32Decode(formatSecretForDisplay(secret).toLowerCase()).length).toBe(20);
  });

  it("accepts the current code and one step either side, nothing further", () => {
    const now = new Date(1_800_000_000_000);
    const step = totpStep(now);
    expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, step), now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, step - 3), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "12345", now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "abcdef", now)).toBeNull();
  });

  it("refuses a code that was already used", () => {
    const now = new Date(1_800_000_000_000);
    const step = totpStep(now);
    const code = totpCodeForStep(RFC_SECRET, step);
    expect(verifyTotp(RFC_SECRET, code, now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, now, step - 1)).toBe(step);
  });

  it("builds the link authenticator apps read", () => {
    const uri = totpUri("ABCDEFGH", "admin@gmail.com");
    expect(uri).toMatch(/^otpauth:\/\/totp\/Food%20Monk%20ERP%3Aadmin%40gmail\.com\?/);
    expect(uri).toContain("secret=ABCDEFGH");
    expect(uri).toContain("issuer=Food+Monk+ERP");
  });
});
