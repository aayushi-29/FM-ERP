import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { appUrl, emailConfigured, sendEmail } from "@/lib/email/send";
import { renderEmail } from "@/lib/email/layout";
import { includeClients, sendPendingNotificationEmails } from "@/lib/email/notification-emails";

// 17 Dec 2026: one email a day to each person with something waiting on
// them: approvals for Admins and Project Leads, overdue invoices for
// Admins (and for the client, only when EMAIL_INCLUDE_CLIENTS=true).
// Nobody with nothing waiting gets an email.

export type DigestCounts = {
  materials: number;
  versions: number;
  proposals: number;
  claims: number;
  dataRequests: number;
  overdueInvoices: number;
};

const LINES: Array<{ key: keyof DigestCounts; one: string; many: string; path: string }> = [
  { key: "materials", one: "1 raw material waiting for approval", many: "{n} raw materials waiting for approval", path: "/raw-materials" },
  { key: "versions", one: "1 formulation version waiting for review", many: "{n} formulation versions waiting for review", path: "/formulation-versions" },
  { key: "proposals", one: "1 proposal waiting for internal review", many: "{n} proposals waiting for internal review", path: "/leads" },
  { key: "claims", one: "1 payment claim waiting to be checked", many: "{n} payment claims waiting to be checked", path: "/invoices" },
  { key: "dataRequests", one: "1 data request waiting", many: "{n} data requests waiting", path: "/data-requests" },
  { key: "overdueInvoices", one: "1 overdue invoice", many: "{n} overdue invoices", path: "/invoices" },
];

/** The lines of one person's digest, or [] when nothing is waiting. */
export function digestLines(c: DigestCounts): string[] {
  return LINES.filter((l) => c[l.key] > 0).map((l) => (c[l.key] === 1 ? l.one : l.many.replace("{n}", String(c[l.key]))));
}

/** Where the button goes: the first thing waiting. */
export function digestPath(c: DigestCounts): string {
  return LINES.find((l) => c[l.key] > 0)?.path ?? "/dashboard";
}

export function startOfTodayUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

const EMPTY: DigestCounts = { materials: 0, versions: 0, proposals: 0, claims: 0, dataRequests: 0, overdueInvoices: 0 };

const OVERDUE_STATUSES = ["SENT", "PARTIALLY_PAID"] as const;

export async function runDailyReminders(now = new Date()) {
  if (!emailConfigured()) return { emailConfigured: false, digestsSent: 0, digestsFailed: 0, notificationEmails: { sent: 0, skipped: 0 } };

  const today = startOfTodayUtc(now);
  const overdueWhere = { status: { in: [...OVERDUE_STATUSES] }, dueDate: { lt: today } };

  const [materials, versions, proposals, claims, dataRequests, overdueInvoices] = await Promise.all([
    prisma.rawMaterial.count({ where: { approvalStatus: "PENDING" } }),
    prisma.formulationVersion.count({ where: { status: "IN_REVIEW" } }),
    prisma.proposal.count({ where: { status: "INTERNAL_REVIEW" } }),
    prisma.paymentClaim.count({ where: { status: "PENDING" } }),
    prisma.dataSubjectRequest.count({ where: { status: "OPEN" } }),
    prisma.invoice.count({ where: overdueWhere }),
  ]);
  const adminCounts: DigestCounts = { materials, versions, proposals, claims, dataRequests, overdueInvoices };

  const people = await prisma.user.findMany({
    where: { active: true, deletedAt: null, role: { in: includeClients() ? ["ADMIN", "PROJECT_LEAD", "CLIENT"] : ["ADMIN", "PROJECT_LEAD"] } },
    select: { id: true, name: true, email: true, role: true, clientOrgId: true },
  });

  let digestsSent = 0;
  let digestsFailed = 0;
  for (const p of people) {
    let counts: DigestCounts;
    if (p.role === "ADMIN") counts = adminCounts;
    else if (p.role === "PROJECT_LEAD") {
      // Leads approve materials and proposals company-wide, and review the
      // formulation versions of projects they lead.
      const leadVersions = await prisma.formulationVersion.count({
        where: { status: "IN_REVIEW", formulation: { product: { project: { leadId: p.id } } } },
      });
      counts = { ...EMPTY, materials, proposals, versions: leadVersions };
    } else {
      if (!p.clientOrgId) continue;
      const own = await prisma.invoice.count({ where: { ...overdueWhere, project: { clientOrgId: p.clientOrgId } } });
      counts = { ...EMPTY, overdueInvoices: own };
    }

    const lines = digestLines(counts);
    if (lines.length === 0) continue;
    const { text, html } = renderEmail({
      greeting: `Hi ${p.name},`,
      paragraphs: ["Here's what is waiting for you in Food Monk ERP today."],
      list: lines,
      button: { label: "Open Food Monk ERP", url: `${appUrl()}${digestPath(counts)}` },
      footer: "You get this once a day while something is waiting for you.",
    });
    const res = await sendEmail({ to: p.email, subject: `Food Monk ERP: ${lines.length === 1 ? lines[0] : `${lines.length} things waiting for you`}`, text, html });
    if (res.sent) digestsSent++;
    else if (res.reason === "failed") digestsFailed++;
  }

  // Catch up on any notice emails that didn't go out right away.
  const notificationEmails = await sendPendingNotificationEmails(now);
  return { emailConfigured: true, digestsSent, digestsFailed, notificationEmails };
}

/** Checks Vercel Cron's "Authorization: Bearer $CRON_SECRET" header in constant time. */
export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
