import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/api/respond";
import { CSV_ROW_LIMIT, csvResponse, toCsv } from "@/lib/csv";
import { logExport } from "@/lib/lists/export-audit";
import { buildAuditWhere, parseAuditFilters } from "@/lib/audit-query";
import { auditCategoryLabel, describeAuditAction } from "@/lib/audit-categories";
import { summarizeAuditDetails } from "@/lib/audit-details";
import { recordTypeLabel, resolveAuditTargets, shortId, targetKey } from "@/lib/audit-targets";

const WHEN = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// CSV of the audit log (Admin only), with the same filters as the page.
export async function GET(request: Request) {
  try {
    const user = await requireRole(["ADMIN"]);
    const url = new URL(request.url);
    const filters = parseAuditFilters({ get: (k: string) => url.searchParams.get(k) });

    const entries = await prisma.auditLog.findMany({
      where: buildAuditWhere(filters),
      include: { actor: { select: { name: true, email: true, deletedAt: true } } },
      orderBy: { createdAt: "desc" },
      take: CSV_ROW_LIMIT,
    });
    const targets = await resolveAuditTargets(entries);

    const headers = ["When (IST)", "Who", "Email", "Area", "Action", "Record type", "Record", "Details"];
    const rows = entries.map((e) => [
      WHEN.format(e.createdAt).replace(",", ""),
      e.actor?.name ?? "No account",
      e.actor ? (e.actor.deletedAt ? "Deleted account" : e.actor.email) : "",
      auditCategoryLabel(e.category),
      describeAuditAction(e.action),
      recordTypeLabel(e.targetType),
      e.targetId ? (targets.get(targetKey(e.targetType, e.targetId)) ?? shortId(e.targetId)) : "",
      summarizeAuditDetails(e.action, e.before, e.after),
    ]);

    await logExport(user.id, "audit-log", rows.length, { ...filters });
    return csvResponse("audit-log", toCsv(headers, rows));
  } catch (err) {
    return errorResponse(err);
  }
}
