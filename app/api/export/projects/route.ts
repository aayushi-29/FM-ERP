import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { getVisibleProjectIds } from "@/lib/projects/scope";
import { errorResponse } from "@/lib/api/respond";
import { CSV_ROW_LIMIT, csvDate, csvResponse, toCsv } from "@/lib/csv";
import { fromUrl, projectFilters, projectListWhere } from "@/lib/lists/filters";
import { logExport } from "@/lib/lists/export-audit";
import { statusLabel } from "@/lib/ui/format";

// CSV of the Projects list, with the same visibility and filters as the page.
// Clients get the same reduced fields their project list shows.
export async function GET(request: Request) {
  try {
    const user = await requireRole(["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"]);
    const filters = projectFilters(fromUrl(new URL(request.url)));
    const where = projectListWhere(await getVisibleProjectIds(user), filters);

    const projects = await prisma.project.findMany({
      where,
      select: {
        name: true,
        status: true,
        targetDate: true,
        createdAt: true,
        lead: { select: { name: true } },
        clientOrg: { select: { name: true } },
        _count: { select: { tasks: true, milestones: true } },
      },
      orderBy: { createdAt: "desc" },
      take: CSV_ROW_LIMIT,
    });

    const isClient = user.role === "CLIENT";
    const headers = isClient
      ? ["Project", "Status", "Led by", "Target date", "Tasks", "Milestones"]
      : ["Project", "Client", "Status", "Led by", "Target date", "Tasks", "Milestones", "Created"];
    const rows = projects.map((p) =>
      isClient
        ? [p.name, statusLabel(p.status), p.lead.name, csvDate(p.targetDate), p._count.tasks, p._count.milestones]
        : [
            p.name,
            p.clientOrg.name,
            statusLabel(p.status),
            p.lead.name,
            csvDate(p.targetDate),
            p._count.tasks,
            p._count.milestones,
            csvDate(p.createdAt),
          ],
    );

    await logExport(user.id, "projects", rows.length, filters);
    return csvResponse("projects", toCsv(headers, rows));
  } catch (err) {
    return errorResponse(err);
  }
}
