import { describe, expect, it } from "vitest";
import { csvCell, csvDate, toCsv } from "@/lib/csv";
import { invoiceListWhere, projectListWhere, materialFilters } from "@/lib/lists/filters";

describe("csvCell", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Acme, Inc")).toBe('"Acme, Inc"');
    expect(csvCell('5" pouch')).toBe('"5"" pouch"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });

  it("stops spreadsheet formulas from running", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+1 call me")).toBe("'+1 call me");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-cmd")).toBe("'-cmd");
  });

  it("keeps plain numbers, including negatives, as numbers", () => {
    expect(csvCell("-125.50")).toBe("-125.50");
    expect(csvCell(42)).toBe("42");
    expect(csvCell({ toString: () => "118000.00" })).toBe("118000.00");
  });

  it("writes empty, boolean and date values", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(true)).toBe("Yes");
    expect(csvDate(new Date("2026-12-16T20:00:00Z"))).toBe("2026-12-17");
    expect(csvDate(null)).toBe("");
  });
});

describe("toCsv", () => {
  it("adds a byte-order mark and CRLF line endings", () => {
    const csv = toCsv(["A", "B"], [[1, "x"]]);
    expect(csv).toBe("\uFEFFA,B\r\n1,x\r\n");
  });
});

describe("list filters", () => {
  it("always keeps the visibility scope on projects", () => {
    expect(projectListWhere(["p1"], { q: "gran", status: "ACTIVE" })).toEqual({
      id: { in: ["p1"] },
      status: "ACTIVE",
      name: { contains: "gran", mode: "insensitive" },
    });
    expect(projectListWhere("ALL", { q: undefined, status: undefined })).toEqual({});
  });

  it("treats Overdue as unpaid with a past due date", () => {
    const now = new Date("2026-12-17T00:00:00Z");
    expect(invoiceListWhere({ q: undefined, status: "OVERDUE" }, now)).toEqual({
      status: { in: ["SENT", "PARTIALLY_PAID"] },
      dueDate: { lt: now },
    });
  });

  it("ignores unknown category values", () => {
    expect(materialFilters({ category: "WEAPONS" }).category).toBeUndefined();
    expect(materialFilters({ category: "PACKAGING" }).category).toBe("PACKAGING");
  });
});
