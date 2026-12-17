import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { canReadInvoices, canManageInvoices, isInvoiceVisibleToClient } from "@/lib/costing/scope";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const invoice = await prisma.invoice.findUnique({ where: { id: params.id }, select: { invoiceNumber: true } });
  return { title: invoice?.invoiceNumber ?? "Invoice" };
}
import { InvoiceActions } from "./invoice-actions";
import { ClaimPaymentForm } from "./claim-payment-form";
import { PendingClaimActions } from "./pending-claim-actions";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDate, formatMoney } from "@/lib/ui/format";

export default async function InvoiceDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (!canReadInvoices(user.role)) redirect("/forbidden");

  const invoice = await prisma.invoice.findUnique({
    where: { id: params.id },
    include: {
      lines: true,
      payments: { orderBy: { receivedAt: "desc" } },
      creditNotes: { orderBy: { issuedAt: "desc" } },
      createdBy: { select: { name: true } },
      paymentClaims: { orderBy: { submittedAt: "desc" } },
    },
  });
  if (!invoice) notFound();

  await assertProjectAccessOrRedirect(user, invoice.projectId);
  if (user.role === "CLIENT" && !isInvoiceVisibleToClient(invoice.status)) notFound();

  const totalPaid = invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const totalCredited = invoice.creditNotes.reduce((sum, c) => sum + Number(c.amount), 0);
  const balance = Number(invoice.amount) - totalCredited - totalPaid;

  const projectName = (
    await prisma.project.findUnique({ where: { id: invoice.projectId }, select: { name: true } })
  )?.name;
  const isClient = user.role === "CLIENT";

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={
          isClient
            ? [
                { label: "Portal", href: "/portal" },
                { label: invoice.invoiceNumber },
              ]
            : [
                { label: "Invoices", href: "/invoices" },
                { label: projectName ?? "Project", href: `/projects/${invoice.projectId}/costing` },
                { label: invoice.invoiceNumber },
              ]
        }
      />
      <div className="fm-page-head fm-page-head-row">
        <div>
          <h1>{invoice.invoiceNumber}</h1>
          <p>
            {invoice.milestoneLabel ? `${invoice.milestoneLabel} · ` : ""}
            {invoice.dueDate ? `Due ${formatDate(invoice.dueDate)} · ` : ""}
            Prepared by {invoice.createdBy.name}
          </p>
        </div>
        <div className="fm-head-actions">
          <StatusBadge status={invoice.status} />
          <Link href={`/invoices/${invoice.id}/print`} className="fm-btn fm-btn-ghost">
            Download PDF
          </Link>
        </div>
      </div>

      <div className="fm-stat-row">
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(invoice.amount, invoice.currency)}</div>
          <div className="fm-stat-label">Invoice total</div>
        </div>
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(totalPaid, invoice.currency)}</div>
          <div className="fm-stat-label">Paid so far</div>
        </div>
        {totalCredited > 0 ? (
          <div className="glass glass-sm fm-stat">
            <div className="fm-stat-value">{formatMoney(totalCredited, invoice.currency)}</div>
            <div className="fm-stat-label">Credited</div>
          </div>
        ) : null}
        <div className={`glass glass-sm fm-stat${balance > 0 ? " fm-stat-warn" : ""}`}>
          <div className="fm-stat-value">{formatMoney(balance, invoice.currency)}</div>
          <div className="fm-stat-label">Balance due</div>
        </div>
      </div>

      <div className="fm-detail-grid">
        <section className="fm-table-card">
          <h3>Invoice lines</h3>
          <table>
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
                  <td className="fm-num">{formatMoney(l.amount, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="fm-muted">Subtotal</td>
                <td className="fm-num">{formatMoney(invoice.subtotal, invoice.currency)}</td>
              </tr>
              <tr>
                <td className="fm-muted">Tax</td>
                <td className="fm-num">{formatMoney(invoice.taxAmount, invoice.currency)}</td>
              </tr>
              <tr className="fm-total-row">
                <td>Total</td>
                <td className="fm-num">{formatMoney(invoice.amount, invoice.currency)}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <div className="fm-stack">
          {invoice.payments.length > 0 ? (
            <section className="glass glass-sm fm-section">
              <h3>Payments</h3>
              <ul>
                {invoice.payments.map((p) => (
                  <li key={p.id} className="fm-row-between">
                    <span>
                      <strong>{formatMoney(p.amount, invoice.currency)}</strong>
                      <span className="fm-li-meta">
                        {formatDate(p.receivedAt)}
                        {p.method ? ` · ${p.method}` : ""}
                        {p.reference ? ` · ref ${p.reference}` : ""}
                      </span>
                    </span>
                    <span className={p.verifiedById ? "fm-badge fm-badge-good" : "fm-badge fm-badge-gold"}>
                      {p.verifiedById ? "Verified" : "Not verified"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {invoice.creditNotes.length > 0 ? (
            <section className="glass glass-sm fm-section">
              <h3>Credit notes</h3>
              <ul>
                {invoice.creditNotes.map((c) => (
                  <li key={c.id}>
                    <strong>{formatMoney(c.amount, invoice.currency)}</strong>
                    <span className="fm-li-meta">{c.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {invoice.paymentClaims.length > 0 ? (
            <section className="glass glass-sm fm-section">
              <h3>{isClient ? "Your payment claims" : "Payment claims"}</h3>
              <ul>
                {invoice.paymentClaims.map((c: (typeof invoice.paymentClaims)[number]) => (
                  <li key={c.id}>
                    <div className="fm-row-between">
                      <span>
                        <strong>{formatMoney(c.amount, invoice.currency)}</strong>
                        <span className="fm-li-meta">
                          {c.paymentMode} · ref {c.acknowledgementOrInvoiceNumber} · {formatDate(c.submittedAt)}
                        </span>
                      </span>
                      <StatusBadge status={c.status} />
                    </div>
                    {c.status === "REJECTED" && c.adminNote ? (
                      <p className="fm-form-error">Reason: {c.adminNote}</p>
                    ) : null}
                    {canManageInvoices(user.role) && c.status === "PENDING" ? (
                      <PendingClaimActions claimId={c.id} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {invoice.payments.length === 0 && invoice.paymentClaims.length === 0 ? (
            <section className="glass glass-sm fm-section">
              <h3>Payments</h3>
              <p className="fm-empty">No payments recorded yet.</p>
            </section>
          ) : null}
        </div>
      </div>

      {/* 29 Oct 2026 (second pass): Client payment claims — a claim never
          changes this invoice's status or creates a Payment by itself (see
          docs/decisions.md); only Admin's acknowledge/reject below does. */}
      {isClient && invoice.status !== "PAID" && invoice.status !== "CANCELLED" ? (
        <section className="glass glass-sm fm-section fm-section-spaced">
          <ClaimPaymentForm invoiceId={invoice.id} />
        </section>
      ) : null}

      {canManageInvoices(user.role) ? (
        <section className="glass glass-sm fm-section fm-section-spaced">
          <h3>Manage this invoice</h3>
          <InvoiceActions
            invoiceId={invoice.id}
            status={invoice.status}
            payments={invoice.payments.map((p) => ({ id: p.id, verified: !!p.verifiedById }))}
          />
        </section>
      ) : null}
    </Shell>
  );
}
