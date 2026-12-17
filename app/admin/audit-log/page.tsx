import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDateTime } from "@/lib/ui/format";
import { AUDIT_CATEGORIES, auditCategoryLabel, describeAuditAction } from "@/lib/audit-categories";
import { AUDIT_RANGES, buildAuditWhere, filtersToParams, parseAuditFilters } from "@/lib/audit-query";
import { summarizeAuditDetails } from "@/lib/audit-details";
import { recordTypeLabel, resolveAuditTargets, shortId, targetKey } from "@/lib/audit-targets";
import { AutoSubmitSelect } from "./auto-submit-select";
import "../admin.css";

export const metadata: Metadata = { title: "Audit Log" };

const PAGE_SIZE = 50;

const CATEGORY_BADGE: Record<string, string> = {
  security: "fm-badge fm-badge-warn",
  users: "fm-badge fm-badge-gold",
  clients: "fm-badge fm-badge-olive",
  projects: "fm-badge fm-badge-good",
  materials: "fm-badge fm-badge-olive",
  finance: "fm-badge fm-badge-ink",
  documents: "fm-badge",
  privacy: "fm-badge fm-badge-ink",
  other: "fm-badge",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function buildHref(params: Record<string, string | undefined>, overrides: Record<string, string | undefined> = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...overrides })) {
    if (value) qs.set(key, value);
  }
  const query = qs.toString();
  return query ? `/admin/audit-log?${query}` : "/admin/audit-log";
}

