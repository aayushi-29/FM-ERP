import { describe, it, expect } from "vitest";
import { categorizeAudit, describeAuditAction, isAuditCategory } from "@/lib/audit-categories";
import { summarizeAuditDetails } from "@/lib/audit-details";
import { buildAuditWhere, parseAuditFilters, parseDay } from "@/lib/audit-query";
import { requestMeta } from "@/lib/auth/sign-in-log";

describe("categorizeAudit", () => {
  it.each([
    ["auth.sign_in", "User", "security"],
    ["auth.sign_in_failed", "Auth", "security"],
    ["PASSWORD_CHANGED", "User", "security"],
    ["USER_CREATED", "User", "users"],
    ["user.main_admin_granted", "User", "users"],
    ["user.accepted_policies", "User", "privacy"],
    ["data_request.export_requested", "DataSubjectRequest", "privacy"],
    ["LEAD_CREATED", "Lead", "clients"],
    ["PROPOSAL_EDITED", "Proposal", "clients"],
    ["PROJECT_UPDATED", "Project", "projects"],
    ["formulation_version.approved", "FormulationVersion", "projects"],
    ["raw_material.stock_set", "RawMaterial", "materials"],
    ["invoice.created", "Invoice", "finance"],
    ["payment.verified", "Payment", "finance"],
    ["document.uploaded", "Document", "documents"],
    ["raw_material_attachment.uploaded", "RawMaterialAttachment", "documents"],
    ["something.new", "Mystery", "other"],
  ])("%s on %s is %s", (action, targetType, expected) => {
    expect(categorizeAudit({ action, targetType })).toBe(expected);
  });

  it("knows its own category ids only", () => {
    expect(isAuditCategory("finance")).toBe(true);
    expect(isAuditCategory("drop table")).toBe(false);
  });

  it("names actions in plain words", () => {
    expect(describeAuditAction("auth.sign_in_failed")).toBe("Failed sign-in");
    expect(describeAuditAction("payment_claim.acknowledged")).toBe("Payment claim acknowledged");
  });
});

describe("summarizeAuditDetails", () => {
  it("shows reason, email and IP for a failed sign-in", () => {
    expect(
      summarizeAuditDetails("auth.sign_in_failed", null, { email: "a@b.com", reason: "wrong_password", ip: "203.0.113.7" })
    ).toBe("wrong password · a@b.com · 203.0.113.7");
  });
  it("shows only what changed", () => {
    expect(
      summarizeAuditDetails("USER_UPDATED", { role: "ADMIN", active: true }, { role: "CLIENT", active: true })
    ).toBe("role: ADMIN → CLIENT");
  });
  it("never shows password or hash fields", () => {
    const out = summarizeAuditDetails("x", null, { passwordHash: "$2a$12$abc", email: "a@b.com" });
    expect(out).not.toContain("$2a");
    expect(out).toContain("a@b.com");
  });
});

describe("audit filters", () => {
  const src = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

  it("drops unknown categories and bad dates", () => {
    const f = parseAuditFilters(src({ category: "nope", from: "17/12/2026" }));
    expect(f.category).toBeUndefined();
    expect(f.from).toBeUndefined();
  });

  it("reads days in India time and includes the whole 'to' day", () => {
    expect(parseDay("2026-12-17")?.toISOString()).toBe("2026-12-16T18:30:00.000Z");
    expect(parseDay("2026-12-17", true)?.toISOString()).toBe("2026-12-17T18:30:00.000Z");
  });

  it("builds one query from every filter", () => {
    const f = parseAuditFilters(src({ category: "security", actorId: "none", q: "abc", from: "2026-12-01" }));
    const where = buildAuditWhere(f) as { AND: unknown[] };
    expect(where.AND).toContainEqual({ category: "security" });
    expect(where.AND).toContainEqual({ actorId: null });
    expect(where.AND).toHaveLength(4);
    expect((buildAuditWhere(f, { ignoreCategory: true }) as { AND: unknown[] }).AND).toHaveLength(3);
  });

  it("is empty with no filters", () => {
    expect(buildAuditWhere(parseAuditFilters(src({})))).toEqual({});
  });
});

describe("requestMeta", () => {
  it("takes the first forwarded IP and trims the browser string", () => {
    const h = new Map([
      ["x-forwarded-for", "203.0.113.7, 10.0.0.1"],
      ["user-agent", "x".repeat(500)],
    ]);
    const meta = requestMeta({ get: (k) => h.get(k) ?? null });
    expect(meta.ip).toBe("203.0.113.7");
    expect(meta.userAgent).toHaveLength(200);
  });
});
