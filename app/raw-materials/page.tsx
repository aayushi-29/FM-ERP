import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { canManageInventory, canApproveMaterials } from "@/lib/inventory/scope";
import { NewSupplierForm } from "./new-supplier-form";
import { NewRawMaterialForm } from "./new-raw-material-form";
import { CoaUploadForm } from "./coa-upload-form";
import { StockMovementForm } from "./stock-movement-form";
import { SetStockForm } from "./set-stock-form";
import { MaterialApprovalActions } from "./material-approval-actions";
import { BatchPanel, type BatchRow } from "./batch-panel";
import { Shell } from "@/app/components/shell";
import { formatDate, formatMoney, formatNumber } from "@/lib/ui/format";
import { StatusBadge } from "@/app/components/status-badge";
import { Pager } from "@/app/components/pager";
import { DownloadCsv } from "@/app/components/download-csv";
import { materialListWhere } from "@/lib/lists/filters";
import { hrefWith, pageSlice, readPage } from "@/lib/ui/paging";

export const metadata: Metadata = { title: "Raw Materials" };

// "Add inventory management/supplier details of the raw materials used" —
// the catalog view of Supplier/RawMaterial. 29 Oct 2026: now also shows
// stock-on-hand and a low-stock flag — confirmed with the user to
// explicitly supersede Decision #7's "no stock ledger" (docs/decisions.md).
//
// 29 Oct 2026 (third pass): renamed to "Raw Materials". The earlier pass
// added a separate "Quantity" column, but it read the exact same
// RawMaterial.stockOnHand value as "Stock on hand" — there's no distinct
// quantity field in the schema (prisma/schema.prisma) — so that duplicate
// column was removed. "Stock on hand" (with its low-stock badge and
// "warns below N" threshold note) is now the single number, same as before.
// 11 Nov 2026: category-aware stock batches — confirmed with the user. A
// query-param filter (?category=) rather than client-side state, same
// idiom as this app's other Link-based navigation (breadcrumbs, nav tabs) —
// no extra client component needed just to filter a table.
const CATEGORY_TABS = [
  { value: "ALL", label: "All" },
  { value: "STANDARD", label: "Standard" },
  { value: "PERISHABLE", label: "Perishable" },
  { value: "PACKAGING", label: "Packaging" },
] as const;

