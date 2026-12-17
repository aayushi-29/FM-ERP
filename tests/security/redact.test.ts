import { describe, it, expect } from "vitest";
import { redactSecrets, safeErrorForLog } from "@/lib/security/redact";

const HASH = "$2a$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234";

describe("redactSecrets", () => {
  it("removes a bcrypt hash wherever it appears", () => {
    expect(redactSecrets(`value was ${HASH} here`)).toBe("value was [redacted] here");
  });

  it("removes the value of password, token and secret fields", () => {
    const out = redactSecrets(`data: { email: "a@b.com", password: "hunter22222", tokenHash: abc123, apiKey='k' }`);
    expect(out).toContain('email: "a@b.com"');
    expect(out).not.toContain("hunter22222");
    expect(out).not.toContain("abc123");
    expect(out).toContain("password: [redacted]");
  });

  it("leaves ordinary text alone", () => {
    expect(redactSecrets("Project not found")).toBe("Project not found");
  });
});

describe("safeErrorForLog", () => {
  it("logs a Prisma-style error without the hash it echoed", () => {
    const err = Object.assign(
      new Error(`Invalid \`prisma.user.create()\` invocation: { data: { passwordHash: "${HASH}" } }`),
      { name: "PrismaClientValidationError" }
    );
    const logged = safeErrorForLog(err);
    expect(logged).toContain("PrismaClientValidationError");
    expect(logged).not.toContain(HASH);
  });

  it("includes a Prisma error code when there is one", () => {
    const err = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    expect(safeErrorForLog(err)).toContain("(P2002)");
  });
});
