import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { canReadCosting } from "@/lib/costing/scope";
import { PrintSheet } from "@/app/components/print-sheet";
import { formatDate, formatMoney, formatNumber, statusLabel } from "@/lib/ui/format";

export const metadata: Metadata = { title: "Cost sheet" };

// Printable cost sheet. Internal document: same access rules as the cost
// sheet detail page (Admin and the project's lead only; never clients).
export default async function CostSheetPrintPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (!canReadCosting(user.role)) redirect("/forbidden");

  const costSheet = await prisma.costSheet.findUnique({
    where: { id: params.id },
    include: {
      formulationVersion: { select: { versionNumber: true, formulation: { select: { name: true } } } },
      createdBy: { select: { name: true } },
      project: { select: { name: true, clientOrg: { select: { name: true } } } },
    },
  });
  if (!costSheet) notFound();

  await assertProjectAccessOrRedirect(user, costSheet.projectId);

  const cur = costSheet.currency;
  const title = `${costSheet.formulationVersion.formulation.name} v${costSheet.formulationVersion.versionNumber}`;
  const rows: [string, string][] = [
    ["Price basis", statusLabel(costSheet.priceBasis)],
    ["Ingredient cost", formatMoney(costSheet.ingredientCost, cur)],
    ["Yield", `${formatNumber(costSheet.yieldPercent)}%`],
    ["Wastage", `${formatNumber(costSheet.wastagePercent)}%`],
    ["Packaging", formatMoney(costSheet.packagingCost, cur)],
    ["Processing", formatMoney(costSheet.processingCost, cur)],
    ["Labour", formatMoney(costSheet.labourCost, cur)],
    ["Testing", formatMoney(costSheet.testingCost, cur)],
    ["Overhead", formatMoney(costSheet.overheadCost, cur)],
    ["Units per batch", formatNumber(costSheet.batchSizeUnits)],
  ];

  return (
    <PrintSheet
      title="Cost sheet"
      subtitle={
        <>
          <strong>{title}</strong> · Internal, not for clients
        </>
      }
      backHref={`/cost-sheets/${costSheet.id}`}
      backLabel="Back to cost sheet"
    >
      <dl className="fm-print-meta">
        <div>
          <dt>Project</dt>
          <dd>{costSheet.project.name}</dd>
        </div>
        <div>
          <dt>Client</dt>
          <dd>{costSheet.project.clientOrg.name}</dd>
        </div>
        <div>
          <dt>Prepared by</dt>
          <dd>{costSheet.createdBy.name}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{formatDate(costSheet.createdAt)}</dd>
        </div>
      </dl>

      <table className="fm-print-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className="fm-num">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="fm-num">{value}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="fm-print-total">
            <td>Cost per unit</td>
            <td className="fm-num">{formatMoney(costSheet.costPerUnit, cur)}</td>
          </tr>
          <tr className="fm-print-total">
            <td>Cost per batch</td>
            <td className="fm-num">{formatMoney(costSheet.costPerBatch, cur)}</td>
          </tr>
          {costSheet.recommendedSellingPrice ? (
            <tr>
              <td>
                Suggested selling price
                {costSheet.markupPercent ? ` (${formatNumber(costSheet.markupPercent)}% markup)` : ""}
              </td>
              <td className="fm-num">{formatMoney(costSheet.recommendedSellingPrice, cur)}</td>
            </tr>
          ) : null}
          {costSheet.recommendedMrp ? (
            <tr>
              <td>MRP for the client{costSheet.mrpPublishedAt ? " (published)" : " (not published)"}</td>
              <td className="fm-num">{formatMoney(costSheet.recommendedMrp, cur)}</td>
            </tr>
          ) : null}
        </tfoot>
      </table>

      {costSheet.notes ? (
        <section className="fm-print-section">
          <h2>Notes</h2>
          <p className="fm-prewrap">{costSheet.notes}</p>
        </section>
      ) : null}
    </PrintSheet>
  );
}
