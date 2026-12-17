// CSV export helpers. Files open straight in Excel: a UTF-8 byte-order mark
// so ₹ and accented names read correctly, CRLF line endings, and quoting
// per RFC 4180.
//
// Cells that start with = + - @ (or a tab or carriage return) are prefixed
// with an apostrophe so a spreadsheet never runs them as a formula
// ("CSV injection"). Plain numbers, including negative ones, are left as
// numbers.

export type CsvValue = string | number | boolean | Date | null | undefined | { toString(): string };

const NUMBER_LIKE = /^-?\d+(\.\d+)?$/;
const FORMULA_START = /^[=+\-@\t\r]/;

/** "2026-12-17" in India time, so dates sort and read the same in Excel. */
export function csvDate(d: Date | null | undefined): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  let s = value instanceof Date ? value.toISOString() : value.toString();
  if (!NUMBER_LIKE.test(s) && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** A download response; `name` becomes e.g. "invoices-2026-12-17.csv". */
export function csvResponse(name: string, csv: string, now = new Date()): Response {
  const safe = name.replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safe}-${csvDate(now)}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Most rows one export returns, so a huge table can't stall the server. */
export const CSV_ROW_LIMIT = 10000;
