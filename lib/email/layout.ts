// 17 Dec 2026: a plain, readable layout shared by every email the app
// sends. Text goes in as plain strings and is escaped here.

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type EmailBody = {
  greeting: string;
  paragraphs: string[];
  list?: string[];
  button?: { label: string; url: string };
  footer?: string;
};

export function renderEmail(body: EmailBody): { text: string; html: string } {
  const textParts = [body.greeting, "", ...body.paragraphs.flatMap((p) => [p, ""])];
  if (body.list?.length) textParts.push(...body.list.map((l) => `- ${l}`), "");
  if (body.button) textParts.push(`${body.button.label}: ${body.button.url}`, "");
  textParts.push(body.footer ?? "Food Monk ERP");

  const p = (t: string) => `<p style="margin:0 0 14px">${escapeHtml(t)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6efe5;font-family:Arial,Helvetica,sans-serif;color:#241f1a">
<div style="max-width:560px;margin:0 auto;padding:28px 20px">
<div style="background:#fffbf6;border:1px solid #e6dccd;border-radius:14px;padding:26px 24px;font-size:15px;line-height:1.5">
<p style="margin:0 0 14px;font-weight:bold">${escapeHtml(body.greeting)}</p>
${body.paragraphs.map(p).join("\n")}
${body.list?.length ? `<ul style="margin:0 0 14px;padding-left:20px">${body.list.map((l) => `<li style="margin:0 0 6px">${escapeHtml(l)}</li>`).join("")}</ul>` : ""}
${body.button ? `<p style="margin:20px 0"><a href="${escapeHtml(body.button.url)}" style="background:#241f1a;color:#fffbf6;text-decoration:none;padding:11px 20px;border-radius:999px;display:inline-block">${escapeHtml(body.button.label)}</a></p>` : ""}
</div>
<p style="font-size:12px;color:#7a6c5c;margin:14px 4px">${escapeHtml(body.footer ?? "Food Monk ERP")}</p>
</div></body></html>`;

  return { text: textParts.join("\n"), html };
}
