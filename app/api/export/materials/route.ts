import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/api/respond";
import { CSV_ROW_LIMIT, csvResponse, toCsv } from "@/lib/csv";
import { fromUrl, materialFilters, materialListWhere } from "@/lib/lists/filters";
import { logExport } from "@/lib/lists/export-audit";
import { statusLabel } from "@/lib/ui/format";

// CSV of the Raw Materials list, for the same roles that can open the page.
export async function GET(request: Request) {
  try {
    const user = await requireRole(["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE"]);
    const filters = materialFilters(fromUrl(new URL(request.url)));

    const materials = await prisma.rawMaterial.findMany({
      where: materialListWhere(filters),
      select: {
        name: true,
        category: true,
        defaultUnit: true,
        defaultCostPerUnit: true,
        stockOnHand: true,
        reorderThreshold: true,
        shelfLifeDays: true,
        approvalStatus: true,
        supplier: { select: { name: true } },
      },
      orderBy: { name: "asc" },
      take: CSV_ROW_LIMIT,
    });

    const headers = [
      "Material",
      "Category",
      "Supplier",
      "Unit",
      "Price per unit",
      "Status",
      "Stock on hand",
      "Warn below",
      "Low stock",
      "Shelf life (days)",
    ];
    const rows = materials.map((m) => [
      m.name,
      statusLabel(m.category),
      m.supplier?.name ?? "",
      m.defaultUnit,
      m.defaultCostPerUnit?.toString() ?? "",
      statusLabel(m.approvalStatus),
      m.stockOnHand.toString(),
      m.reorderThreshold?.toString() ?? "",
      m.reorderThreshold != null && Number(m.stockOnHand) <= Number(m.reorderThreshold),
      m.shelfLifeDays ?? "",
    ]);

    await logExport(user.id, "materials", rows.length, filters);
    return csvResponse("raw-materials", toCsv(headers, rows));
  } catch (err) {
    return errorResponse(err);
  }
}
