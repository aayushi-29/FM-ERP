import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { StatusBadge } from "@/app/components/status-badge";
import { formatDate } from "@/lib/ui/format";
import { buildTimeline, splitTimeline, type TimelineEvent, type TimelineKind } from "@/lib/projects/timeline";

export const metadata: Metadata = { title: "Project timeline" };

const KIND_LABEL: Record<TimelineKind, string> = {
  project: "Project",
  payment: "Payment",
  milestone: "Milestone",
  task: "Task",
  trial: "Trial",
  approval: "Approval",
};

function EventList({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="fm-timeline">
      {events.map((e) => (
        <li key={e.id} className={`fm-timeline-item fm-timeline-${e.kind}${e.planned ? " fm-timeline-planned" : ""}`}>
          <span className="fm-timeline-dot" aria-hidden="true" />
          <div className="fm-timeline-body">
            <div className="fm-timeline-date">
              {formatDate(e.at)}
              <span className="fm-timeline-kind">{KIND_LABEL[e.kind]}</span>
            </div>
            <div className="fm-row-between">
              <strong>{e.href ? <Link href={e.href}>{e.title}</Link> : e.title}</strong>
              {e.status ? <StatusBadge status={e.status} /> : null}
            </div>
            {e.detail ? <div className="fm-li-meta">{e.detail}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

// One page with a project's milestones, tasks, trials and approvals in date
// order. Clients see only what their project page already shows them
// (milestones, tasks, project dates) plus approved recipe versions; trials
// and internal approval details stay with the team.
export default async function ProjectTimelinePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  await assertProjectAccessOrRedirect(user, params.id);
  const isClient = user.role === "CLIENT";

  const project = await prisma.project.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      name: true,
      createdAt: true,
      targetDate: true,
      advancePaymentVerifiedAt: true,
      milestones: { select: { id: true, title: true, status: true, dueDate: true, createdAt: true } },
      tasks: { select: { id: true, title: true, status: true, dueDate: true, completedAt: true } },
    },
  });
  if (!project) notFound();

  const versionWhere = {
    formulation: { product: { projectId: project.id } },
    ...(isClient ? { status: "APPROVED" as const } : {}),
  };
  const versionLabel = (v: { versionNumber: number; formulation: { name: string } }) =>
    `${v.formulation.name} v${v.versionNumber}`;

  let trials: { id: string; status: string; conductedAt: Date; versionId: string; versionLabel: string }[] = [];
  let approvals: {
    id: string;
    decision: string;
    decidedAt: Date;
    versionId: string;
    versionLabel: string;
    approverName?: string;
  }[] = [];

  if (isClient) {
    // Clients only ever see approved versions, and not who decided.
    const approved = await prisma.formulationVersion.findMany({
      where: { ...versionWhere, decidedAt: { not: null } },
      select: { id: true, versionNumber: true, decidedAt: true, formulation: { select: { name: true } } },
    });
    approvals = approved.map((v) => ({
      id: v.id,
      decision: "APPROVED",
      decidedAt: v.decidedAt as Date,
      versionId: v.id,
      versionLabel: versionLabel(v),
    }));
  } else {
    const versions = await prisma.formulationVersion.findMany({
      where: versionWhere,
      select: {
        id: true,
        versionNumber: true,
        formulation: { select: { name: true } },
        trials: { select: { id: true, status: true, conductedAt: true } },
        approvals: { select: { id: true, decision: true, decidedAt: true, approver: { select: { name: true } } } },
      },
    });
    trials = versions.flatMap((v) => v.trials.map((t) => ({ ...t, versionId: v.id, versionLabel: versionLabel(v) })));
    approvals = versions.flatMap((v) =>
      v.approvals.map((a) => ({
        id: a.id,
        decision: a.decision,
        decidedAt: a.decidedAt,
        versionId: v.id,
        versionLabel: versionLabel(v),
        approverName: a.approver.name,
      })),
    );
  }

  const events = buildTimeline({
    project,
    milestones: project.milestones,
    tasks: project.tasks,
    trials,
    approvals,
  });
  const { past, upcoming } = splitTimeline(events, new Date());

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={
          isClient
            ? [
                { label: "Portal", href: "/portal" },
                { label: project.name, href: `/projects/${project.id}` },
                { label: "Timeline" },
              ]
            : [
                { label: "Projects", href: "/projects" },
                { label: project.name, href: `/projects/${project.id}` },
                { label: "Timeline" },
              ]
        }
      />
      <div className="fm-page-head">
        <h1>Timeline</h1>
        <p>
          {project.name}: {isClient ? "milestones, tasks and approvals" : "milestones, tasks, trials and approvals"} in
          date order.
        </p>
      </div>

      <div className="fm-detail-grid">
        <section className="glass glass-sm fm-section">
          <h3>What has happened</h3>
          {past.length === 0 ? <p className="fm-empty">Nothing yet.</p> : <EventList events={past} />}
        </section>
        <section className="glass glass-sm fm-section">
          <h3>Coming up</h3>
          {upcoming.length === 0 ? <p className="fm-empty">Nothing scheduled.</p> : <EventList events={upcoming} />}
        </section>
      </div>
    </Shell>
  );
}
