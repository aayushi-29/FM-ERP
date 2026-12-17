import Link from "next/link";
import type { Metadata } from "next";
import type { InvoiceStatus, Prisma } from "@prisma/client";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { ListToolbar, param, pickStatus } from "@/app/components/list-toolbar";
import { formatDate, formatMoney } from "@/lib/ui/format";
import { PAYMENT_STAGE_LABEL } from "@/lib/payments/stage";

export const metadata: Metadata = { title: "Invoices" };

const INVOICE_STATUSES = ["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "CANCELLED"] as const;
// "OVERDUE" isn't a stored status: it means still unpaid with a due date
// already past, worked out below.
const FILTERS = [...INVOICE_STATUSES, "OVERDUE"] as const;
const UNPAID: InvoiceStatus[] = ["SENT", "PARTIALLY_PAID"];

// 17 Dec 2026: one place to see every invoice and what's still owed.
// Before this, an invoice could only be reached from its own project's
// Costing & Invoicing page. Admin only: invoice amounts are hidden from
// Project Leads and NPD Executives (lib/costing/scope.ts), and Clients
// already see their own invoices on the Portal.
export default async function InvoicesPage(
  props: {
    searchParams: Promise<{ q?: string | string[]; status?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireRoleOrRedirect(["ADMIN"]);
  const q = param(searchParams.q);
  const filter = pickStatus(param(searchParams.status), FILTERS);
  const now = new Date();

  const where: Prisma.InvoiceWhereInput = {
    ...(filter === "OVERDUE"
      ? { status: { in: UNPAID }, dueDate: { lt: now } }
      : filter
        ? { status: filter }
        : {}),
    ...(q
      ? {
          OR: [
            { invoiceNumber: { contains: q, mode: "insensitive" } },
            { project: { name: { contains: q, mode: "insensitive" } } },
            { project: { clientOrg: { name: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };

  const [invoices, totals] = await Promise.all([
    prisma.invoice.findMany({
      where,
      select: {
        id: true,
        invoiceNumber: true,
        status: true,
        amount: true,
        currency: true,
        dueDate: true,
        paymentStage: true,
        milestoneLabel: true,
        project: { select: { id: true, name: true, clientOrg: { select: { name: true } } } },
        payments: { select: { amount: true } },
        creditNotes: { select: { amount: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    // Summary across all non-draft, non-cancelled invoices (ignores the
    // search, so the tiles always show the whole business).
    prisma.invoice.findMany({
      where: { status: { in: ["SENT", "PARTIALLY_PAID", "PAID"] } },
      select: {
        status: true,
        amount: true,
        dueDate: true,
        payments: { select: { amount: true } },
        creditNotes: { select: { amount: true } },
      },
    }),
  ]);

  const sum = (rows: { amount: unknown }[]) => rows.reduce((s, r) => s + Number(r.amount), 0);
  const balanceOf = (inv: { amount: unknown; payments: { amount: unknown }[]; creditNotes: { amount: unknown }[] }) =>
    Number(inv.amount) - sum(inv.payments) - sum(inv.creditNotes);
  const isOverdue = (inv: { status: string; dueDate: Date | null }) =>
    UNPAID.includes(inv.status as InvoiceStatus) && !!inv.dueDate && inv.dueDate < now;

  const invoiced = sum(totals);
  const received = totals.reduce((s, inv) => s + sum(inv.payments), 0);
  const outstanding = totals.reduce((s, inv) => s + Math.max(0, balanceOf(inv)), 0);
  const overdueCount = totals.filter(isOverdue).length;

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Invoices" }]} />
      <div className="fm-page-head">
        <h1>Invoices</h1>
        <p>Every invoice across all projects, with what has been paid and what is still owed.</p>
      </div>

      <div className="fm-stat-row">
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(invoiced)}</div>
          <div className="fm-stat-label">Invoiced (sent and paid)</div>
        </div>
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(received)}</div>
          <div className="fm-stat-label">Received</div>
        </div>
        <div className="glass glass-sm fm-stat">
          <div className="fm-stat-value">{formatMoney(outstanding)}</div>
          <div className="fm-stat-label">Outstanding</div>
        </div>
        <Link
          href="/invoices?status=OVERDUE"
          className={`glass glass-sm fm-stat fm-stat-link${overdueCount > 0 ? " fm-stat-warn" : ""}`}
        >
          <div className="fm-stat-value">{overdueCount}</div>
          <div className="fm-stat-label">Overdue</div>
        </Link>
      </div>

      <ListToolbar
        basePath="/invoices"
        q={q}
        status={filter}
        statuses={FILTERS}
        placeholder="Search invoice number, project or client"
        resultCount={invoices.length}
      />

      {invoices.length === 0 ? (
        <p className="fm-empty">
          {q || filter ? "No invoices match this search." : "No invoices yet. Create one from a project's Costing & Invoicing page."}
        </p>
      ) : (
        <div className="fm-table-card fm-table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Invoice</th>
                <th scope="col">Project</th>
                <th scope="col">Stage</th>
                <th scope="col" className="fm-num">
                  Amount
                </th>
                <th scope="col" className="fm-num">
                  Balance
                </th>
                <th scope="col">Due</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => {
                const overdue = isOverdue(inv);
                return (
                  <tr key={inv.id}>
                    <td>
                      <Link href={`/invoices/${inv.id}`} className="fm-strong-link">
                        {inv.invoiceNumber}
                      </Link>
                    </td>
                    <td>
                      <Link href={`/projects/${inv.project.id}/costing`}>{inv.project.name}</Link>
                      <span className="fm-li-meta">{inv.project.clientOrg.name}</span>
                    </td>
                    <td>{inv.paymentStage ? PAYMENT_STAGE_LABEL[inv.paymentStage] : inv.milestoneLabel ?? "—"}</td>
                    <td className="fm-num">{formatMoney(inv.amount, inv.currency)}</td>
                    <td className="fm-num">{formatMoney(Math.max(0, balanceOf(inv)), inv.currency)}</td>
                    <td>
                      {formatDate(inv.dueDate)}
                      {overdue ? <span className="fm-li-meta fm-text-danger">Overdue</span> : null}
                    </td>
                    <td>
                      <StatusBadge status={inv.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
