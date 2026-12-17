"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import "../login/account.css";

// 17 Dec 2026: "Forgot password" for Admin and User accounts. The root
// admin can't use it (the server refuses quietly); this page says so too.
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; emailReady: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not send the link. Please try again.");
        return;
      }
      setDone({ message: data.message, emailReady: data.emailReady !== false });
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
        <h1>Forgot password</h1>
        <p className="fm-muted fm-login-sub">For Admin and User accounts. We&apos;ll email you a link to choose a new one.</p>

        {done ? (
          <div className="fm-login-form">
            <p role="status" className="fm-login-done">
              {done.emailReady
                ? done.message
                : "Email isn't set up on this site yet, so no link can be sent. Ask your root admin for help."}
            </p>
            <p className="fm-login-forgot">
              <Link href="/login">Back to sign in</Link>
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="fm-login-form">
            <label htmlFor="email">
              Email
              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            {error ? (
              <p role="alert" className="fm-login-error">
                {error}
              </p>
            ) : null}
            <button type="submit" disabled={submitting} className="fm-login-submit">
              {submitting ? "Sending…" : "Email me a link"}
            </button>
            <p className="fm-login-forgot">
              <Link href="/login">Back to sign in</Link>
            </p>
          </form>
        )}

        <p className="fm-muted fm-login-footnote">
          The root admin can&apos;t reset the password from here. Sign in and use Change password in your account menu.
        </p>
      </div>
    </main>
  );
}
