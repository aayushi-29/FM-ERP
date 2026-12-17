import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/api/respond";
import { CSV_ROW_LIMIT, csvDate, csvResponse, toCsv } from "@/lib/csv";
import { fromUrl, invoiceFilters, invoiceListWhere, UNPAID_INVOICE } from "@/lib/lists/filters";
import { logExport } from "@/lib/lists/export-audit";
import { statusLabel } from "@/lib/ui/format";
import { PAYMENT_STAGE_LABEL } from "@/lib/payments/stage";

// CSV of the Invoices list (Admin only, same as the page), with the same
// search and status filter.
export async function GET(request: Request) {
  try {
    const user = await requireRole(["ADMIN"]);
    const now = new Date();
    const filters = invoiceFilters(fromUrl(new URL(request.url)));

    const invoices = await prisma.invoice.findMany({
      where: invoiceListWhere(filters, now),
      select: {
        invoiceNumber: true,
        status: true,
        subtotal: true,
        taxAmount: true,
        amount: true,
        currency: true,
        dueDate: true,
        createdAt: true,
        paymentStage: true,
        milestoneLabel: true,
        project: { select: { name: true, clientOrg: { select: { name: true } } } },
        payments: { select: { amount: true } },
        creditNotes: { select: { amount: true } },
      },
      orderBy: { createdAt: "desc" },
      take: CSV_ROW_LIMIT,
    });

    const sum = (rows: { amount: unknown }[]) => rows.reduce((s, r) => s + Number(r.amount), 0);
    const round = (n: number) => Math.round(n * 100) / 100;
    const headers = [
      "Invoice",
      "Project",
      "Client",
      "Stage",
      "Status",
      "Currency",
      "Subtotal",
      "Tax",
      "Total",
      "Paid",
      "Credited",
      "Balance",
      "Invoice date",
      "Due date",
      "Overdue",
    ];
    const rows = invoices.map((inv) => {
      const paid = sum(inv.payments);
      const credited = sum(inv.creditNotes);
      const overdue = UNPAID_INVOICE.includes(inv.status) && !!inv.dueDate && inv.dueDate < now;
      return [
        inv.invoiceNumber,
        inv.project.name,
        inv.project.clientOrg.name,
        inv.paymentStage ? PAYMENT_STAGE_LABEL[inv.paymentStage] : (inv.milestoneLabel ?? ""),
        statusLabel(inv.status),
        inv.currency,
        inv.subtotal.toString(),
        inv.taxAmount.toString(),
        inv.amount.toString(),
        round(paid),
        round(credited),
        round(Math.max(0, Number(inv.amount) - paid - credited)),
        csvDate(inv.createdAt),
        csvDate(inv.dueDate),
        overdue,
      ];
    });

    await logExport(user.id, "invoices", rows.length, filters);
    return csvResponse("invoices", toCsv(headers, rows));
  } catch (err) {
    return errorResponse(err);
  }
}
