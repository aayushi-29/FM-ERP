import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDateTime } from "@/lib/ui/format";
import { AUDIT_CATEGORIES, auditCategoryLabel, describeAuditAction } from "@/lib/audit-categories";
import { buildAuditWhere, filtersToParams, parseAuditFilters } from "@/lib/audit-query";
import { summarizeAuditDetails } from "@/lib/audit-details";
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
export default async function AuditLogPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRoleOrRedirect(["ADMIN"]);

  const source = { get: (k: string) => first(searchParams[k]) ?? null };
  const filters = parseAuditFilters(source);
  const page = Math.max(1, Number.parseInt(first(searchParams.page) ?? "1", 10) || 1);
  const where = buildAuditWhere(filters);
  const params = filtersToParams(filters, { from: first(searchParams.from), to: first(searchParams.to) });

  const [entries, total, byCategory, people] = await Promise.all([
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
  ]);

  const counts = new Map(byCategory.map((row) => [row.category, row._count._all]));
  const allCount = byCategory.reduce((sum, row) => sum + row._count._all, 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Object.entries(params).some(([k, v]) => k !== "category" && Boolean(v));

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Audit log" }]} />
      <div className="fm-page-head">
        <h1>Audit log</h1>
        <p>Every sign-in and every sensitive change, sorted by area. Read-only: nothing here can be edited or deleted.</p>
      </div>

      <nav className="fm-chip-row" aria-label="Log categories">
        <Link
          href={buildHref(params, { category: undefined, page: undefined })}
          className={!filters.category ? "fm-chip fm-chip-active" : "fm-chip"}
          aria-current={!filters.category ? "page" : undefined}
        >
          All <span className="fm-chip-count">{allCount}</span>
        </Link>
        {AUDIT_CATEGORIES.map((c) => {
          const active = filters.category === c.id;
          const n = counts.get(c.id) ?? 0;
          if (c.id === "other" && n === 0 && !active) return null;
          return (
            <Link
              key={c.id}
              href={buildHref(params, { category: c.id, page: undefined })}
              className={active ? "fm-chip fm-chip-active" : "fm-chip"}
              aria-current={active ? "page" : undefined}
            >
              {c.label} <span className="fm-chip-count">{n}</span>
            </Link>
          );
        })}
      </nav>

      <form method="get" action="/admin/audit-log" className="fm-list-toolbar glass glass-sm" role="search">
        {filters.category ? <input type="hidden" name="category" value={filters.category} /> : null}
        <label className="fm-sr-only" htmlFor="audit-q">
          Search
        </label>
        <input
          id="audit-q"
          type="search"
          name="q"
          defaultValue={filters.q ?? ""}
          placeholder="Search action, person, email or record…"
          autoComplete="off"
        />
        <label className="fm-sr-only" htmlFor="audit-actor">
          Person
        </label>
        <select id="audit-actor" name="actorId" defaultValue={params.actorId ?? ""}>
          <option value="">Everyone</option>
          <option value="none">No account (unknown email)</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.deletedAt ? " (deleted)" : ` · ${p.email}`}
            </option>
          ))}
        </select>
        <label className="fm-audit-date">
          From
          <input type="date" name="from" defaultValue={params.from ?? ""} />
        </label>
        <label className="fm-audit-date">
          To
          <input type="date" name="to" defaultValue={params.to ?? ""} />
        </label>
        {filters.targetType ? <input type="hidden" name="targetType" value={filters.targetType} /> : null}
        {filters.targetId ? <input type="hidden" name="targetId" value={filters.targetId} /> : null}
        {filters.action ? <input type="hidden" name="action" value={filters.action} /> : null}
        <button type="submit">Filter</button>
        {filtered ? (
          <Link href={buildHref({ category: filters.category })} className="fm-list-toolbar-clear">
            Clear
          </Link>
        ) : null}
        <span className="fm-list-toolbar-count" aria-live="polite">
          {total} {total === 1 ? "entry" : "entries"}
        </span>
      </form>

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
                        <span className="fm-li-meta">
                          {e.targetType}
                          {e.targetId && e.targetId !== "unknown" ? ` · ${e.targetId}` : ""}
                        </span>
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