// Admin-only, read-only (baseline §10: append-only, no edit/delete UI
// anywhere for this data). 17 Dec 2026: sorted into categories (sign-ins,
// users, clients, projects, materials, finance, documents, privacy) with
// filters for who, when and free text. Filters are plain GET query params,
// so a filtered view is a bookmarkable URL.
export default async function AuditLogPage(props: { searchParams: Promise<SearchParams> }) {
  const searchParams = await props.searchParams;
  const user = await requireRoleOrRedirect(["ADMIN"]);

  const source = { get: (k: string) => first(searchParams[k]) ?? null };
  const filters = parseAuditFilters(source);
  const page = Math.max(1, Number.parseInt(first(searchParams.page) ?? "1", 10) || 1);
  const where = buildAuditWhere(filters);
  const params = filtersToParams(filters, { from: first(searchParams.from), to: first(searchParams.to) });

  // The record-type and action dropdowns list what exists in the chosen area.
  const optionsWhere = buildAuditWhere({ category: filters.category });

  const [entries, total, byCategory, people, byType, byAction] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { id: true, name: true, email: true, deletedAt: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({
      by: ["category"],
      where: buildAuditWhere(filters, { ignoreCategory: true }),
      _count: { _all: true },
    }),
    prisma.user.findMany({
      select: { id: true, name: true, email: true, deletedAt: true },
      orderBy: { name: "asc" },
    }),
    prisma.auditLog.groupBy({ by: ["targetType"], where: optionsWhere, _count: { _all: true } }),
    prisma.auditLog.groupBy({ by: ["action"], where: optionsWhere, _count: { _all: true } }),
  ]);

  const targets = await resolveAuditTargets(entries);
  const typeOptions = byType
    .filter((r) => r.targetType !== "Auth")
    .map((r) => ({ value: r.targetType, label: recordTypeLabel(r.targetType), n: r._count._all }))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (filters.targetType && !typeOptions.some((o) => o.value === filters.targetType)) {
    typeOptions.push({ value: filters.targetType, label: recordTypeLabel(filters.targetType), n: 0 });
  }
  const actionOptions = byAction
    .map((r) => ({ value: r.action, label: describeAuditAction(r.action), n: r._count._all }))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (filters.action && !actionOptions.some((o) => o.value === filters.action)) {
    actionOptions.push({ value: filters.action, label: describeAuditAction(filters.action), n: 0 });
  }

  // When the view is narrowed to one record ("History of …"), name it.
  let focusLabel: string | null = null;
  if (filters.targetType && filters.targetId) {
    const key = targetKey(filters.targetType, filters.targetId);
    focusLabel =
      targets.get(key) ??
      (await resolveAuditTargets([{ targetType: filters.targetType, targetId: filters.targetId, before: null, after: null }])).get(key) ??
      shortId(filters.targetId);
  }

  const counts = new Map(byCategory.map((row) => [row.category, row._count._all]));
  const allCount = byCategory.reduce((sum, row) => sum + row._count._all, 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Object.values(params).some(Boolean);

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Audit log" }]} />
      <div className="fm-page-head">
        <h1>Audit log</h1>
        <p>Every sign-in and every sensitive change, sorted by area. Read-only: nothing here can be edited or deleted.</p>
      </div>

      <form method="get" action="/admin/audit-log" className="fm-list-toolbar fm-audit-filters glass glass-sm" role="search">
        <label className="fm-audit-field">
          <span>Area</span>
          <AutoSubmitSelect name="category" defaultValue={filters.category ?? ""}>
            <option value="">All areas ({allCount})</option>
            {AUDIT_CATEGORIES.map((c) => {
              const n = counts.get(c.id) ?? 0;
              if (c.id === "other" && n === 0 && filters.category !== c.id) return null;
              return (
                <option key={c.id} value={c.id}>
                  {c.label} ({n})
                </option>
              );
            })}
          </AutoSubmitSelect>
        </label>
        <label className="fm-audit-field">
          <span>Person</span>
          <AutoSubmitSelect name="actorId" defaultValue={params.actorId ?? ""}>
            <option value="">Everyone</option>
            <option value="none">No account (unknown email)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.deletedAt ? " (deleted)" : ` · ${p.email}`}
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        <label className="fm-audit-field">
          <span>Record type</span>
          <AutoSubmitSelect name="targetType" defaultValue={filters.targetType ?? ""}>
            <option value="">All records</option>
            {typeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} ({o.n})
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        <label className="fm-audit-field">
          <span>Action</span>
          <AutoSubmitSelect name="action" defaultValue={filters.action ?? ""}>
            <option value="">All actions</option>
            {actionOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} ({o.n})
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        <label className="fm-audit-field">
          <span>When</span>
          <AutoSubmitSelect name="range" defaultValue={filters.range ?? ""}>
            <option value="">Any time</option>
            {AUDIT_RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        {filters.range === "custom" ? (
          <>
            <label className="fm-audit-field">
              <span>From</span>
              <input type="date" name="from" defaultValue={params.from ?? ""} />
            </label>
            <label className="fm-audit-field">
              <span>To</span>
              <input type="date" name="to" defaultValue={params.to ?? ""} />
            </label>
          </>
        ) : null}
        <label className="fm-audit-field fm-audit-search">
          <span>Search</span>
          <input
            type="search"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Person, email or action…"
            autoComplete="off"
          />
        </label>
        {filters.targetId ? <input type="hidden" name="targetId" value={filters.targetId} /> : null}
        <div className="fm-audit-actions">
          <button type="submit">Filter</button>
          {filtered ? (
            <Link href="/admin/audit-log" className="fm-list-toolbar-clear">
              Clear all
            </Link>
          ) : null}
          <span className="fm-list-toolbar-count" aria-live="polite">
            {total} {total === 1 ? "entry" : "entries"}
          </span>
        </div>
      </form>

      {focusLabel ? (
        <p className="fm-audit-focus">
          Showing the history of {recordTypeLabel(filters.targetType ?? "").toLowerCase()} <strong>{focusLabel}</strong>.{" "}
          <Link href={buildHref(params, { targetId: undefined, page: undefined })}>Show all records</Link>
        </p>
      ) : null}

      <section className="fm-table-card">
        <div className="fm-table-scroll">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Area</th>
                <th>What</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="fm-empty">
                    Nothing matches these filters.
                  </td>
                </tr>
              ) : (
                entries.map((e) => {
                  const failed = e.action === "auth.sign_in_failed";
                  return (
                    <tr key={e.id}>
                      <td className="fm-audit-when">{formatDateTime(e.createdAt)}</td>
                      <td>
                        {e.actor ? (
                          <>
                            <strong>{e.actor.name}</strong>
                            <span className="fm-li-meta">{e.actor.deletedAt ? "Deleted account" : e.actor.email}</span>
                          </>
                        ) : (
                          <span className="fm-li-meta">No account</span>
                        )}
                      </td>
                      <td>
                        <span className={CATEGORY_BADGE[e.category] ?? "fm-badge"}>{auditCategoryLabel(e.category)}</span>
                      </td>
                      <td>
                        <span className={failed ? "fm-text-danger" : undefined}>{describeAuditAction(e.action)}</span>
                        {/* A sign-in's record is the person in the Who column already. */}
                        {!e.action.startsWith("auth.") && e.targetType !== "Auth" && e.targetId && e.targetId !== "unknown" ? (
                          <span className="fm-li-meta">
                            {recordTypeLabel(e.targetType)}:{" "}
                            <Link
                              href={buildHref(
                                { category: params.category },
                                { targetType: e.targetType, targetId: e.targetId },
                              )}
                              title="Show everything that happened to this record"
                            >
                              {targets.get(targetKey(e.targetType, e.targetId)) ?? shortId(e.targetId)}
                            </Link>
                          </span>
                        ) : null}
                      </td>
                      <td className="fm-audit-details">{summarizeAuditDetails(e.action, e.before, e.after)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="fm-audit-pager">
          {page > 1 ? (
            <Link href={buildHref(params, { page: String(page - 1) })}>&larr; Newer</Link>
          ) : (
            <span className="fm-li-meta">&larr; Newer</span>
          )}
          <span className="fm-li-meta">
            Page {page} of {totalPages}
          </span>
          {page < totalPages ? (
            <Link href={buildHref(params, { page: String(page + 1) })}>Older &rarr;</Link>
          ) : (
            <span className="fm-li-meta">Older &rarr;</span>
          )}
        </div>
      </section>
    </Shell>
  );
}
