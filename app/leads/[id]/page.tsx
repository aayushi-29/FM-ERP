import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { LeadStatusActions } from "./lead-status-actions";
import { LeadNotesForm } from "./lead-notes-form";
import { ConvertLeadForm } from "./convert-lead-form";
import { ProposalSection } from "./proposal-section";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDate } from "@/lib/ui/format";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const lead = await prisma.lead.findUnique({ where: { id: params.id }, select: { companyName: true } });
  return { title: lead?.companyName ?? "Lead" };
}

export default async function LeadDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireRoleOrRedirect(["ADMIN", "PROJECT_LEAD"]);

  const lead = await prisma.lead.findUnique({ where: { id: params.id } });
  if (!lead) notFound();

  const convertedProject = lead.convertedToProjectId
    ? await prisma.project.findUnique({ where: { id: lead.convertedToProjectId }, select: { id: true, name: true } })
    : null;

  const projectLeads =
    user.role === "ADMIN" && lead.status !== "CONVERTED"
      ? await prisma.user.findMany({
          where: { role: "PROJECT_LEAD", active: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [];

  // 29 Oct 2026: Proposal workflow — confirmed with the user. Fetched for
  // every non-converted lead so the Proposals section and the
  // accepted-proposal gate on conversion (see lib/crm/proposals.ts) are
  // both visible here.
  const proposals =
    lead.status !== "CONVERTED"
      ? await prisma.proposal.findMany({
          where: { leadId: lead.id },
          include: {
            preparedBy: { select: { id: true, name: true } },
            reviewedBy: { select: { id: true, name: true } },
          },
          orderBy: [{ versionNumber: "desc" }],
        })
      : [];
  const hasAcceptedProposal = proposals.some((p) => p.status === "ACCEPTED");

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Leads", href: "/leads" }, { label: lead.companyName }]} />
      <div className="fm-page-head fm-page-head-row">
        <div>
          <h1>{lead.companyName}</h1>
          <p>
            {lead.contactName}
            {lead.email ? ` · ${lead.email}` : ""}
            {lead.phone ? ` · ${lead.phone}` : ""}
            {` · added ${formatDate(lead.createdAt)}`}
          </p>
        </div>
        <StatusBadge status={lead.status} />
      </div>

      <div className="fm-detail-grid">
        <section className="glass glass-sm fm-section">
          <h3>Description</h3>
          <LeadNotesForm id={lead.id} notes={lead.notes} />
        </section>

        <section className="glass glass-sm fm-section">
          {lead.status === "CONVERTED" ? (
            <>
              <h3>Converted</h3>
              <p>
                This lead is now a client project:{" "}
                {convertedProject ? <Link href={`/projects/${convertedProject.id}`}>{convertedProject.name}</Link> : "—"}
              </p>
            </>
          ) : (
            <>
              <h3>Update status</h3>
              <LeadStatusActions id={lead.id} status={lead.status as "OPEN" | "QUALIFIED" | "LOST"} />
            </>
          )}
        </section>
      </div>

      {lead.status !== "CONVERTED" ? (
        <>
          <section className="glass glass-sm fm-section fm-section-spaced">
            <h3>Proposals</h3>
            <ProposalSection
              leadId={lead.id}
              proposals={proposals.map((p) => ({
                id: p.id,
                versionNumber: p.versionNumber,
                status: p.status,
                title: p.title,
                content: p.content,
                reviewNotes: p.reviewNotes,
                clientDecisionNotes: p.clientDecisionNotes,
                sentAt: p.sentAt ? p.sentAt.toISOString() : null,
                decidedAt: p.decidedAt ? p.decidedAt.toISOString() : null,
                preparedBy: p.preparedBy,
                reviewedBy: p.reviewedBy,
              }))}
            />
          </section>

          {user.role === "ADMIN" ? (
            <section className="glass glass-sm fm-section fm-section-spaced">
              <h3>Convert to client &amp; project</h3>
              <p className="fm-muted">
                Creates a client organization named &quot;{lead.companyName}&quot;, a contact from this lead&apos;s
                details, and a new project under it, all in one step.
              </p>
              {!hasAcceptedProposal ? (
                <p className="fm-form-error">
                  Locked: this lead needs an accepted proposal (see above) before it can be converted.
                </p>
              ) : null}
              <ConvertLeadForm leadId={lead.id} defaultProjectName={lead.companyName} projectLeads={projectLeads} />
            </section>
          ) : null}
        </>
      ) : null}
    </Shell>
  );
}
