// Monthly "invoiced vs received" totals for the dashboard chart.
// Pure (no database) so it can be unit-tested; the query that feeds it
// lives in lib/dashboard/queries.ts and applies each role's visibility.

const TZ = "Asia/Kolkata";

export type BillingMonth = {
  key: string; // "2026-12"
  label: string; // "Dec"
  invoiced: number;
  received: number;
};

type Amount = number | string | { toString(): string };

function monthKey(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value ?? "0000";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${y}-${m}`;
}

/** The last `months` calendar months (India time), oldest first, ending with the month of `now`. */
export function recentMonthKeys(now: Date, months: number): { key: string; label: string }[] {
  const [yStr, mStr] = monthKey(now).split("-");
  let y = Number(yStr);
  let m = Number(mStr);
  const out: { key: string; label: string }[] = [];
  for (let i = 0; i < months; i++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    // Mid-month UTC noon keeps the label in the right month in any time zone.
    const label = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15, 12)));
    out.unshift({ key, label });
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

export function buildBillingSeries(
  invoices: { createdAt: Date; amount: Amount }[],
  payments: { receivedAt: Date; amount: Amount }[],
  now: Date,
  months = 6
): BillingMonth[] {
  const series = recentMonthKeys(now, months).map((m) => ({ ...m, invoiced: 0, received: 0 }));
  const byKey = new Map(series.map((m) => [m.key, m]));
  for (const inv of invoices) {
    const bucket = byKey.get(monthKey(inv.createdAt));
    if (bucket) bucket.invoiced += Number(inv.amount.toString());
  }
  for (const p of payments) {
    const bucket = byKey.get(monthKey(p.receivedAt));
    if (bucket) bucket.received += Number(p.amount.toString());
  }
  for (const m of series) {
    m.invoiced = Math.round(m.invoiced * 100) / 100;
    m.received = Math.round(m.received * 100) / 100;
  }
  return series;
}

/** Start of the oldest month in the window, as a safe lower bound for queries (one day early for time zones). */
export function seriesStartDate(now: Date, months = 6): Date {
  const first = recentMonthKeys(now, months)[0]?.key ?? monthKey(now);
  const [y, m] = first.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1) - 24 * 60 * 60 * 1000);
}

/** A rounded-up axis maximum and evenly spaced ticks for a bar chart. */
export function niceScale(maxValue: number, tickCount = 4): { max: number; ticks: number[] } {
  if (!(maxValue > 0)) return { max: 1, ticks: [0] };
  const rough = maxValue / tickCount;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= rough) ?? 10 * pow;
  const max = step * Math.ceil(maxValue / step);
  const ticks: number[] = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return { max, ticks };
}
