"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  LAST_ACTIVITY_STORAGE_KEY,
  LAST_HEARTBEAT_STORAGE_KEY,
  SIGNED_OUT_STORAGE_KEY,
  formatCountdown,
  idleState,
  shouldSendHeartbeat,
} from "@/lib/auth/idle";

// Browser half of the idle sign-out (see lib/auth/idle.ts for the whole
// design; the server half in lib/auth/session.ts is what actually makes it
// safe). Mounted once in Shell, so every signed-in page has it.
//
// What counts as activity: a click/tap, a key press, scrolling, or the
// mouse wheel. Just moving the mouse does not — the request was "if the
// user doesn't click anything for 10 minutes".
//
// All open tabs share one clock through localStorage: activity in any tab
// keeps every tab signed in, and signing out in one tab (by timer or the
// Sign out button) sends every other tab to the login page too.
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

function readStoredTime(key: string): number {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode / storage full: this tab still works on its own clock */
  }
}

type SignOutReason = "idle" | "expired" | "manual";

function loginUrl(reason: SignOutReason): string {
  return reason === "manual" ? "/login" : `/login?reason=${reason}`;
}

// Also used by the Sign out button so other open tabs follow it.
export function broadcastSignOut(reason: SignOutReason): void {
  writeStored(SIGNED_OUT_STORAGE_KEY, `${reason}:${Date.now()}`);
}

export function IdleLogout({ timeoutMs }: { timeoutMs: number }) {
  const lastActivityRef = useRef(0);
  const lastStoredWriteRef = useRef(0);
  const signingOutRef = useRef(false);
  const [warningRemainingMs, setWarningRemainingMs] = useState<number | null>(null);

  const signOut = useCallback(async (reason: SignOutReason) => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    broadcastSignOut(reason);
    try {
      await fetch("/api/auth/logout", { method: "POST", keepalive: true });
    } catch {
      /* the server expires the idle session on its own anyway */
    }
    window.location.assign(loginUrl(reason));
  }, []);

  const latestActivity = useCallback(
    () => Math.max(lastActivityRef.current, readStoredTime(LAST_ACTIVITY_STORAGE_KEY)),
    []
  );

  const sendHeartbeat = useCallback(
    (now: number) => {
      writeStored(LAST_HEARTBEAT_STORAGE_KEY, String(now));
      fetch("/api/auth/activity", { method: "POST" })
        .then((res) => {
          if (res.status === 401) void signOut("expired");
        })
        .catch(() => {
          /* offline for a moment: the next heartbeat will try again */
        });
    },
    [signOut]
  );

  const tick = useCallback(() => {
    if (signingOutRef.current) return;
    const now = Date.now();
    const last = latestActivity();
    const state = idleState(last, now, timeoutMs);

    if (state.phase === "expired") {
      void signOut("idle");
      return;
    }
    setWarningRemainingMs(state.phase === "warning" ? state.remainingMs : null);

    if (shouldSendHeartbeat(last, readStoredTime(LAST_HEARTBEAT_STORAGE_KEY), now, timeoutMs)) {
      sendHeartbeat(now);
    }
  }, [latestActivity, sendHeartbeat, signOut, timeoutMs]);

  useEffect(() => {
    // Loading a page is activity, and the server just saw this request.
    const start = Date.now();
    lastActivityRef.current = start;
    writeStored(LAST_ACTIVITY_STORAGE_KEY, String(start));
    writeStored(LAST_HEARTBEAT_STORAGE_KEY, String(start));

    function markActivity() {
      const now = Date.now();
      lastActivityRef.current = now;
      // Throttled: scrolling fires dozens of events a second.
      if (now - lastStoredWriteRef.current >= 1000) {
        lastStoredWriteRef.current = now;
        writeStored(LAST_ACTIVITY_STORAGE_KEY, String(now));
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === SIGNED_OUT_STORAGE_KEY && event.newValue && !signingOutRef.current) {
        signingOutRef.current = true;
        const reason = event.newValue.split(":")[0] as SignOutReason;
        window.location.assign(loginUrl(reason === "idle" || reason === "expired" ? reason : "manual"));
      } else if (event.key === LAST_ACTIVITY_STORAGE_KEY) {
        tick();
      }
    }

    function onVisibility() {
      if (document.visibilityState === "visible") tick();
    }

    for (const name of ACTIVITY_EVENTS) {
      document.addEventListener(name, markActivity, { capture: true, passive: true });
    }
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(tick, 1000);

    return () => {
      for (const name of ACTIVITY_EVENTS) {
        document.removeEventListener(name, markActivity, { capture: true });
      }
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
    };
  }, [tick]);

  function staySignedIn() {
    const now = Date.now();
    lastActivityRef.current = now;
    writeStored(LAST_ACTIVITY_STORAGE_KEY, String(now));
    setWarningRemainingMs(null);
    sendHeartbeat(now);
  }

  if (warningRemainingMs === null) return null;

  return (
    <div
      role="alertdialog"
      aria-labelledby="fm-idle-title"
      aria-describedby="fm-idle-desc"
      className="fm-idle-warning glass glass-strong glass-card"
      style={{
        position: "fixed",
        right: 24,
        bottom: 24,
        zIndex: 1000,
        maxWidth: 360,
        padding: 20,
        display: "grid",
        gap: 12,
      }}
    >
      <strong id="fm-idle-title">Still there?</strong>
      <p id="fm-idle-desc" style={{ margin: 0 }}>
        For your safety, you&apos;ll be signed out in {formatCountdown(warningRemainingMs)} because
        there&apos;s been no activity.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" onClick={staySignedIn}>
          Stay signed in
        </button>
        <button type="button" onClick={() => void signOut("manual")}>
          Sign out now
        </button>
      </div>
    </div>
  );
}
