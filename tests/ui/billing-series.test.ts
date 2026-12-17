import { describe, it, expect } from "vitest";
import { buildBillingSeries, recentMonthKeys, niceScale, seriesStartDate } from "@/lib/dashboard/billing-series";

describe("recentMonthKeys", () => {
  it("lists the last months oldest first and crosses the year boundary", () => {
    const keys = recentMonthKeys(new Date("2027-02-10T06:00:00Z"), 4).map((m) => m.key);
    expect(keys).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });

  it("uses India time for the current month", () => {
    // 31 Dec 20:00 UTC is already 1 Jan in India.
    const keys = recentMonthKeys(new Date("2026-12-31T20:00:00Z"), 1).map((m) => m.key);
    expect(keys).toEqual(["2027-01"]);
  });
});

describe("buildBillingSeries", () => {
  const now = new Date("2026-12-17T06:00:00Z");

  it("sums invoices and payments into their months and ignores older ones", () => {
    const series = buildBillingSeries(
      [
        { createdAt: new Date("2026-12-02T05:00:00Z"), amount: "118000.00" },
        { createdAt: new Date("2026-11-20T05:00:00Z"), amount: 50000 },
        { createdAt: new Date("2025-01-01T05:00:00Z"), amount: 999 },
      ],
      [
        { receivedAt: new Date("2026-12-10T05:00:00Z"), amount: "70800" },
        { receivedAt: new Date("2026-12-11T05:00:00Z"), amount: 0.1 },
      ],
      now
    );
    expect(series).toHaveLength(6);
    expect(series[5]).toMatchObject({ key: "2026-12", invoiced: 118000, received: 70800.1 });
    expect(series[4]).toMatchObject({ key: "2026-11", invoiced: 50000, received: 0 });
    expect(series.reduce((s, m) => s + m.invoiced, 0)).toBe(168000);
  });

  it("starts the query window on or before the first month", () => {
    expect(seriesStartDate(now).getTime()).toBeLessThanOrEqual(new Date("2026-07-01T00:00:00+05:30").getTime());
  });
});

describe("niceScale", () => {
  it("rounds the axis up to a tidy step", () => {
    expect(niceScale(118000)).toEqual({ max: 150000, ticks: [0, 50000, 100000, 150000] });
  });

  it("handles an empty chart", () => {
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0] });
  });
});
