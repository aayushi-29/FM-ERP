import { prisma } from "@/lib/prisma";

// 17 Dec 2026: the Activity log shows what each row was about by name
// ("Invoice FM-2026-014", "Raw material: Cocoa butter") rather than the
// record's database id. Names are looked up in one query per record type
// for the rows on the page. A record that has since been deleted falls
// back to the name saved in the log row itself (before/after), and only
// then to a short id.

export const RECORD_TYPE_LABELS: Record<string, string> = {
  Auth: "Sign-in",
  Session: "Session",
  User: "User",
  ClientOrganization: "Client",
  ClientContact: "Client contact",
  Lead: "Lead",
  Proposal: "Proposal",
  Project: "Project",
  ProjectAssignment: "Project team",
  Milestone: "Milestone",
  Task: "Task",
  Product: "Product",
  Formulation: "Formulation",
  FormulationVersion: "Formulation version",
  IngredientLine: "Ingredient",
  Trial: "Trial",
  RevisionRequest: "Revision request",
  RawMaterial: "Raw material",
  Supplier: "Supplier",
  StockMovement: "Stock movement",
  StockBatch: "Stock batch",
  CostSheet: "Cost sheet",
  ProjectExpense: "Expense",
  Invoice: "Invoice",
  Payment: "Payment",
  PaymentClaim: "Payment claim",
  CreditNote: "Credit note",
  Document: "Document",
  DocumentVersion: "Document file",
  RawMaterialAttachment: "Raw material file",
  TrialAttachment: "Trial file",
  StoredFile: "File",
  DataSubjectRequest: "Data request",
  Export: "CSV export",
};

