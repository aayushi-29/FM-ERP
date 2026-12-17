import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { buildAuditWhere, filtersToParams, parseAuditFilters, rangeStart } from "@/lib/audit-query";
import { describeAuditAction } from "@/lib/audit-categories";
import { nameFromSnapshot, recordTypeLabel, resolveAuditTargets, shortId } from "@/lib/audit-targets";

const src = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
// 17 Dec 2026, 11:24 India time
const NOW = new Date("2026-12-17T05:54:00Z");

describe("audit log dropdown filters", () => {
  it("matches the picked action exactly", () => {
    const where = buildAuditWhere(parseAuditFilters(src({ action: "USER_DELETED" }))) as { AND: unknown[] };
    expect(where.AND).toEqual([{ action: "USER_DELETED" }]);
  });

  it("turns a quick period into a start date in India time", () => {
    expect(rangeStart("today", NOW)?.toISOString()).toBe("2026-12-16T18:30:00.000Z");
    expect(rangeStart("7d", NOW)?.toISOString()).toBe("2026-12-10T18:30:00.000Z");
    expect(rangeStart(undefined, NOW)).toBeUndefined();
  });

  it("ignores typed dates unless 'Pick dates' is chosen", () => {
    const quick = parseAuditFilters(src({ range: "30d", from: "2026-01-01", to: "2026-01-31" }), NOW);
    expect(quick.from?.toISOString()).toBe("2026-11-17T18:30:00.000Z");
    expect(quick.to).toBeUndefined();
    expect(filtersToParams(quick, { from: "2026-01-01", to: "2026-01-31" })).toMatchObject({ range: "30d", from: undefined });

    const custom = parseAuditFilters(src({ range: "custom", from: "2026-12-01", to: "2026-12-05" }), NOW);
    expect(custom.from?.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(custom.to?.toISOString()).toBe("2026-12-05T18:30:00.000Z");
  });

  it("treats old links with only dates as a custom range", () => {
    const f = parseAuditFilters(src({ from: "2026-12-01" }), NOW);
    expect(f.range).toBe("custom");
    expect(f.from).toBeDefined();
  });

  it("drops an unknown period", () => {
    expect(parseAuditFilters(src({ range: "forever" }), NOW).range).toBeUndefined();
  });
});

describe("readable names", () => {
  it("names actions and record types in plain words", () => {
    expect(describeAuditAction("USER_DELETED")).toBe("User deleted");
    expect(describeAuditAction("payment_claim.acknowledged")).toBe("Payment claim accepted");
    expect(describeAuditAction("SOMETHING_NEW")).toBe("Something new");
    expect(recordTypeLabel("ClientOrganization")).toBe("Client");
    expect(recordTypeLabel("BrandNewThing")).toBe("Brand new thing");
  });

  it("reads a name from the saved snapshot but never other fields", () => {
    expect(nameFromSnapshot({ name: "Old name" }, { name: "New name" })).toBe("New name");
    expect(nameFromSnapshot({ invoiceNumber: "FM-1" }, null)).toBe("FM-1");
    expect(nameFromSnapshot({ bankAccountNumber: "1234567890" }, null)).toBeNull();
  });

  it("falls back to a short id", () => {
    expect(shortId("cmxr49nnn0006loa4ay5ntl6m")).toBe("#5ntl6m");
  });

  it("names a record with no lookup from its snapshot, without calling it deleted", async () => {
    const out = await resolveAuditTargets([
      { targetType: "ProjectAssignment", targetId: "abc123456789", before: null, after: { name: "Team A" } },
      { targetType: "StockBatch", targetId: "zzz987654321", before: null, after: null },
    ]);
    expect(out.get("ProjectAssignment:abc123456789")).toBe("Team A");
    expect(out.get("StockBatch:zzz987654321")).toBe("#654321");
  });
});

import { summarizeAuditDetails } from "@/lib/audit-details";

describe("details line", () => {
  it("says plainly how a user was deleted", () => {
    expect(summarizeAuditDetails("USER_DELETED", { name: "A" }, { mode: "retired" })).toBe(
      "Account closed; name kept on past records",
    );
  });

  it("reads codes as words and new values without 'none →'", () => {
    expect(summarizeAuditDetails("USER_UPDATED", { role: "CLIENT" }, { role: "NPD_EXECUTIVE", active: true })).toBe(
      "role: Client → Npd executive · active: yes",
    );
  });

  it("never shows bank details", () => {
    const out = summarizeAuditDetails("payment_claim.submitted", null, { bankAccountNumber: "123456789", paymentMode: "UPI" });
    expect(out).not.toContain("123456789");
    expect(out).toContain("Upi");
  });
});
