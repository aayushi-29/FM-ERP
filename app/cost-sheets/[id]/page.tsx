import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { canReadCosting, canManageCosting } from "@/lib/costing/scope";
import { MrpForm } from "./mrp-form";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDate, formatMoney, formatNumber, statusLabel } from "@/lib/ui/format";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const costSheet = await prisma.costSheet.findUnique({
    where: { id: params.id },
    select: { formulationVersion: { select: { versionNumber: true, formulation: { select: { name: true } } } } },
  });
  return {
    title: costSheet
      ? `${costSheet.formulationVersion.formulation.name} v${costSheet.formulationVersion.versionNumber}`
      : "Cost Sheet",
  };
}

export default async function CostSheetDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (!canReadCosting(user.role)) redirect("/forbidden");

  const costSheet = await prisma.costSheet.findUnique({
    where: { id: params.id },
    include: {
      formulationVersion: { select: { versionNumber: true, formulation: { select: { name: true } } } },
      createdBy: { select: { name: true } },
      supersedes: { select: { id: true, createdAt: true, costPerUnit: true } },
      supersededBy: { select: { id: true, createdAt: true, costPerUnit: true } },
    },
  });
  if (!costSheet) notFound();

  await assertProjectAccessOrRedirect(user, costSheet.projectId);

  const project = await prisma.project.findUnique({ where: { id: costSheet.projectId }, select: { name: true } });
  const cur = costSheet.currency;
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
  const title = `${costSheet.formulationVersion.formulation.name} v${costSheet.formulationVersion.versionNumber}`;

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: "Projects", href: "/projects" },
          { label: project?.name ?? "Project", href: `/projects/${costSheet.projectId}` },
          { label: "Costing & Invoicing", href: `/projects/${costSheet.projectId}/costing` },
          { label: title },
        ]}
      />
      <div className="fm-page-head fm-page-head-row">
        <div>
          <h1>{title}</h1>
          <p>
            Cost sheet prepared by {costSheet.createdBy.name} on {formatDate(costSheet.createdAt)}
          </p>
        </div>
        <Link href={`/cost-sheets/${costSheet.id}/print`} className="fm-btn fm-btn-ghost">
          Download PDF
        </Link>
      </div>

      <div className="fm-stat-row">
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(costSheet.costPerUnit, cur)}</div>
          <div className="fm-stat-label">Cost per unit</div>
        </div>
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(costSheet.costPerBatch, cur)}</div>
          <div className="fm-stat-label">Cost per batch</div>
        </div>
        {costSheet.recommendedSellingPrice ? (
          <div className="glass glass-sm fm-stat">
            <div className="fm-stat-value">{formatMoney(costSheet.recommendedSellingPrice, cur)}</div>
            <div className="fm-stat-label">
              Suggested selling price
              {costSheet.markupPercent ? ` (${formatNumber(costSheet.markupPercent)}% markup)` : ""}
            </div>
          </div>
        ) : null}
      </div>
      {costSheet.recommendedSellingPrice ? (
        <p className="fm-muted fm-small fm-note">
          The selling price is a suggestion only, not an approved price. Decision #4&apos;s costing formula still
          needs accountant sign-off.
        </p>
      ) : null}

      <div className="fm-detail-grid">
        <section className="fm-table-card">
          <h3>Cost breakdown</h3>
          <table>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <td className="fm-muted">{label}</td>
                  <td className="fm-num">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div className="fm-stack">
          {costSheet.notes ? (
            <section className="glass glass-sm fm-section">
              <h3>Notes</h3>
              <p className="fm-prewrap">{costSheet.notes}</p>
            </section>
          ) : null}

          {costSheet.supersedes || costSheet.supersededBy.length > 0 ? (
            <section className="glass glass-sm fm-section">
              <h3>History</h3>
              <ul>
                {costSheet.supersedes ? (
                  <li>
                    Recalculated from{" "}
                    <Link href={`/cost-sheets/${costSheet.supersedes.id}`}>
                      {formatMoney(costSheet.supersedes.costPerUnit, cur)}/unit ({formatDate(costSheet.supersedes.createdAt)})
                    </Link>
                  </li>
                ) : null}
                {costSheet.supersededBy.length > 0 ? (
                  <li>
                    Replaced by{" "}
                    <Link href={`/cost-sheets/${costSheet.supersededBy[0]!.id}`}>
                      {formatMoney(costSheet.supersededBy[0]!.costPerUnit, cur)}/unit
                    </Link>
                  </li>
                ) : null}
              </ul>
            </section>
          ) : null}
        </div>
      </div>

      {/* 29 Oct 2026 (second pass): MRP visibility — recommendedMrp is a
          separate, Admin-entered final price, never derived from the cost
          breakdown above. Publishing it surfaces ONLY this one number on
          the client's project view; nothing else here ever reaches the
          client (canReadCosting still denies Client any access to this
          page/record at all). */}
      {canManageCosting(user.role) ? (
        <section className="glass glass-sm fm-section fm-section-spaced">
          <h3>MRP for the client</h3>
          <p className="fm-muted fm-small">
            Set the final price to charge, separate from the cost figures above. Publishing shows
            only this number — nothing else on this page — to the client.
          </p>
          <MrpForm
            costSheetId={costSheet.id}
            currency={costSheet.currency}
            recommendedMrp={costSheet.recommendedMrp ? costSheet.recommendedMrp.toString() : ""}
            published={!!costSheet.mrpPublishedAt}
          />
        </section>
      ) : null}
    </Shell>
  );
}
