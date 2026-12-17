import { logAudit } from "@/lib/audit";

// Every CSV download is recorded in the audit log: a spreadsheet of client
// names and money leaves the app, so who took it and when should be on file.
const LIST_NAMES: Record<string, string> = {
  projects: "Projects list",
  invoices: "Invoices list",
  materials: "Raw materials list",
  "audit-log": "Audit log",
};

export async function logExport(actorId: string, list: string, rows: number, filters: Record<string, unknown>) {
  await logAudit({
    actorId,
    action: "data.exported",
    targetType: "Export",
    targetId: list,
    after: { name: LIST_NAMES[list] ?? list, rows, filters },
  });
}
