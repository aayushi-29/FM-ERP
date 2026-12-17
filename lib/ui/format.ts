// Shared display formatting for the UI. Every page used to print raw
// Decimal strings ("125000") and server-default dates (en-US, the Vercel
// server's own locale), so the same date read 12/17/2026 on one page and
// 17/12/2026 on another. These pin one locale and one time zone so every
// figure and date reads the same everywhere, on the server and in the
// browser (which also keeps hydration stable).

const LOCALE = "en-IN";
const TIME_ZONE = "Asia/Kolkata";

type Numeric = number | string | { toString(): string } | null | undefined;

function toNumber(value: Numeric): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(n) ? n : null;
}

/** "₹1,25,000.00" — the currency symbol comes from the record's own currency. */
export function formatMoney(value: Numeric, currency = "INR"): string {
  const n = toNumber(value);
  if (n === null) return "—";
  try {
    return new Intl.NumberFormat(LOCALE, { style: "currency", currency, minimumFractionDigits: 2 }).format(n);
  } catch {
    // Unknown currency code: fall back to the number plus the code.
    return `${new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ${currency}`;
  }
}

/** Plain grouped number, e.g. stock quantities: "1,250.5". */
export function formatNumber(value: Numeric, maxFractionDigits = 2): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: maxFractionDigits }).format(n);
}

/** "17 Dec 2026" */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: TIME_ZONE }).format(d);
}

/** "17 Dec 2026, 10:15 am" */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(d);
}

// ---------- Status codes → readable labels ----------

const LABEL_OVERRIDES: Record<string, string> = {
  NPD_EXECUTIVE: "NPD Executive",
  PROJECT_LEAD: "Project Lead",
  TODO: "To do",
};

/** "ON_HOLD" → "On hold", "PARTIALLY_PAID" → "Partially paid". */
export function statusLabel(code: string | null | undefined): string {
  if (!code) return "—";
  const override = LABEL_OVERRIDES[code];
  if (override) return override;
  const text = code.toLowerCase().split("_").filter(Boolean).join(" ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : code;
}

const GOOD = new Set([
  "ACTIVE",
  "APPROVED",
  "ACCEPTED",
  "PAID",
  "ACKNOWLEDGED",
  "CONVERTED",
  "DONE",
  "COMPLETE",
  "COMPLETED",
  "FULFILLED",
  "QUALIFIED",
  "ADDRESSED",
  "CLIENT_VISIBLE",
]);
const WARN = new Set(["CANCELLED", "REJECTED", "LOST", "BLOCKED", "OVERDUE", "DECLINED", "REVISION_REQUESTED"]);
const PENDING = new Set([
  "ON_HOLD",
  "PENDING",
  "SUBMITTED",
  "IN_REVIEW",
  "INTERNAL_REVIEW",
  "IN_PROGRESS",
  "SENT",
  "PARTIALLY_PAID",
  "OPEN",
  "PLANNED",
]);

/** The fm-badge class that matches a status's meaning. */
export function statusBadgeClass(code: string | null | undefined): string {
  if (!code) return "fm-badge";
  if (GOOD.has(code)) return "fm-badge fm-badge-good";
  if (WARN.has(code)) return "fm-badge fm-badge-warn";
  if (PENDING.has(code)) return "fm-badge fm-badge-gold";
  return "fm-badge";
}
