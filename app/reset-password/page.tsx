"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import "../login/account.css";

// 17 Dec 2026: where the "Forgot password" email's link lands. The token
// is after "#", so it never goes to the server in the page request; this
// page reads it, takes it out of the address bar, and sends it only to
// /api/auth/password-reset/confirm.
type State = "checking" | "ready" | "expired" | "done";

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<State>("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.hash.slice(1)).get("token");
    window.history.replaceState(null, "", "/reset-password");
    if (!t) {
      setState("expired");
      return;
    }
    setToken(t);
    fetch("/api/auth/password-reset/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: t }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setEmail(typeof data.email === "string" ? data.email : "");
          setState("ready");
        } else {
          setState("expired");
        }
      })
      .catch(() => setState("expired"));
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.expired) setState("expired");
        setError(data.error ?? "Could not change the password. Please try again.");
        return;
      }
      setPassword("");
      setConfirm("");
      setState("done");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="fm-login">
      <div className="fm-login-card glass glass-strong glass-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Food Monk Innovations" width={56} height={56} className="fm-login-logo" />
        <h1>Choose a new password</h1>

        {state === "checking" ? <p className="fm-muted fm-login-sub">Checking your link…</p> : null}

        {state === "expired" ? (
          <div className="fm-login-form">
            <p role="alert" className="fm-login-error">
              This link has expired or has already been used.
            </p>
            <p className="fm-login-forgot">
              <Link href="/forgot-password">Ask for a new link</Link>
            </p>
          </div>
        ) : null}

        {state === "done" ? (
          <div className="fm-login-form">
            <p role="status" className="fm-login-done">
              Your password has been changed, and you&apos;ve been signed out everywhere. Sign in with your new password.
            </p>
            <p className="fm-login-forgot">
              <Link href="/login">Go to sign in</Link>
            </p>
          </div>
        ) : null}

        {state === "ready" ? (
          <>
            <p className="fm-muted fm-login-sub">For {email}. Use at least 12 characters.</p>
            <form onSubmit={handleSubmit} className="fm-login-form">
              <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
              <label htmlFor="new-password">
                New password
                <input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label htmlFor="confirm-password">
                Type it again
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
              {error ? (
                <p role="alert" className="fm-login-error">
                  {error}
                </p>
              ) : null}
              <button type="submit" disabled={submitting} className="fm-login-submit">
                {submitting ? "Saving…" : "Save new password"}
              </button>
            </form>
          </>
        ) : null}
      </div>
    </main>
  );
}
