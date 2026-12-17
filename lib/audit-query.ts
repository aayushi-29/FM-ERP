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
};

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

export function parseAuditFilters(src: Source): AuditFilters {
  const category = text(src, "category");
  const actor = text(src, "actorId");
  return {
    category: isAuditCategory(category) ? category : undefined,
    actorId: actor && actor !== "none" ? actor : undefined,
    noActor: actor === "none" || undefined,
    from: parseDay(text(src, "from")),
    to: parseDay(text(src, "to"), true),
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
  if (f.action) and.push({ action: { contains: f.action, mode: "insensitive" } });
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
  return {
    category: f.category,
    actorId: f.noActor ? "none" : f.actorId,
    from: f.from ? raw.from : undefined,
    to: f.to ? raw.to : undefined,
    q: f.q,
    targetType: f.targetType,
    targetId: f.targetId,
    action: f.action,
  };
}
