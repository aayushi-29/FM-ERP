import { describe, expect, it } from "vitest";
import { buildTimeline, splitTimeline } from "@/lib/projects/timeline";

const d = (s: string) => new Date(s);

const base = {
  project: {
    id: "p1",
    name: "Granola",
    createdAt: d("2026-09-01T05:00:00Z"),
    targetDate: d("2027-02-01T05:00:00Z"),
    advancePaymentVerifiedAt: d("2026-09-05T05:00:00Z"),
  },
  milestones: [
    { id: "m1", title: "Concept", status: "APPROVED", dueDate: d("2026-10-01T05:00:00Z"), createdAt: d("2026-09-02T05:00:00Z") },
    { id: "m2", title: "No date", status: "PENDING", dueDate: null, createdAt: d("2026-09-03T05:00:00Z") },
  ],
  tasks: [
    { id: "t1", title: "Done task", status: "DONE", dueDate: d("2026-09-20T05:00:00Z"), completedAt: d("2026-09-18T05:00:00Z") },
    { id: "t2", title: "Open task", status: "TODO", dueDate: d("2027-01-10T05:00:00Z"), completedAt: null },
    { id: "t3", title: "Undated task", status: "TODO", dueDate: null, completedAt: null },
  ],
};

describe("buildTimeline", () => {
  it("orders every event by date, oldest first", () => {
    const events = buildTimeline({
      ...base,
      trials: [{ id: "tr1", status: "COMPLETE", conductedAt: d("2026-09-25T05:00:00Z"), versionId: "v1", versionLabel: "Base v1" }],
      approvals: [
        { id: "a1", decision: "APPROVED", decidedAt: d("2026-09-28T05:00:00Z"), versionId: "v1", versionLabel: "Base v1", approverName: "Asha" },
      ],
    });
    const times = events.map((e) => e.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(events.map((e) => e.id)).toEqual([
      "project-start-p1",
      "milestone-m2",
      "advance-p1",
      "task-t1",
      "trial-tr1",
      "approval-a1",
      "milestone-m1",
      "task-t2",
      "project-target-p1",
    ]);
  });

  it("uses completion date for done tasks, due date for open ones, and skips undated open tasks", () => {
    const events = buildTimeline(base);
    const t1 = events.find((e) => e.id === "task-t1");
    const t2 = events.find((e) => e.id === "task-t2");
    expect(t1?.at.toISOString()).toBe("2026-09-18T05:00:00.000Z");
    expect(t1?.planned).toBe(false);
    expect(t2?.planned).toBe(true);
    expect(events.some((e) => e.id === "task-t3")).toBe(false);
  });

  it("leaves trials and approvals out when they are not supplied", () => {
    const kinds = new Set(buildTimeline(base).map((e) => e.kind));
    expect(kinds.has("trial")).toBe(false);
    expect(kinds.has("approval")).toBe(false);
  });

  it("omits the approver line when no name is given", () => {
    const [approval] = buildTimeline({
      ...base,
      milestones: [],
      tasks: [],
      approvals: [{ id: "a1", decision: "APPROVED", decidedAt: d("2026-09-28T05:00:00Z"), versionId: "v1", versionLabel: "Base v1" }],
    }).filter((e) => e.kind === "approval");
    expect(approval?.title).toBe("Approved: Base v1");
    expect(approval?.detail).toBeUndefined();
  });
});

describe("splitTimeline", () => {
  it("splits at now", () => {
    const { past, upcoming } = splitTimeline(buildTimeline(base), d("2026-12-17T00:00:00Z"));
    expect(upcoming.map((e) => e.id)).toEqual(["task-t2", "project-target-p1"]);
    expect(past.length).toBeGreaterThan(0);
  });
});
