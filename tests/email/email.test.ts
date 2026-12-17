import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/server", () => ({ after: vi.fn(), NextResponse: { json: vi.fn() } }));

import { appUrl, emailConfigured, isMailableAddress, sendEmail } from "@/lib/email/send";
import { escapeHtml, renderEmail } from "@/lib/email/layout";
import { emailSubjectFor, includeClients } from "@/lib/email/notification-emails";
import { cronAuthorized, digestLines, digestPath, startOfTodayUtc } from "@/lib/reminders/daily";

const ON = { RESEND_API_KEY: "re_test", EMAIL_FROM: "Food Monk ERP <erp@example.com>" } as unknown as NodeJS.ProcessEnv;

afterEach(() => vi.unstubAllGlobals());

describe("sendEmail", () => {
  it("sends nothing while email isn't set up", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(emailConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(await sendEmail({ to: "a@b.com", subject: "s", text: "t" }, {} as NodeJS.ProcessEnv)).toEqual({ sent: false, reason: "not_configured" });
    expect(await sendEmail({ to: "a@b.com", subject: "s", text: "t" }, { RESEND_API_KEY: "x" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ sent: false, reason: "not_configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never mails closed accounts or odd addresses", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(isMailableAddress("deleted-u1@deleted.invalid")).toBe(false);
    expect(isMailableAddress("a@b.com\nBcc: x@y.com")).toBe(false);
    expect(isMailableAddress("riya@foodmonk.in")).toBe(true);
    expect(await sendEmail({ to: "x@gone.invalid", subject: "s", text: "t" }, ON)).toMatchObject({ sent: false, reason: "invalid_recipient" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("posts to Resend with the key and sender, and reports the id", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    expect(await sendEmail({ to: "riya@foodmonk.in", subject: "Hi", text: "Body" }, ON)).toEqual({ sent: true, id: "em_1" });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body)).toMatchObject({ from: ON.EMAIL_FROM, to: ["riya@foodmonk.in"], subject: "Hi", text: "Body" });
  });

  it("reports a failure without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad", { status: 422 })));
    expect(await sendEmail({ to: "riya@foodmonk.in", subject: "Hi", text: "Body" }, ON)).toMatchObject({ sent: false, reason: "failed" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
    expect(await sendEmail({ to: "riya@foodmonk.in", subject: "Hi", text: "Body" }, ON)).toMatchObject({ sent: false, reason: "failed" });
  });

  it("builds links from the site address without a trailing slash", () => {
    expect(appUrl({ NEXT_PUBLIC_APP_URL: "https://erp.example.com/" } as unknown as NodeJS.ProcessEnv)).toBe("https://erp.example.com");
  });
});

describe("renderEmail", () => {
  it("escapes names and messages in the HTML", () => {
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe("&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;");
    const { html, text } = renderEmail({ greeting: "Hi <Riya>,", paragraphs: ["One"], list: ["a"], button: { label: "Open", url: "https://e.com/x" } });
    expect(html).toContain("Hi &lt;Riya&gt;,");
    expect(html).not.toContain("<Riya>");
    expect(text).toContain("https://e.com/x");
  });
});

describe("notification emails", () => {
  it("emails only approval-related notices", () => {
    expect(emailSubjectFor("raw_material.pending_approval")).toBeTruthy();
    expect(emailSubjectFor("payment_claim.submitted")).toBeTruthy();
    expect(emailSubjectFor("formulation_version.APPROVED")).toBeTruthy();
    expect(emailSubjectFor("data_request")).toBeTruthy();
    expect(emailSubjectFor("inventory.low_stock")).toBeNull();
    expect(emailSubjectFor("mrp.published")).toBeNull();
  });

  it("leaves clients out unless switched on", () => {
    expect(includeClients({} as NodeJS.ProcessEnv)).toBe(false);
    expect(includeClients({ EMAIL_INCLUDE_CLIENTS: "TRUE" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(includeClients({ EMAIL_INCLUDE_CLIENTS: "yes" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("daily reminder", () => {
  const none = { materials: 0, versions: 0, proposals: 0, claims: 0, dataRequests: 0, overdueInvoices: 0 };

  it("lists only what is waiting, with the right plural", () => {
    expect(digestLines(none)).toEqual([]);
    expect(digestLines({ ...none, materials: 1, overdueInvoices: 3 })).toEqual(["1 raw material waiting for approval", "3 overdue invoices"]);
    expect(digestPath({ ...none, overdueInvoices: 2 })).toBe("/invoices");
    expect(digestPath(none)).toBe("/dashboard");
  });

  it("counts an invoice as overdue from the day after its due date", () => {
    expect(startOfTodayUtc(new Date("2026-12-17T03:30:00Z")).toISOString()).toBe("2026-12-17T00:00:00.000Z");
  });

  it("accepts only the exact cron secret", () => {
    const secret = "a-long-random-cron-secret";
    expect(cronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorized(`Bearer ${secret}x`, secret)).toBe(false);
    expect(cronAuthorized(null, secret)).toBe(false);
    expect(cronAuthorized("Bearer short", "short")).toBe(false);
    expect(cronAuthorized("Bearer ", undefined)).toBe(false);
  });
});
