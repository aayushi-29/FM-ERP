import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { NewLeadForm } from "./new-lead-form";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { ListToolbar, param, pickStatus } from "@/app/components/list-toolbar";
import { formatDate } from "@/lib/ui/format";
import { Pager } from "@/app/components/pager";
import { pageSlice, readPage } from "@/lib/ui/paging";

const LEAD_STATUSES = ["OPEN", "QUALIFIED", "CONVERTED", "LOST"] as const;

export const metadata: Metadata = { title: "Leads" };

// Admin + Project Lead, both full access to the whole pipeline — see the
// interpretation flag in app/api/leads/route.ts for why there's no
// per-lead scoping here (a Lead predates any ClientOrganization/Project
// to scope by). Internal tooling, not the final themed UI.
export default async function LeadsPage(
  props: { searchParams: Promise<{ q?: string | string[]; status?: string | string[]; page?: string | string[] }> }
) {
  const searchParams = await props.searchParams;
  const user = await requireRoleOrRedirect(["ADMIN", "PROJECT_LEAD"]);

  const q = param(searchParams.q);
  const status = pickStatus(param(searchParams.status), LEAD_STATUSES);

  const page = readPage(searchParams.page);
  const where = {
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { companyName: { contains: q, mode: "insensitive" as const } },
            { contactName: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [total, leads] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({ where, orderBy: { createdAt: "desc" }, ...pageSlice(page) }),
  ]);

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads" }]} />
      <div className="fm-page-head">
        <h1>Leads</h1>
        <p>
          The sales pipeline, before a company becomes a client organization. Converting a lead creates its
          client organization and first project in one step.
        </p>
      </div>

      <ListToolbar
        basePath="/leads"
        q={q}
        status={status}
        statuses={LEAD_STATUSES}
        placeholder="Search company, contact or email"
        resultCount={total}
      />

      {leads.length === 0 ? (
        <p className="fm-empty">{q || status ? "No leads match this search." : "No leads yet. Add your first one below."}</p>
      ) : (
        <div className="fm-section-grid">
          {leads.map((l) => (
            <Link key={l.id} href={`/leads/${l.id}`} className="glass glass-sm glass-card fm-entity-card">
              <div className="fm-entity-card-head">
                <div>
                  <h3>{l.companyName}</h3>
                  <p className="fm-li-meta">
                    {l.contactName}
                    {l.email ? ` · ${l.email}` : ""}
                  </p>
                </div>
                <StatusBadge status={l.status} />
              </div>

              <div className="fm-entity-card-foot">
                <span className="fm-entity-card-cta">Open →</span>
                <span className="fm-li-meta">Added {formatDate(l.createdAt)}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
      <Pager basePath="/leads" params={{ q, status }} total={total} page={page} noun="leads" />

      <div className="glass glass-sm glass-card fm-section" style={{ marginTop: 24, maxWidth: 420 }}>
        <h3>Add a lead</h3>
        <NewLeadForm />
      </div>
    </Shell>
  );
}
