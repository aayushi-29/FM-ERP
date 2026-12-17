import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { errorResponse } from "@/lib/api/respond";
import { buildAuditWhere, parseAuditFilters } from "@/lib/audit-query";

// Always per request: it reads the signed-in session.
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

// Admin-only, read-only (baseline §10: "Audit log: Read-only; cannot
// edit/delete") — there is deliberately no PATCH/DELETE/POST on this
// route, matching the append-only convention enforced in lib/audit.ts.
// Filters (17 Dec 2026): category, actorId ("none" = no account), from/to
// (YYYY-MM-DD, India time), q (free text), plus the older targetType,
// targetId and action. Newest first, 50 a page.
export async function GET(request: Request) {
  try {
    await requireRole(["ADMIN"]);

    const url = new URL(request.url);
    const filters = parseAuditFilters(url.searchParams);
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const where = buildAuditWhere(filters);

    const [entries, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return NextResponse.json({ entries, total, page, pageSize: PAGE_SIZE });
  } catch (err) {
    return errorResponse(err);
  }
}
