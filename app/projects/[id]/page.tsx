import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { CLIENT_SAFE_PROJECT_SELECT } from "@/lib/projects/scope";
import { TaskList } from "./task-list";
import { NewTaskForm } from "./new-task-form";
import { MilestoneList } from "./milestone-list";
import { NewMilestoneForm } from "./new-milestone-form";
import { AssignForm } from "./assign-form";
import { HandoverControl } from "./handover-control";
import { Shell } from "@/app/components/shell";
import { formatDate, formatMoney, statusLabel } from "@/lib/ui/format";
import { StatusBadge } from "@/app/components/status-badge";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const project = await prisma.project.findUnique({ where: { id: params.id }, select: { name: true } });
  return { title: project?.name ?? "Project" };
}

export default async function ProjectDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  await assertProjectAccessOrRedirect(user, params.id);

  if (user.role === "CLIENT") {
    const project = await prisma.project.findUnique({
      where: { id: params.id },
      select: {
        ...CLIENT_SAFE_PROJECT_SELECT,
        milestones: true,
        // 29 Oct 2026 (second pass), item #4: read-only task tracking —
        // title/status/assignee/dates only, no edit affordance anywhere in
        // this branch. assignedAt/completedAt shown alongside the status
        // so the client sees a "delivery style" trail, not raw timestamps
        // from createdAt/updatedAt that could be edits unrelated to status.
        tasks: {
          select: { id: true, title: true, status: true, dueDate: true, assignedAt: true, completedAt: true, assignee: { select: { name: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!project) notFound();

    // 29 Oct 2026 (third pass): a direct path to paying the 60% advance,
    // not just a locked-work banner. Only looked up while the advance is
    // still unverified (execution-gate.ts's only unlock condition); once
    // verified, there's nothing left to pay here. A DRAFT invoice is
    // excluded — isInvoiceVisibleToClient hides those from Client, same
    // rule as everywhere else invoices are shown to a Client.
    const advanceInvoice = !project.advancePaymentVerifiedAt
      ? await prisma.invoice.findFirst({
          where: { projectId: project.id, paymentStage: "ADVANCE_60", status: { not: "DRAFT" } },
          select: { id: true, invoiceNumber: true, amount: true, currency: true },
        })
      : null;

    // Item #3: MRP visibility — reads ONLY the single published number,
    // never the CostSheet itself (canReadCosting still denies Client any
    // direct access to that model/route).
    const publishedMrp = await prisma.costSheet.findFirst({
      where: { projectId: project.id, mrpPublishedAt: { not: null } },
      orderBy: { mrpPublishedAt: "desc" },
      select: { recommendedMrp: true, currency: true, mrpPublishedAt: true },
    });

    const taskStatusLabel: Record<string, string> = {
      TODO: "To do",
      IN_PROGRESS: "In progress",
      BLOCKED: "Blocked",
      DONE: "Delivered",
    };
    const taskStatusBadgeClass: Record<string, string> = {
      TODO: "fm-badge",
      IN_PROGRESS: "fm-badge fm-badge-gold",
      BLOCKED: "fm-badge fm-badge-warn",
      DONE: "fm-badge fm-badge-good",
    };

    return (
      <Shell user={user}>
        <div className="fm-page-head">
          <h1>{project.name}</h1>
          <p className="fm-muted">
            {statusLabel(project.status)}
            {project.targetDate ? ` · target ${formatDate(project.targetDate)}` : ""}
            {project.lead ? ` · led by ${project.lead.name}` : ""}
          </p>
        </div>

        {!project.advancePaymentVerifiedAt ? (
          <div className="fm-advance-banner" role="status">
            Work on this project starts once your 60% advance payment is verified.
            {advanceInvoice ? (
              <>
                {" "}
                <Link href={`/invoices/${advanceInvoice.id}`} style={{ fontWeight: 600 }}>
                  Pay {formatMoney(advanceInvoice.amount, advanceInvoice.currency)} now →
                </Link>{" "}
                — send us your payment details there and we&apos;ll confirm it.
              </>
            ) : (
              " You'll see a notification here as soon as that happens."
            )}
          </div>
        ) : null}

        {publishedMrp?.recommendedMrp ? (
          <div className="fm-stat-row">
            <div className="glass glass-sm fm-stat">
              <div className="fm-stat-value">
                {formatMoney(publishedMrp.recommendedMrp, publishedMrp.currency)}
              </div>
              <div className="fm-stat-label">MRP</div>
            </div>
          </div>
        ) : null}

        <div className="fm-section-grid" style={{ marginTop: 20 }}>
          <div className="glass glass-sm glass-card fm-section">
            <h3>Milestones</h3>
            <MilestoneList
              milestones={project.milestones.map((m) => ({
                id: m.id,
                title: m.title,
                status: m.status,
                dueDate: m.dueDate ? m.dueDate.toISOString() : null,
              }))}
              role="CLIENT"
              executionUnlocked={!!project.advancePaymentVerifiedAt}
            />
          </div>

          <div className="glass glass-sm glass-card fm-section">
            <h3>Tasks</h3>
            {project.tasks.length === 0 ? (
              <p className="fm-empty">Nothing here right now.</p>
            ) : (
              <ul>
                {project.tasks.map((t: (typeof project.tasks)[number]) => (
                  <li key={t.id}>
                    {t.title}
                    {" "}
                    <span className={taskStatusBadgeClass[t.status]}>{taskStatusLabel[t.status] ?? t.status}</span>
                    <span className="fm-li-meta">
                      {t.assignee ? `${t.assignee.name} · ` : ""}
                      {t.dueDate ? `due ${formatDate(t.dueDate)}` : "no due date"}
                      {t.assignedAt ? ` · assigned ${formatDate(t.assignedAt)}` : ""}
                      {t.completedAt ? ` · completed ${formatDate(t.completedAt)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="glass glass-sm glass-card fm-section">
            <h3>Timeline</h3>
            <Link href={`/projects/${project.id}/timeline`}>See everything in date order →</Link>
          </div>

          <div className="glass glass-sm glass-card fm-section">
            <h3>Documents</h3>
            <Link href={`/projects/${project.id}/documents`}>Open documents →</Link>
          </div>

          <div className="glass glass-sm glass-card fm-section">
            <h3>Invoices</h3>
            <Link href={`/projects/${project.id}/costing`}>Open invoices →</Link>
          </div>
        </div>
      </Shell>
    );
  }

  const project = await prisma.project.findUnique({
    where: { id: params.id },
    include: {
      clientOrg: { select: { name: true } },
      lead: { select: { name: true } },
      tasks: {
        select: { id: true, title: true, status: true, dueDate: true, assignee: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
      milestones: { orderBy: { createdAt: "asc" } },
      assignments: { include: { user: { select: { id: true, name: true, role: true } } } },
    },
  });
  if (!project) notFound();

  const canManage = user.role === "ADMIN" || user.role === "PROJECT_LEAD";
  const assignedUserIds = new Set(project.assignments.map((a) => a.userId));

  // 29 Oct 2026 (third pass): the lock banner below used to say "Go verify
  // the advance invoice" even when no ADVANCE_60 invoice had been raised
  // yet — there was nothing to verify, so the link just landed Admin on an
  // empty Costing & Invoicing page with no clue what to do next. This
  // tells the two states apart so the CTA actually matches what's needed:
  // raise + send the invoice first, then (once the client's paid and
  // claimed it) verify it.
  const advanceInvoice = !project.advancePaymentVerifiedAt
    ? await prisma.invoice.findFirst({
        where: { projectId: project.id, paymentStage: "ADVANCE_60" },
        select: { id: true, status: true },
      })
    : null;

  const candidates = canManage
    ? await prisma.user.findMany({
        where: {
          active: true,
          role: { in: ["PROJECT_LEAD", "NPD_EXECUTIVE"] },
          id: { notIn: Array.from(assignedUserIds) },
        },
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      })
    : [];

  return (
    <Shell user={user}>
      <h1>{project.name}</h1>
      <p className="fm-muted">
        {project.clientOrg.name} · {statusLabel(project.status)}
        {project.targetDate ? ` · target ${formatDate(project.targetDate)}` : ""}
        {" · led by "}{project.lead.name}
      </p>

      {!project.advancePaymentVerifiedAt ? (
        <div className="fm-advance-banner" role="status">
          Locked: the 60% advance payment hasn&apos;t been verified yet, so tasks, trials, and
          milestones can&apos;t be created or edited on this project.
          {user.role === "ADMIN" ? (
            <>
              {" "}
              {!advanceInvoice ? (
                <Link href={`/projects/${project.id}/costing`}>Raise the 60% advance invoice →</Link>
              ) : advanceInvoice.status === "DRAFT" ? (
                <Link href={`/invoices/${advanceInvoice.id}`}>Send the advance invoice to the client →</Link>
              ) : (
                <Link href={`/invoices/${advanceInvoice.id}`}>Go verify the advance payment →</Link>
              )}
            </>
          ) : null}
        </div>
      ) : null}

      <h2 className="fm-subhead">Team</h2>
      <ul>
        {project.assignments.map((a) => (
          <li key={a.id}>{a.user.name} — {a.user.role}</li>
        ))}
      </ul>
      {canManage ? <AssignForm projectId={project.id} candidates={candidates} /> : null}

      <h2 className="fm-subhead">Tasks</h2>
      <TaskList
        tasks={project.tasks.map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          assignee: t.assignee,
          dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        }))}
      />
      {canManage && project.advancePaymentVerifiedAt ? (
        <div style={{ marginTop: 10 }}>
          <NewTaskForm
            projectId={project.id}
            assignees={project.assignments.map((a) => a.user)}
            maxDueDate={project.targetDate ? project.targetDate.toISOString().slice(0, 10) : undefined}
          />
        </div>
      ) : null}

      <h2 className="fm-subhead">Milestones</h2>
      <MilestoneList
        milestones={project.milestones.map((m) => ({
          id: m.id,
          title: m.title,
          status: m.status,
          dueDate: m.dueDate ? m.dueDate.toISOString() : null,
        }))}
        role={user.role}
        executionUnlocked={!!project.advancePaymentVerifiedAt}
      />
      {canManage && project.advancePaymentVerifiedAt ? (
        <div style={{ marginTop: 10 }}>
          <NewMilestoneForm
            projectId={project.id}
            maxDueDate={project.targetDate ? project.targetDate.toISOString().slice(0, 10) : undefined}
          />
        </div>
      ) : null}

      <h2 className="fm-subhead">Timeline</h2>
      <p className="fm-muted">Milestones, tasks, trials and approvals in date order.</p>
      <Link href={`/projects/${project.id}/timeline`}>Open timeline →</Link>

      <h2 className="fm-subhead">Products &amp; formulations</h2>
      <p className="fm-muted">
        Track recipes, process notes, trials, and client approvals for this project.
      </p>
      <Link href={`/projects/${project.id}/products`}>Open products →</Link>

      <h2 className="fm-subhead">Documents</h2>
      <p className="fm-muted">
        Contracts, technical specs, trial records, and anything shared with the client.
      </p>
      <Link href={`/projects/${project.id}/documents`}>Open documents →</Link>

      {user.role !== "NPD_EXECUTIVE" ? (
        <>
          <h2 className="fm-subhead">Costing &amp; Invoicing</h2>
          <p className="fm-muted">
            Cost sheets, expenses, and invoices for this project.
          </p>
          <Link href={`/projects/${project.id}/costing`}>Open costing &amp; invoicing →</Link>
        </>
      ) : null}

      {user.role === "ADMIN" && project.status !== "COMPLETED" ? (
        <>
          <h2 className="fm-subhead">Final handover</h2>
          <p className="fm-muted">
            Marks the project complete. Blocked until the 15% final payment is verified.
          </p>
          <HandoverControl projectId={project.id} />
        </>
      ) : null}
      {project.status === "COMPLETED" ? (
        <p style={{ color: "#2a7a2a", fontSize: ".9rem", marginTop: 16 }}>
          ✓ Final product handed over — this project is complete.
        </p>
      ) : null}
    </Shell>
  );
}
