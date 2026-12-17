import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl, emailConfigured, sendEmail } from "@/lib/email/send";
import { renderEmail } from "@/lib/email/layout";

// 17 Dec 2026: approval notices also go out by email. The in-app
// notification row stays the record; this sends a copy of the kinds below
// and stamps Notification.emailedAt so each goes out once.
//
// Emails are sent after the response, and only for rows that exist, so a
// change that was rolled back never emails anyone. The daily reminder
// (app/api/cron/reminders) also sends any that were missed.
//
// Client accounts are left out unless EMAIL_INCLUDE_CLIENTS=true, so
// nothing reaches a customer's inbox until the company chooses that.

const EMAILED_TYPES: Array<{ match: (type: string) => boolean; subject: string }> = [
  { match: (t) => t === "raw_material.pending_approval", subject: "A raw material is waiting for your approval" },
  { match: (t) => t === "raw_material.approved", subject: "Your raw material was approved" },
  { match: (t) => t === "raw_material.rejected", subject: "Your raw material was rejected" },
  { match: (t) => t === "payment_claim.submitted", subject: "A payment claim is waiting for you" },
  { match: (t) => t === "payment_claim.acknowledged", subject: "Your payment claim was accepted" },
  { match: (t) => t === "payment_claim.rejected", subject: "Your payment claim was rejected" },
  { match: (t) => t.startsWith("formulation_version."), subject: "A formulation decision was made" },
  { match: (t) => t === "revision_request.filed", subject: "Changes were requested on a formulation" },
  { match: (t) => t === "data_request", subject: "A data request is waiting for you" },
];

export function emailSubjectFor(type: string): string | null {
  return EMAILED_TYPES.find((e) => e.match(type))?.subject ?? null;
}

export function includeClients(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.EMAIL_INCLUDE_CLIENTS?.trim().toLowerCase() === "true";
}

// Older rows than this are never emailed, so switching email on later
// doesn't send a pile of stale notices.
export const NOTIFICATION_EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;

export async function sendPendingNotificationEmails(now = new Date()): Promise<{ sent: number; skipped: number }> {
  if (!emailConfigured()) return { sent: 0, skipped: 0 };

  const rows = await prisma.notification.findMany({
    where: {
      emailedAt: null,
      createdAt: { gte: new Date(now.getTime() - NOTIFICATION_EMAIL_WINDOW_MS) },
      recipient: {
        active: true,
        deletedAt: null,
        ...(includeClients() ? {} : { role: { not: "CLIENT" } }),
      },
    },
    include: { recipient: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
    take: BATCH * 3,
  });

  let sent = 0;
  let skipped = 0;
  for (const n of rows.filter((r) => emailSubjectFor(r.type)).slice(0, BATCH)) {
    // Claim the row first, so two runs at once can't both send it.
    const claim = await prisma.notification.updateMany({
      where: { id: n.id, emailedAt: null },
      data: { emailedAt: new Date() },
    });
    if (claim.count !== 1) continue;

    const link = n.link ? `${appUrl()}${n.link.startsWith("/") ? n.link : `/${n.link}`}` : `${appUrl()}/notifications`;
    const { text, html } = renderEmail({
      greeting: `Hi ${n.recipient.name},`,
      paragraphs: [n.message],
      button: { label: "Open in Food Monk ERP", url: link },
      footer: "You get this because it needs your attention in Food Monk ERP.",
    });
    const result = await sendEmail({ to: n.recipient.email, subject: emailSubjectFor(n.type)!, text, html });
    if (result.sent) sent++;
    else {
      skipped++;
      // Let a later run try again if the service failed, not if the address is unusable.
      if (result.reason === "failed") {
        await prisma.notification.update({ where: { id: n.id }, data: { emailedAt: null } }).catch(() => {});
      }
    }
  }
  return { sent, skipped };
}

/** Called right after notification rows are written; sends their emails once the response is done. */
export function scheduleNotificationEmails(): void {
  if (!emailConfigured()) return;
  try {
    after(async () => {
      await sendPendingNotificationEmails().catch((err) =>
        console.error("[email] notification emails failed:", err instanceof Error ? err.message : "unknown error")
      );
    });
  } catch {
    // Outside a request (seed scripts, tests): nothing to schedule; the
    // daily reminder picks these up.
  }
}
