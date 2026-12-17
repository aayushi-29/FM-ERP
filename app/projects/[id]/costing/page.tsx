import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import {
  canReadCosting,
  canManageCosting,
  canReadInvoices,
  canManageInvoices,
  isInvoiceVisibleToClient,
} from "@/lib/costing/scope";
import { PAYMENT_STAGE_LABEL } from "@/lib/payments/stage";
import { NewCostSheetForm } from "./new-cost-sheet-form";
import { NewExpenseForm } from "./new-expense-form";
import { NewInvoiceForm } from "./new-invoice-form";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDate, formatMoney, statusLabel } from "@/lib/ui/format";
import type { Metadata } from "next";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const project = await prisma.project.findUnique({ where: { id: params.id }, select: { name: true } });
  return { title: project ? `Costing — ${project.name}` : "Costing & Invoicing" };
}

export default async function CostingPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  // NPD Executive has no row at all here (baseline §4: Costing "No access
  // by default", Invoices/payments "No access") — bounced before even
  // reaching project-access scoping, matching how Products excludes
  // Client entirely.
  if (user.role === "NPD_EXECUTIVE") redirect("/forbidden");
  await assertProjectAccessOrRedirect(user, params.id);

  const project = await prisma.project.findUnique({ where: { id: params.id }, select: { id: true, name: true } });
  if (!project) notFound();

  const canSeeCosting = canReadCosting(user.role);
  // 29 Oct 2026 (fourth pass): confirmed with the user — Project Lead can
  // see the production cost breakdown (materials, making charge, overhead
  // on the Cost sheets above) but not what the client is actually being
  // charged or has paid. This section previously queried and rendered
  // Invoices for ANY role that could reach this page at all, with no gate
  // of its own — that's what let the invoice amount through to a Project
  // Lead. Now scoped the same way canReadInvoices gates the dedicated
  // invoice routes/pages.
  const canSeeInvoices = canReadInvoices(user.role);

  const [costSheets, expenses, invoicesRaw, formulationVersions] = await Promise.all([
    canSeeCosting
      ? prisma.costSheet.findMany({
          where: { projectId: params.id },
          select: {
            id: true, priceBasis: true, costPerBatch: true, costPerUnit: true, currency: true, createdAt: true,
            createdBy: { select: { name: true } },
            formulationVersion: { select: { versionNumber: true, formulation: { select: { name: true } } } },
          },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    canSeeCosting
      ? prisma.projectExpense.findMany({
          where: { projectId: params.id },
          select: { id: true, description: true, amount: true, currency: true, incurredAt: true, createdBy: { select: { name: true } } },
          orderBy: { incurredAt: "desc" },
        })
      : Promise.resolve([]),
    canSeeInvoices
      ? prisma.invoice.findMany({
          where: { projectId: params.id },
          select: { id: true, invoiceNumber: true, milestoneLabel: true, paymentStage: true, amount: true, currency: true, status: true, dueDate: true },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    canSeeCosting
      ? prisma.formulationVersion.findMany({
          where: { formulation: { product: { projectId: params.id } } },
          select: { id: true, versionNumber: true, formulation: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);

  const invoices = user.role === "CLIENT" ? invoicesRaw.filter((i) => isInvoiceVisibleToClient(i.status)) : invoicesRaw;

  const expenseTotal = expenses.reduce((sum, e) => sum + Number(e.amount), 0);

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: user.role === "CLIENT" ? "Portal" : "Projects", href: user.role === "CLIENT" ? "/portal" : "/projects" },
          { label: project.name, href: `/projects/${project.id}` },
          { label: "Costing & Invoicing" },
        ]}
      />
      <div className="fm-page-head">
        <h1>Costing &amp; Invoicing</h1>
        <p>{project.name}</p>
      </div>

      {canSeeCosting ? (
        <>
          <section className="fm-table-card fm-section-spaced">
            <h3>Cost sheets</h3>
            {costSheets.length === 0 ? (
              <p className="fm-empty">No cost sheets yet.</p>
            ) : (
              <div className="fm-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Formulation</th>
                      <th scope="col">Price basis</th>
                      <th scope="col" className="fm-num">
                        Per unit
                      </th>
                      <th scope="col" className="fm-num">
                        Per batch
                      </th>
                      <th scope="col">Prepared</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costSheets.map((cs) => (
                      <tr key={cs.id}>
                        <td>
                          <Link href={`/cost-sheets/${cs.id}`} className="fm-strong-link">
                            {cs.formulationVersion.formulation.name} v{cs.formulationVersion.versionNumber}
                          </Link>
                        </td>
                        <td>{statusLabel(cs.priceBasis)}</td>
                        <td className="fm-num">{formatMoney(cs.costPerUnit, cs.currency)}</td>
                        <td className="fm-num">{formatMoney(cs.costPerBatch, cs.currency)}</td>
                        <td>
                          {formatDate(cs.createdAt)}
                          <span className="fm-li-meta">by {cs.createdBy.name}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canManageCosting(user.role) ? (
              <details className="fm-disclosure">
                <summary>+ New cost sheet</summary>
                <NewCostSheetForm
                  projectId={project.id}
                  formulationVersions={formulationVersions.map((v) => ({
                    id: v.id,
                    label: `${v.formulation.name} v${v.versionNumber}`,
                  }))}
                />
              </details>
            ) : null}
          </section>

          <section className="fm-table-card fm-section-spaced">
            <h3>
              Expenses
              {expenses.length > 0 ? <span className="fm-h-meta">Total {formatMoney(expenseTotal)}</span> : null}
            </h3>
            {expenses.length === 0 ? (
              <p className="fm-empty">No expenses logged yet.</p>
            ) : (
              <div className="fm-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Description</th>
                      <th scope="col" className="fm-num">
                        Amount
                      </th>
                      <th scope="col">Date</th>
                      <th scope="col">Logged by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.id}>
                        <td>{e.description}</td>
                        <td className="fm-num">{formatMoney(e.amount, e.currency)}</td>
                        <td>{formatDate(e.incurredAt)}</td>
                        <td>{e.createdBy.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canManageCosting(user.role) ? (
              <details className="fm-disclosure">
                <summary>+ Log an expense</summary>
                <NewExpenseForm projectId={project.id} />
              </details>
            ) : null}
          </section>
        </>
      ) : null}

      {canSeeInvoices ? (
        <section className="fm-table-card fm-section-spaced">
          <h3>Invoices</h3>
          {user.role === "CLIENT" ? <p className="fm-muted fm-small">Showing invoices sent to your organization.</p> : null}
          {invoices.length === 0 ? (
            <p className="fm-empty">No invoices yet.</p>
          ) : (
            <div className="fm-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Invoice</th>
                    <th scope="col">Stage</th>
                    <th scope="col" className="fm-num">
                      Amount
                    </th>
                    <th scope="col">Due</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <Link href={`/invoices/${inv.id}`} className="fm-strong-link">
                          {inv.invoiceNumber}
                        </Link>
                      </td>
                      <td>{inv.paymentStage ? PAYMENT_STAGE_LABEL[inv.paymentStage] : inv.milestoneLabel ?? "—"}</td>
                      <td className="fm-num">{formatMoney(inv.amount, inv.currency)}</td>
                      <td>{formatDate(inv.dueDate)}</td>
                      <td>
                        <StatusBadge status={inv.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canManageInvoices(user.role) ? (
            <details className="fm-disclosure">
              <summary>+ New invoice</summary>
              <NewInvoiceForm projectId={project.id} />
            </details>
          ) : null}
        </section>
      ) : null}
    </Shell>
  );
}
