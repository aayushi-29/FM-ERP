// Builds one date-ordered list of what happened (and what is due) on a
// project: project start and target date, milestones, tasks, trials and
// approvals. Pure function so it can be tested without a database; the
// page decides which inputs a role may see (clients never get trials,
// approvals or formulation versions).

export type TimelineKind = "project" | "milestone" | "task" | "trial" | "approval" | "payment";

export type TimelineEvent = {
  id: string;
  at: Date;
  kind: TimelineKind;
  title: string;
  detail?: string;
  status?: string;
  href?: string;
  /** True when the date is a due/target date rather than something that happened. */
  planned: boolean;
};

export type TimelineInput = {
  project: { id: string; name: string; createdAt: Date; targetDate: Date | null; advancePaymentVerifiedAt: Date | null };
  milestones: { id: string; title: string; status: string; dueDate: Date | null; createdAt: Date }[];
  tasks: { id: string; title: string; status: string; dueDate: Date | null; completedAt: Date | null }[];
  trials?: { id: string; status: string; conductedAt: Date; versionId: string; versionLabel: string }[];
  approvals?: { id: string; decision: string; decidedAt: Date; versionId: string | null; versionLabel: string; approverName?: string }[];
};

export function buildTimeline(input: TimelineInput): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const p = input.project;

  events.push({ id: `project-start-${p.id}`, at: p.createdAt, kind: "project", title: "Project started", planned: false });
  if (p.advancePaymentVerifiedAt) {
    events.push({
      id: `advance-${p.id}`,
      at: p.advancePaymentVerifiedAt,
      kind: "payment",
      title: "Advance payment verified",
      detail: "Work on the project unlocked",
      planned: false,
    });
  }
  if (p.targetDate) {
    events.push({ id: `project-target-${p.id}`, at: p.targetDate, kind: "project", title: "Target date", planned: true });
  }

  for (const m of input.milestones) {
    events.push({
      id: `milestone-${m.id}`,
      at: m.dueDate ?? m.createdAt,
      kind: "milestone",
      title: m.title,
      detail: m.dueDate ? "Milestone due" : "Milestone added",
      status: m.status,
      planned: !!m.dueDate && m.status !== "APPROVED",
    });
  }

  for (const t of input.tasks) {
    if (t.completedAt) {
      events.push({ id: `task-${t.id}`, at: t.completedAt, kind: "task", title: t.title, detail: "Task done", status: t.status, planned: false });
    } else if (t.dueDate) {
      events.push({ id: `task-${t.id}`, at: t.dueDate, kind: "task", title: t.title, detail: "Task due", status: t.status, planned: true });
    }
  }

  for (const tr of input.trials ?? []) {
    events.push({
      id: `trial-${tr.id}`,
      at: tr.conductedAt,
      kind: "trial",
      title: `Trial of ${tr.versionLabel}`,
      status: tr.status,
      href: `/formulation-versions/${tr.versionId}`,
      planned: tr.status === "PLANNED",
    });
  }

  for (const a of input.approvals ?? []) {
    events.push({
      id: `approval-${a.id}`,
      at: a.decidedAt,
      kind: "approval",
      title: `${a.decision === "APPROVED" ? "Approved" : "Rejected"}: ${a.versionLabel}`,
      detail: a.approverName ? `By ${a.approverName}` : undefined,
      status: a.decision,
      href: a.versionId ? `/formulation-versions/${a.versionId}` : undefined,
      planned: false,
    });
  }

  // Oldest first; on the same instant keep a stable, readable order.
  const kindOrder: Record<TimelineKind, number> = { project: 0, payment: 1, milestone: 2, task: 3, trial: 4, approval: 5 };
  return events.sort((a, b) => a.at.getTime() - b.at.getTime() || kindOrder[a.kind] - kindOrder[b.kind]);
}

/** Splits at `now`: what already happened, and what is still ahead. */
export function splitTimeline(events: TimelineEvent[], now: Date): { past: TimelineEvent[]; upcoming: TimelineEvent[] } {
  const past: TimelineEvent[] = [];
  const upcoming: TimelineEvent[] = [];
  for (const e of events) (e.at.getTime() > now.getTime() ? upcoming : past).push(e);
  return { past, upcoming };
}
