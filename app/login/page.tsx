"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Set by the idle sign-out (app/components/idle-logout.tsx).
  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("reason");
    if (reason === "idle") {
      setNotice("You were signed out after a period of no activity, to keep your account safe. Please sign in again.");
    } else if (reason === "expired") {
      setNotice("Your session has ended. Please sign in again.");
    }
  }, []);

  // 17 Dec 2026: the session cookie is SameSite=Strict, so arriving from a
  // link in an email or chat looks signed out for that first request and
  // lands here. This same-site check sees the real session and goes on.
  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("reason");
    if (reason) return;
    let cancelled = false;
    fetch("/api/auth/activity", { method: "POST" })
      .then((res) => {
        if (res.ok && !cancelled) router.replace("/dashboard");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not sign in. Please try again.");
        return;
      }

      router.push("/dashboard");
      router.refresh();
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
        <h1>Sign in</h1>
        <p className="fm-muted fm-login-sub">Welcome back to Food Monk ERP.</p>

        <form onSubmit={handleSubmit} className="fm-login-form">
          <label htmlFor="email">
            Email
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label htmlFor="password">
            Password
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {notice && !error ? (
            <p role="status" className="fm-muted">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="fm-login-error">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={submitting} className="fm-login-submit">
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="fm-muted fm-login-footnote">
          Account access is created by your Admin. Contact them if you don&apos;t have a login yet.
        </p>
      </div>
    </main>
  );
}
