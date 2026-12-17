import { describeSignInFailure } from "@/lib/audit-categories";

// 17 Dec 2026: a short, readable line of detail for one audit row on the
// Activity log, e.g. "wrong password · 203.0.113.7" for a failed sign-in or
// "role: Admin → Project Lead" for a user change. Never shows anything
// that looks like a secret.

type Json = unknown;

const HIDDEN_KEYS = /password|hash|token|secret/i;
const MAX_PARTS = 4;
const MAX_VALUE = 60;

function asRecord(v: Json): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function show(v: unknown): string {
  if (v === null || v === undefined) return "none";
  if (typeof v === "boolean") return v ? "yes" : "no";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE - 1)}…` : s;
}

function words(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();
}

export function summarizeAuditDetails(action: string, before: Json, after: Json): string {
  const a = asRecord(after);
  const b = asRecord(before);

  if (action.startsWith("auth.")) {
    const parts: string[] = [];
    if (action === "auth.sign_in_failed") {
      const reason = describeSignInFailure(a?.reason);
      if (reason) parts.push(reason);
    }
    if (typeof a?.email === "string") parts.push(a.email);
    if (typeof a?.ip === "string") parts.push(a.ip);
    return parts.join(" · ");
  }

  if (b && a) {
    const changed = Object.keys(a)
      .filter((k) => !HIDDEN_KEYS.test(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]))
      .slice(0, MAX_PARTS)
      .map((k) => `${words(k)}: ${show(b[k])} → ${show(a[k])}`);
    if (changed.length) return changed.join(" · ");
  }

  const source = a ?? b;
  if (!source) return "";
  return Object.entries(source)
    .filter(([k, v]) => !HIDDEN_KEYS.test(k) && v !== null && v !== undefined && typeof v !== "object")
    .slice(0, MAX_PARTS)
    .map(([k, v]) => `${words(k)}: ${show(v)}`)
    .join(" · ");
}
