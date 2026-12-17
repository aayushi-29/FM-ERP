import { describe, expect, it } from "vitest";
import { formatDate, formatMoney, formatNumber, statusBadgeClass, statusLabel } from "@/lib/ui/format";

describe("formatMoney", () => {
  it("formats rupees with Indian grouping", () => {
    expect(formatMoney(125000, "INR")).toBe("₹1,25,000.00");
  });
  it("accepts Decimal-like values and strings", () => {
    expect(formatMoney({ toString: () => "99.5" })).toBe("₹99.50");
    expect(formatMoney("1000")).toBe("₹1,000.00");
  });
  it("shows a dash for missing values", () => {
    expect(formatMoney(null)).toBe("—");
  });
});

describe("formatNumber", () => {
  it("groups digits", () => {
    expect(formatNumber(1250.5)).toBe("1,250.5");
  });
});

describe("formatDate", () => {
  it("uses day-month-year in India time", () => {
    // 20:00 UTC on 16 Dec is already 17 Dec in India.
    expect(formatDate(new Date("2026-12-16T20:00:00Z"))).toBe("17 Dec 2026");
  });
  it("shows a dash for missing dates", () => {
    expect(formatDate(null)).toBe("—");
  });
});

describe("statusLabel", () => {
  it("turns codes into words", () => {
    expect(statusLabel("ON_HOLD")).toBe("On hold");
    expect(statusLabel("PARTIALLY_PAID")).toBe("Partially paid");
    expect(statusLabel("NPD_EXECUTIVE")).toBe("NPD Executive");
    expect(statusLabel("TODO")).toBe("To do");
  });
});

describe("statusBadgeClass", () => {
  it("colours by meaning", () => {
    expect(statusBadgeClass("PAID")).toBe("fm-badge fm-badge-good");
    expect(statusBadgeClass("REJECTED")).toBe("fm-badge fm-badge-warn");
    expect(statusBadgeClass("PENDING")).toBe("fm-badge fm-badge-gold");
    expect(statusBadgeClass("DRAFT")).toBe("fm-badge");
  });
});