export function recordTypeLabel(type: string): string {
  if (RECORD_TYPE_LABELS[type]) return RECORD_TYPE_LABELS[type];
  // "SomeNewModel" -> "Some new model"
  const words = type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function humanEnum(v: string): string {
  const w = v.replace(/_/g, " ").toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

type Row = { targetType: string; targetId: string; before: unknown; after: unknown };

// Fields a log row's snapshot may carry that name the record. Never an
// account number or anything secret: only these keys are read.
const SNAPSHOT_NAME_KEYS = ["name", "title", "companyName", "invoiceNumber", "fileName", "email"] as const;

export function nameFromSnapshot(before: unknown, after: unknown): string | null {
  for (const snap of [after, before]) {
    if (!snap || typeof snap !== "object" || Array.isArray(snap)) continue;
    const o = snap as Record<string, unknown>;
    for (const key of SNAPSHOT_NAME_KEYS) {
      const v = o[key];
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 80);
    }
  }
  return null;
}

export function shortId(id: string): string {
  return id.length > 8 ? `#${id.slice(-6)}` : `#${id}`;
}

export function targetKey(type: string, id: string) {
  return `${type}:${id}`;
}

type Lookup = (ids: string[]) => Promise<Array<{ id: string; label: string }>>;

const LOOKUPS: Record<string, Lookup> = {
  User: async (ids) =>
    (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, deletedAt: true } })).map(
      (u) => ({ id: u.id, label: u.deletedAt ? `${u.name} (deleted)` : `${u.name} · ${u.email}` }),
    ),
  ClientOrganization: async (ids) =>
    (await prisma.clientOrganization.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      label: r.name,
    })),
  ClientContact: async (ids) =>
    (
      await prisma.clientContact.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, clientOrg: { select: { name: true } } },
      })
    ).map((r) => ({ id: r.id, label: `${r.name} (${r.clientOrg.name})` })),
  Lead: async (ids) =>
    (await prisma.lead.findMany({ where: { id: { in: ids } }, select: { id: true, companyName: true } })).map((r) => ({
      id: r.id,
      label: r.companyName,
    })),
  Proposal: async (ids) =>
    (await prisma.proposal.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, versionNumber: true } })).map(
      (r) => ({ id: r.id, label: `${r.title} (v${r.versionNumber})` }),
    ),
  Project: async (ids) =>
    (await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      label: r.name,
    })),
  Milestone: async (ids) =>
    (
      await prisma.milestone.findMany({
        where: { id: { in: ids } },
        select: { id: true, title: true, project: { select: { name: true } } },
      })
    ).map((r) => ({ id: r.id, label: `${r.title} (${r.project.name})` })),
  Task: async (ids) =>
    (
      await prisma.task.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, project: { select: { name: true } } } })
    ).map((r) => ({ id: r.id, label: `${r.title} (${r.project.name})` })),
  Product: async (ids) =>
    (await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      label: r.name,
    })),
  Formulation: async (ids) =>
    (await prisma.formulation.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      label: r.name,
    })),
  FormulationVersion: async (ids) =>
    (
      await prisma.formulationVersion.findMany({
        where: { id: { in: ids } },
        select: { id: true, versionNumber: true, formulation: { select: { name: true } } },
      })
    ).map((r) => ({ id: r.id, label: `${r.formulation.name} v${r.versionNumber}` })),
  RawMaterial: async (ids) =>
    (await prisma.rawMaterial.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      label: r.name,
    })),
  Supplier: async (ids) =>
    (await prisma.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => ({
      id: r.id,
      label: r.name,
    })),
  CostSheet: async (ids) =>
    (await prisma.costSheet.findMany({ where: { id: { in: ids } }, select: { id: true, project: { select: { name: true } } } })).map(
      (r) => ({ id: r.id, label: `For ${r.project.name}` }),
    ),
  ProjectExpense: async (ids) =>
    (await prisma.projectExpense.findMany({ where: { id: { in: ids } }, select: { id: true, description: true } })).map((r) => ({
      id: r.id,
      label: r.description.slice(0, 80),
    })),
  Invoice: async (ids) =>
    (await prisma.invoice.findMany({ where: { id: { in: ids } }, select: { id: true, invoiceNumber: true } })).map((r) => ({
      id: r.id,
      label: r.invoiceNumber,
    })),
  Payment: async (ids) =>
    (await prisma.payment.findMany({ where: { id: { in: ids } }, select: { id: true, invoice: { select: { invoiceNumber: true } } } })).map(
      (r) => ({ id: r.id, label: `On invoice ${r.invoice.invoiceNumber}` }),
    ),
  // Only the invoice number: a claim also holds a bank account number,
  // which never appears here.
  PaymentClaim: async (ids) =>
    (
      await prisma.paymentClaim.findMany({ where: { id: { in: ids } }, select: { id: true, invoice: { select: { invoiceNumber: true } } } })
    ).map((r) => ({ id: r.id, label: `On invoice ${r.invoice.invoiceNumber}` })),
  CreditNote: async (ids) =>
    (
      await prisma.creditNote.findMany({ where: { id: { in: ids } }, select: { id: true, invoice: { select: { invoiceNumber: true } } } })
    ).map((r) => ({ id: r.id, label: `On invoice ${r.invoice.invoiceNumber}` })),
  Document: async (ids) =>
    (
      await prisma.document.findMany({ where: { id: { in: ids } }, select: { id: true, type: true, project: { select: { name: true } } } })
    ).map((r) => ({ id: r.id, label: `${humanEnum(r.type)} (${r.project.name})` })),
  DocumentVersion: async (ids) =>
    (await prisma.documentVersion.findMany({ where: { id: { in: ids } }, select: { id: true, fileName: true, versionNumber: true } })).map(
      (r) => ({ id: r.id, label: `${r.fileName} (v${r.versionNumber})` }),
    ),
  RawMaterialAttachment: async (ids) =>
    (
      await prisma.rawMaterialAttachment.findMany({
        where: { id: { in: ids } },
        select: { id: true, fileName: true, rawMaterial: { select: { name: true } } },
      })
    ).map((r) => ({ id: r.id, label: `${r.fileName} (${r.rawMaterial.name})` })),
  DataSubjectRequest: async (ids) =>
    (
      await prisma.dataSubjectRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, type: true, user: { select: { name: true } } },
      })
    ).map((r) => ({ id: r.id, label: `${humanEnum(r.type)} from ${r.user.name}` })),
};

/**
 * Readable names for the records the given log rows point at, keyed by
 * targetKey(type, id). Rows whose record can't be found (deleted, or a type
 * with no lookup) use the name saved in the row, then a short id.
 */
export async function resolveAuditTargets(rows: Row[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byType = new Map<string, Set<string>>();
  const failed = new Set<string>();
  for (const r of rows) {
    if (!r.targetId || r.targetId === "unknown" || r.targetType === "Auth") continue;
    if (!byType.has(r.targetType)) byType.set(r.targetType, new Set());
    byType.get(r.targetType)!.add(r.targetId);
  }

  await Promise.all(
    [...byType.entries()].map(async ([type, ids]) => {
      const lookup = LOOKUPS[type];
      if (!lookup) return;
      try {
        for (const { id, label } of await lookup([...ids])) out.set(targetKey(type, id), label);
      } catch {
        // A lookup failing only costs the friendly name; the row still shows.
        failed.add(type);
      }
    }),
  );

  for (const r of rows) {
    const key = targetKey(r.targetType, r.targetId);
    if (out.has(key) || !r.targetId || r.targetId === "unknown") continue;
    const saved = nameFromSnapshot(r.before, r.after);
    // Only say "deleted" when we looked the record up and it was gone.
    const gone = Boolean(LOOKUPS[r.targetType]) && byType.has(r.targetType) && !failed.has(r.targetType);
    out.set(key, saved ? (gone ? `${saved} (deleted)` : saved) : shortId(r.targetId));
  }
  return out;
}
