import Link from "next/link";
import type { Metadata } from "next";
import { requireUserOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { getVisibleProjectIds, CLIENT_SAFE_PROJECT_SELECT } from "@/lib/projects/scope";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { ListToolbar } from "@/app/components/list-toolbar";
import { Pager } from "@/app/components/pager";
import { DownloadCsv } from "@/app/components/download-csv";
import { formatDate } from "@/lib/ui/format";
import { PROJECT_STATUSES, projectFilters, projectListWhere } from "@/lib/lists/filters";
import { pageSlice, readPage } from "@/lib/ui/paging";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage(
  props: {
    searchParams: Promise<{ q?: string | string[]; status?: string | string[]; page?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireUserOrRedirect();
  const visible = await getVisibleProjectIds(user);
  const filters = projectFilters(searchParams);
  const { q, status } = filters;
  const page = readPage(searchParams.page);
  // The visibility scope always applies; search and status only narrow it.
  const where = projectListWhere(visible, filters);
  const slice = { ...pageSlice(page), orderBy: { createdAt: "desc" as const } };

  const [total, projects] = await Promise.all([
    prisma.project.count({ where }),
    user.role === "CLIENT"
      ? prisma.project.findMany({ where, select: CLIENT_SAFE_PROJECT_SELECT, ...slice })
      : prisma.project.findMany({
          where,
          select: {
            id: true,
            name: true,
            status: true,
            targetDate: true,
            clientOrg: { select: { name: true } },
            lead: { select: { name: true } },
            // 29 Oct 2026 (third pass): counts for the entity-card stat row.
            _count: { select: { tasks: true, milestones: true } },
          },
          ...slice,
        }),
  ]);

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects" }]} />
      <div className="fm-page-head fm-page-head-row">
        <h1>Projects</h1>
        <div className="fm-head-actions">
          <DownloadCsv href="/api/export/projects" params={{ q, status }} />
          {user.role === "ADMIN" ? (
            <Link href="/projects/new" className="fm-btn">
              + New project
            </Link>
          ) : null}
        </div>
      </div>

      <ListToolbar
        basePath="/projects"
        q={q}
        status={status}
        statuses={PROJECT_STATUSES}
        placeholder="Search projects by name"
        resultCount={total}
      />

      {projects.length === 0 ? (
        <p className="fm-empty">{q || status ? "No projects match this search." : "No projects yet."}</p>
      ) : (
        <div className="fm-section-grid">
          {projects.map((p) => (
            <Link key={p.id} href={`/projects/${p.id}`} className="glass glass-sm glass-card fm-entity-card">
              <div className="fm-entity-card-head">
                <div>
                  <h3>{p.name}</h3>
                  <p className="fm-li-meta">
                    {"clientOrg" in p && p.clientOrg ? p.clientOrg.name : ""}
                    {"lead" in p && p.lead ? ` · led by ${p.lead.name}` : ""}
                  </p>
                </div>
                <StatusBadge status={p.status} />
              </div>

              <div className="fm-entity-card-stats">
                <div className="fm-entity-card-stat">
                  <span className="fm-entity-card-stat-value">{p._count.tasks}</span>
                  <span className="fm-entity-card-stat-label">Tasks</span>
                </div>
                <div className="fm-entity-card-stat">
                  <span className="fm-entity-card-stat-value">{p._count.milestones}</span>
                  <span className="fm-entity-card-stat-label">Milestones</span>
                </div>
                <div className="fm-entity-card-stat">
                  <span className="fm-entity-card-stat-value">
                    {p.targetDate ? formatDate(p.targetDate) : "—"}
                  </span>
                  <span className="fm-entity-card-stat-label">Target</span>
                </div>
              </div>

              <span className="fm-entity-card-cta">View project →</span>
            </Link>
          ))}
        </div>
      )}
      <Pager basePath="/projects" params={{ q, status }} total={total} page={page} noun="projects" />
    </Shell>
  );
}
