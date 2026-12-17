import { randomUUID } from "crypto";
import { redactSecrets } from "@/lib/security/redact";

// 17 Dec 2026: sends unexpected server errors on the live site to Sentry,
// so someone gets an email when something breaks.
//
// It is off unless SENTRY_DSN is set, so nothing changes while it isn't.
// No Sentry package: one small HTTP request per error to Sentry's
// documented "envelope" endpoint. What is sent: the error's type, its
// message and stack (with passwords, hashes and tokens scrubbed by
// lib/security/redact.ts), the page or API path and method, and which
// deploy it was. Never sent: cookies, request bodies, headers, query
// strings, emails or names.

type ParsedDsn = { endpoint: string; publicKey: string; dsn: string };

export function parseSentryDsn(dsn: string | undefined): ParsedDsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn.trim());
    const projectId = url.pathname.replace(/^\/+|\/+$/g, "").split("/").pop();
    if (url.protocol !== "https:" || !url.username || !projectId || !/^\d+$/.test(projectId)) return null;
    const prefix = url.pathname.replace(/^\/+|\/+$/g, "").split("/").slice(0, -1).join("/");
    const base = `${url.protocol}//${url.host}${prefix ? `/${prefix}` : ""}`;
    return { endpoint: `${base}/api/${projectId}/envelope/`, publicKey: url.username, dsn: dsn.trim() };
  } catch {
    return null;
  }
}

export function isErrorAlertsEnabled(): boolean {
  return parseSentryDsn(process.env.SENTRY_DSN) !== null;
}

type Frame = { filename?: string; function?: string; lineno?: number; colno?: number; in_app?: boolean };

// Sentry wants frames oldest-first; a JS stack is newest-first.
export function stackToFrames(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n").slice(1, 51)) {
    const m = line.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/);
    if (!m) continue;
    const filename = redactSecrets(m[2] ?? "");
    frames.push({
      function: m[1] ? redactSecrets(m[1]) : undefined,
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !filename.includes("node_modules") && !filename.startsWith("node:"),
    });
  }
  return frames.reverse();
}

export type ErrorContext = { path?: string; method?: string; where?: string };

// The path without its query string, and with long ids folded so personal
// tokens in a path (none today) couldn't leak.
function safePath(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const noQuery = path.split(/[?#]/)[0] ?? "";
  return noQuery.replace(/[A-Za-z0-9_-]{32,}/g, ":token");
}

export function buildSentryEnvelope(err: unknown, ctx: ErrorContext, dsn: ParsedDsn, now = new Date()): string {
  const error = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Non-error thrown");
  const eventId = randomUUID().replace(/-/g, "");
  const path = safePath(ctx.path);
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: "node",
    level: "error",
    logger: "fm-erp",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
    release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12),
    server_name: undefined,
    transaction: path ? `${ctx.method ?? "GET"} ${path}` : undefined,
    tags: { where: ctx.where ?? "server", ...(ctx.method ? { method: ctx.method } : {}) },
    request: path ? { url: path, method: ctx.method } : undefined,
    exception: {
      values: [
        {
          type: error.name || "Error",
          value: redactSecrets(error.message).slice(0, 1000),
          stacktrace: { frames: stackToFrames(error.stack) },
        },
      ],
    },
  };
  const header = { event_id: eventId, dsn: dsn.dsn, sent_at: now.toISOString() };
  const body = JSON.stringify(event);
  return `${JSON.stringify(header)}\n${JSON.stringify({ type: "event", length: Buffer.byteLength(body) })}\n${body}\n`;
}

// Fire-and-forget. Never throws, never slows the response by more than
// the 3-second cap, and does nothing when SENTRY_DSN isn't set.
export async function reportError(err: unknown, ctx: ErrorContext = {}): Promise<void> {
  const dsn = parseSentryDsn(process.env.SENTRY_DSN);
  if (!dsn) return;
  try {
    await fetch(dsn.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=fm-erp/1.0`,
      },
      body: buildSentryEnvelope(err, ctx, dsn),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // An alert that can't be sent must never break the page.
  }
}
