// Idle sign-out (17 Dec 2026, "legal-compliance" branch).
//
// A signed-in user who does nothing (no click, key press, scroll or touch)
// for SESSION_IDLE_TIMEOUT_MINUTES (default 10) is signed out. It's
// enforced in two places, deliberately:
//
//   1. Server (lib/auth/session.ts): every request checks the session's
//      lastSeenAt. A session idle past the limit is deleted and the request
//      is treated as signed out — so closing the laptop, killing the tab, or
//      tampering with the browser timer can't keep a session alive.
//   2. Browser (app/components/idle-logout.tsx): a timer shared by every
//      open tab warns a minute before, then signs out and goes to /login.
//      While the user is active it sends a small heartbeat to
//      /api/auth/activity so a long stretch of typing in one form doesn't
//      look "idle" to the server.
//
// Background requests (the notification bell's 30-second poll) send the
// BACKGROUND_REQUEST_HEADER so they are checked but never count as
// activity — otherwise an open tab would keep itself signed in forever.
//
// This file has no imports on purpose: the browser component and the
// server both use it, and its rules are unit-tested in isolation.

export const DEFAULT_IDLE_TIMEOUT_MINUTES = 10;
const MIN_IDLE_TIMEOUT_MINUTES = 1;
// Never longer than the 12-hour hard session life in session.ts.
const MAX_IDLE_TIMEOUT_MINUTES = 12 * 60;

export const BACKGROUND_REQUEST_HEADER = "x-fm-background";

// localStorage keys shared by every open tab of the app.
export const LAST_ACTIVITY_STORAGE_KEY = "fm:lastActivityAt";
export const LAST_HEARTBEAT_STORAGE_KEY = "fm:lastHeartbeatAt";
export const SIGNED_OUT_STORAGE_KEY = "fm:signedOutAt";

export function getIdleTimeoutMs(raw: string | undefined = process.env.SESSION_IDLE_TIMEOUT_MINUTES): number {
  const minutes = Number(raw);
  if (raw === undefined || raw.trim() === "" || !Number.isFinite(minutes)) {
    return DEFAULT_IDLE_TIMEOUT_MINUTES * 60_000;
  }
  const clamped = Math.min(Math.max(minutes, MIN_IDLE_TIMEOUT_MINUTES), MAX_IDLE_TIMEOUT_MINUTES);
  return Math.round(clamped * 60_000);
}

export function isSessionIdle(lastSeenAt: Date, now: Date, timeoutMs: number): boolean {
  return now.getTime() - lastSeenAt.getTime() >= timeoutMs;
}

// How long before sign-out the warning appears: one minute, or a quarter of
// the timeout if that's shorter (so a 1-minute test timeout still works).
export function warningLeadMs(timeoutMs: number): number {
  return Math.min(60_000, Math.floor(timeoutMs / 4));
}

// How often, at most, the browser tells the server the user is still active.
export function heartbeatIntervalMs(timeoutMs: number): number {
  return Math.min(60_000, Math.floor(timeoutMs / 5));
}

export type IdleState =
  | { phase: "active"; remainingMs: number }
  | { phase: "warning"; remainingMs: number }
  | { phase: "expired"; remainingMs: 0 };

export function idleState(lastActivityAt: number, now: number, timeoutMs: number): IdleState {
  const remainingMs = timeoutMs - (now - lastActivityAt);
  if (remainingMs <= 0) return { phase: "expired", remainingMs: 0 };
  if (remainingMs <= warningLeadMs(timeoutMs)) return { phase: "warning", remainingMs };
  return { phase: "active", remainingMs };
}

// The browser sends a heartbeat only when there's been real activity since
// the last one, and not more often than heartbeatIntervalMs.
export function shouldSendHeartbeat(
  lastActivityAt: number,
  lastHeartbeatAt: number,
  now: number,
  timeoutMs: number
): boolean {
  return lastActivityAt > lastHeartbeatAt && now - lastHeartbeatAt >= heartbeatIntervalMs(timeoutMs);
}

export function isBackgroundRequest(headerValue: string | null | undefined): boolean {
  return headerValue === "1";
}

export function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
