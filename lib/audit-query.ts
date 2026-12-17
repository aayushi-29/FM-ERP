import type { Prisma } from "@prisma/client";
import { isAuditCategory, type AuditCategory } from "@/lib/audit-categories";

// 17 Dec 2026: one place that turns the Activity log's filters (from the
// page's URL or the API's query string) into a database query, so the
// page and /api/audit-log always agree. Bad or unknown values are dropped
// rather than breaking the query.

export type AuditFilters = {
  category?: AuditCategory;
  actorId?: string;
  // "none" = rows with no account behind them (failed sign-in, unknown email)
  noActor?: boolean;
  from?: Date;
  to?: Date; // exclusive
  q?: string;
  targetType?: string;
  targetId?: string;
  action?: string;
  // A quick period picked from the dropdown; From/To, when set, win.
  range?: AuditRange;
};

export const AUDIT_RANGES = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 3 months" },
  { id: "custom", label: "Pick dates…" },
] as const;

export type AuditRange = (typeof AUDIT_RANGES)[number]["id"];

const RANGE_IDS = new Set<string>(AUDIT_RANGES.map((r) => r.id));

/** Start of today in India time, as an instant. */
function startOfTodayIst(now: Date): Date {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const day = ist.toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00+05:30`);
}

export function rangeStart(range: AuditRange | undefined, now = new Date()): Date | undefined {
  const today = startOfTodayIst(now);
  const days = { today: 0, "7d": 6, "30d": 29, "90d": 89 } as Record<string, number>;
  if (!range || !(range in days)) return undefined;
  return new Date(today.getTime() - (days[range] ?? 0) * 24 * 60 * 60 * 1000);
}

type Source = { get(name: string): string | null | undefined };

const MAX_TEXT = 100;

function text(src: Source, key: string): string | undefined {
  const v = src.get(key)?.trim();
  return v ? v.slice(0, MAX_TEXT) : undefined;
}

// Dates are picked as calendar days in India time (the app's time zone,
// lib/ui/format.ts); "to" includes the whole of that day.
const IST_OFFSET = "+05:30";

export function parseDay(value: string | undefined, endOfDay = false): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00${IST_OFFSET}`);
  if (Number.isNaN(d.getTime())) return undefined;
  if (endOfDay) d.setTime(d.getTime() + 24 * 60 * 60 * 1000);
  return d;
}

export function parseAuditFilters(src: Source, now = new Date()): AuditFilters {
  const category = text(src, "category");
  const actor = text(src, "actorId");
  const rawRange = text(src, "range");
  const range = rawRange && RANGE_IDS.has(rawRange) ? (rawRange as AuditRange) : undefined;
  const from = parseDay(text(src, "from"));
  const to = parseDay(text(src, "to"), true);
  const custom = Boolean(from || to);
  return {
    category: isAuditCategory(category) ? category : undefined,
    actorId: actor && actor !== "none" ? actor : undefined,
    noActor: actor === "none" || undefined,
    // Typed dates count only with "Pick dates…" (or no period chosen, for
    // old links); a quick period otherwise sets the start.
    from: range && range !== "custom" ? rangeStart(range, now) : from,
    to: range && range !== "custom" ? undefined : to,
    range: range ?? (custom ? "custom" : undefined),
    q: text(src, "q"),
    targetType: text(src, "targetType"),
    targetId: text(src, "targetId"),
    action: text(src, "action"),
  };
}

/** Everything except the category, so each category's count can respect the other filters. */
export function buildAuditWhere(f: AuditFilters, opts: { ignoreCategory?: boolean } = {}): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [];

  if (f.category && !opts.ignoreCategory) and.push({ category: f.category });
  if (f.actorId) and.push({ actorId: f.actorId });
  if (f.noActor) and.push({ actorId: null });
  if (f.from || f.to) {
    and.push({ createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) } });
  }
  if (f.targetType) and.push({ targetType: f.targetType });
  if (f.targetId) and.push({ targetId: f.targetId });
  // Picked from a dropdown of the actions in the log, so an exact match.
  if (f.action) and.push({ action: f.action });
  if (f.q) {
    const q = f.q;
    and.push({
      OR: [
        { action: { contains: q, mode: "insensitive" } },
        { targetType: { contains: q, mode: "insensitive" } },
        { targetId: { contains: q } },
        { actor: { name: { contains: q, mode: "insensitive" } } },
        { actor: { email: { contains: q, mode: "insensitive" } } },
        // The email typed at a sign-in, including ones with no account.
        { after: { path: ["email"], string_contains: q.toLowerCase() } },
      ],
    });
  }

  return and.length ? { AND: and } : {};
}

/** The filters as URL query values, for links that keep the current view. */
export function filtersToParams(f: AuditFilters, raw: { from?: string; to?: string }): Record<string, string | undefined> {
  const custom = f.range === "custom";
  return {
    category: f.category,
    actorId: f.noActor ? "none" : f.actorId,
    range: f.range,
    from: custom && f.from ? raw.from : undefined,
    to: custom && f.to ? raw.to : undefined,
    q: f.q,
    targetType: f.targetType,
    targetId: f.targetId,
    action: f.action,
  };
}
