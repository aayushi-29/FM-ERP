// 17 Dec 2026: the one place the app sends email (password-reset links,
// copies of approval notices, the daily reminder).
//
// It uses Resend's HTTP API with plain fetch, so no extra package. Two
// environment variables switch it on:
//   RESEND_API_KEY  the API key from resend.com
//   EMAIL_FROM      the sender, e.g. "Food Monk ERP <erp@yourdomain.com>",
//                   on a domain verified in Resend
// While either is missing, nothing is sent and nothing breaks: callers get
// { sent: false, reason: "not_configured" } and carry on.

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

export type SendResult =
  | { sent: true; id?: string }
  | { sent: false; reason: "not_configured" | "invalid_recipient" | "failed"; detail?: string };

const RESEND_URL = "https://api.resend.com/emails";

export function emailConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim());
}

// Accounts closed by the main admin get an address under .invalid; never
// try to mail those, or anything that isn't a plain address.
export function isMailableAddress(to: string): boolean {
  return /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(to) && !to.toLowerCase().endsWith(".invalid");
}

export async function sendEmail(message: EmailMessage, env: NodeJS.ProcessEnv = process.env): Promise<SendResult> {
  if (!isMailableAddress(message.to)) return { sent: false, reason: "invalid_recipient" };
  if (!emailConfigured(env)) return { sent: false, reason: "not_configured" };

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM!.trim(),
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Resend's error body names the problem (e.g. unverified domain);
      // it never contains the message itself.
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      console.error(`[email] send failed (${res.status}): ${detail}`);
      return { sent: false, reason: "failed", detail: `${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { sent: true, id: data.id };
  } catch (err) {
    console.error("[email] send failed:", err instanceof Error ? err.message : "unknown error");
    return { sent: false, reason: "failed" };
  }
}

/** The app's public address, for links in emails. */
export function appUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}
