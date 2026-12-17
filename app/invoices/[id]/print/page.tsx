import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { canReadInvoices, isInvoiceVisibleToClient } from "@/lib/costing/scope";
import { PrintSheet } from "@/app/components/print-sheet";
import { formatDate, formatMoney, statusLabel } from "@/lib/ui/format";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const invoice = await prisma.invoice.findUnique({ where: { id: params.id }, select: { invoiceNumber: true } });
  return { title: invoice ? `Invoice ${invoice.invoiceNumber}` : "Invoice" };
}

// Printable invoice. Same access rules as the invoice detail page.
export default async function InvoicePrintPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (!canReadInvoices(user.role)) redirect("/forbidden");

  const invoice = await prisma.invoice.findUnique({
    where: { id: params.id },
    include: {
      lines: true,
      payments: { orderBy: { receivedAt: "asc" } },
      creditNotes: { orderBy: { issuedAt: "asc" } },
      project: { select: { name: true, clientOrg: { select: { name: true } } } },
    },
  });
  if (!invoice) notFound();

  await assertProjectAccessOrRedirect(user, invoice.projectId);
  if (user.role === "CLIENT" && !isInvoiceVisibleToClient(invoice.status)) notFound();

  const cur = invoice.currency;
  const totalPaid = invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const totalCredited = invoice.creditNotes.reduce((sum, c) => sum + Number(c.amount), 0);
  const balance = Number(invoice.amount) - totalCredited - totalPaid;

  return (
    <PrintSheet
      title="Invoice"
      subtitle={
        <>
          <strong>{invoice.invoiceNumber}</strong> · {statusLabel(invoice.status)}
        </>
      }
      backHref={`/invoices/${invoice.id}`}
      backLabel="Back to invoice"
    >
      <dl className="fm-print-meta">
        <div>
          <dt>Billed to</dt>
          <dd>{invoice.project.clientOrg.name}</dd>
        </div>
        <div>
          <dt>Project</dt>
          <dd>{invoice.project.name}</dd>
        </div>
        <div>
          <dt>Invoice date</dt>
          <dd>{formatDate(invoice.createdAt)}</dd>
        </div>
        <div>
          <dt>Due date</dt>
          <dd>{invoice.dueDate ? formatDate(invoice.dueDate) : "On receipt"}</dd>
        </div>
        {invoice.milestoneLabel ? (
          <div>
            <dt>Milestone</dt>
            <dd>{invoice.milestoneLabel}</dd>
          </div>
        ) : null}
      </dl>

      <table className="fm-print-table">
        <thead>
          <tr>
            <th scope="col">Description</th>
            <th scope="col" className="fm-num">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((l) => (
            <tr key={l.id}>
              <td>{l.description}</td>
              <td className="fm-num">{formatMoney(l.amount, cur)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Subtotal</td>
            <td className="fm-num">{formatMoney(invoice.subtotal, cur)}</td>
          </tr>
          <tr>
            <td>Tax</td>
            <td className="fm-num">{formatMoney(invoice.taxAmount, cur)}</td>
          </tr>
          <tr className="fm-print-total">
            <td>Total</td>
            <td className="fm-num">{formatMoney(invoice.amount, cur)}</td>
          </tr>
          {totalCredited > 0 ? (
            <tr>
              <td>Credited</td>
              <td className="fm-num">− {formatMoney(totalCredited, cur)}</td>
            </tr>
          ) : null}
          {totalPaid > 0 ? (
            <tr>
              <td>Paid</td>
              <td className="fm-num">− {formatMoney(totalPaid, cur)}</td>
            </tr>
          ) : null}
          <tr className="fm-print-total">
            <td>Balance due</td>
            <td className="fm-num">{formatMoney(balance, cur)}</td>
          </tr>
        </tfoot>
      </table>

      {invoice.payments.length > 0 ? (
        <section className="fm-print-section">
          <h2>Payments received</h2>
          <table className="fm-print-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Method</th>
                <th scope="col">Reference</th>
                <th scope="col" className="fm-num">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.payments.map((p) => (
                <tr key={p.id}>
                  <td>{formatDate(p.receivedAt)}</td>
                  <td>{p.method ?? "—"}</td>
                  <td>{p.reference ?? "—"}</td>
                  <td className="fm-num">{formatMoney(p.amount, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </PrintSheet>
  );
}