export default async function RawMaterialsPage(
  props: {
    searchParams?: Promise<{ category?: string; page?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireRoleOrRedirect(["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE"]);
  const canManage = canManageInventory(user.role);
  // 29 Oct 2026 (fourth pass): materials-approval workflow.
  const canApprove = canApproveMaterials(user.role);
  const activeCategory = CATEGORY_TABS.some((c) => c.value === searchParams?.category)
    ? (searchParams!.category as (typeof CATEGORY_TABS)[number]["value"])
    : "ALL";
  const category = activeCategory === "ALL" ? undefined : activeCategory;
  const page = readPage(searchParams?.page);
  const materialWhere = materialListWhere({ q: undefined, category });

  const [suppliers, rawMaterials, total, lowStockCount, pendingCount] = await Promise.all([
    prisma.supplier.findMany({
      select: {
        id: true,
        name: true,
        contactPersonName: true,
        contactPhone: true,
        _count: { select: { materials: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.rawMaterial.findMany({
      select: {
        id: true,
        name: true,
        defaultUnit: true,
        defaultCostPerUnit: true,
        stockOnHand: true,
        reorderThreshold: true,
        supplier: { select: { id: true, name: true } },
        attachments: {
          select: { id: true, fileName: true, uploadedAt: true, uploadedBy: { select: { name: true } } },
          orderBy: { uploadedAt: "desc" },
        },
        // 29 Oct 2026 (fourth pass): materials-approval workflow.
        approvalStatus: true,
        rejectionReason: true,
        createdBy: { select: { id: true, name: true } },
        // 11 Nov 2026: category-aware stock batches.
        category: true,
        shelfLifeDays: true,
        batches: {
          select: {
            id: true,
            receivedQty: true,
            remainingQty: true,
            receivedAt: true,
            expiresAt: true,
            movements: { select: { type: true, quantity: true } },
          },
          orderBy: { receivedAt: "desc" },
          take: 10,
        },
      },
      where: materialWhere,
      orderBy: { name: "asc" },
      ...pageSlice(page),
    }),
    prisma.rawMaterial.count({ where: materialWhere }),
    // Across every material, not just this page.
    prisma.rawMaterial.count({
      where: { reorderThreshold: { not: null }, stockOnHand: { lte: prisma.rawMaterial.fields.reorderThreshold } },
    }),
    // 29 Oct 2026 (fourth pass): materials-approval workflow.
    prisma.rawMaterial.count({ where: { approvalStatus: "PENDING" } }),
  ]);

  // 11 Nov 2026: fold each batch's movements into used/wasted totals here
  // (same "compute in JS, not a DB aggregate" style already used for
  // lowStockCount below) so BatchPanel just renders flat rows.
  const materialsWithBatchRows = rawMaterials.map((m) => ({
    ...m,
    batchRows: m.batches.map((b): BatchRow => {
      const usedQty = b.movements.filter((mv) => mv.type === "USED").reduce((sum, mv) => sum + Number(mv.quantity), 0);
      const wastedQty = b.movements.filter((mv) => mv.type === "WASTED").reduce((sum, mv) => sum + Number(mv.quantity), 0);
      return {
        id: b.id,
        receivedQty: b.receivedQty.toString(),
        remainingQty: b.remainingQty.toString(),
        receivedAt: b.receivedAt.toISOString(),
        expiresAt: b.expiresAt ? b.expiresAt.toISOString() : null,
        usedQty: usedQty.toString(),
        wastedQty: wastedQty.toString(),
      };
    }),
  }));

  const visibleMaterials = materialsWithBatchRows;

  return (
    <Shell user={user}>
      <nav className="fm-breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard">Dashboard</Link>
        <span>/</span>
        <span>Materials</span>
      </nav>
      <div className="fm-page-head fm-page-head-row">
        <div>
          <h1>Raw Materials</h1>
          <p>
            See every supplier and the raw materials bought from them, keep stock counts up to
            date, and get a warning here as soon as something runs low.
          </p>
        </div>
        <DownloadCsv href="/api/export/materials" params={{ category }} />
      </div>
      {lowStockCount > 0 ? (
        <p className="fm-badge fm-badge-warn" style={{ marginBottom: 12 }} role="status">
          ⚠ {lowStockCount} material{lowStockCount === 1 ? "" : "s"} running low — check the Low stock badges below.
        </p>
      ) : null}
      {canApprove && pendingCount > 0 ? (
        <p className="fm-badge fm-badge-gold" style={{ marginBottom: 16 }} role="status">
          {pendingCount} material{pendingCount === 1 ? "" : "s"} awaiting your approval — see the Status column below.
        </p>
      ) : null}

      <div className="glass glass-sm glass-card fm-section" style={{ marginBottom: 18 }}>
        <h3>Suppliers</h3>
        {suppliers.length === 0 ? (
          <p className="fm-empty">No suppliers yet.</p>
        ) : (
          <ul>
            {suppliers.map((s) => (
              <li key={s.id} style={{ padding: "6px 0", borderBottom: "1px solid rgba(90,70,40,0.14)", fontSize: ".9rem" }}>
                <strong>{s.name}</strong>
                <span className="fm-li-meta" style={{ display: "inline" }}>
                  {s.contactPersonName ? ` · ${s.contactPersonName}` : ""}
                  {s.contactPhone ? ` · ${s.contactPhone}` : ""}
                  {` · ${s._count.materials} material${s._count.materials === 1 ? "" : "s"}`}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canManage ? (
          <div style={{ marginTop: 10 }}>
            <NewSupplierForm />
          </div>
        ) : null}
      </div>

      <div className="fm-table-card">
        <h3>Raw materials</h3>
        <nav style={{ display: "flex", gap: 6, marginBottom: 10 }} aria-label="Filter by category">
          {CATEGORY_TABS.map((tab) => (
            <Link
              key={tab.value}
              href={hrefWith("/raw-materials", { category: tab.value === "ALL" ? undefined : tab.value })}
              className={activeCategory === tab.value ? "fm-badge fm-badge-good" : "fm-badge"}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
        {visibleMaterials.length === 0 ? (
          <p className="fm-empty">No raw materials in this category yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Category</th>
                  <th>Supplier</th>
                  <th>Unit</th>
                  <th>Price per unit</th>
                  <th>Status</th>
                  <th>Stock on hand</th>
                  <th>COA images</th>
                </tr>
              </thead>
              <tbody>
                {visibleMaterials.map((m) => {
                  const isLow = m.reorderThreshold != null && Number(m.stockOnHand) <= Number(m.reorderThreshold);
                  return (
                    <tr key={m.id} id={`material-${m.id}`}>
                      <td>{m.name}</td>
                      <td>{m.category.charAt(0) + m.category.slice(1).toLowerCase()}</td>
                      <td>{m.supplier?.name ?? "—"}</td>
                      <td>{m.defaultUnit}</td>
                      <td>{m.defaultCostPerUnit ? formatMoney(m.defaultCostPerUnit) : "—"}</td>
                      <td>
                        <StatusBadge status={m.approvalStatus} />
                        {m.createdBy ? <div className="fm-li-meta">added by {m.createdBy.name}</div> : null}
                        {m.approvalStatus === "REJECTED" && m.rejectionReason ? (
                          <div className="fm-li-meta">{m.rejectionReason}</div>
                        ) : null}
                        {canApprove && m.approvalStatus !== "APPROVED" ? (
                          <MaterialApprovalActions materialId={m.id} status={m.approvalStatus} />
                        ) : null}
                      </td>
                      <td>
                        <div>
                          <strong style={{ fontSize: "1.05rem" }}>{formatNumber(m.stockOnHand)}</strong>
                          {isLow ? (
                            <span className="fm-badge fm-badge-warn" style={{ marginLeft: 8 }}>
                              Low stock
                            </span>
                          ) : null}
                        </div>
                        <div className="fm-li-meta">{m.defaultUnit}</div>
                        {m.reorderThreshold != null ? (
                          <div className="fm-li-meta">warns below {m.reorderThreshold.toString()} {m.defaultUnit}</div>
                        ) : null}
                        {canManage ? (
                          <div style={{ marginTop: 6 }}>
                            <StockMovementForm rawMaterialId={m.id} />
                            <SetStockForm rawMaterialId={m.id} currentStock={m.stockOnHand.toString()} />
                            <BatchPanel
                              rawMaterialId={m.id}
                              defaultUnit={m.defaultUnit}
                              category={m.category}
                              batches={m.batchRows}
                            />
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {m.attachments.length === 0 ? (
                          <span className="fm-li-meta">None yet</span>
                        ) : (
                          <ul style={{ margin: 0, paddingLeft: 16 }}>
                            {m.attachments.map((a) => (
                              <li key={a.id}>
                                <a href={`/api/raw-material-attachments/${a.id}/download`}>{a.fileName}</a>
                                <span className="fm-li-meta" style={{ display: "inline" }}>
                                  {" · "}{a.uploadedBy.name} · {formatDate(a.uploadedAt)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {canManage ? <CoaUploadForm rawMaterialId={m.id} /> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager basePath="/raw-materials" params={{ category }} total={total} page={page} noun="materials" />
        {canManage ? (
          <div style={{ marginTop: 14 }}>
            {user.role === "NPD_EXECUTIVE" ? (
              <p className="fm-li-meta" style={{ marginBottom: 8 }}>
                A material you add here starts as Pending — a Project Lead or Admin needs to approve it before it can
                be used in a formulation.
              </p>
            ) : null}
            <NewRawMaterialForm suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} />
          </div>
        ) : null}
      </div>
    </Shell>
  );
}
