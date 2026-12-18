"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/auth/account-type";
import "./account.css";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // 17 Dec 2026: which kind of account this is. The server checks it
  // against the account, so a wrong pick only gets a "choose X" message.
  // 18 Dec 2026: Root admin is picked when the page opens.
  const [accountType, setAccountType] = useState<AccountType | null>("root");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // 17 Dec 2026: set when the password was right but the account has
  // two-step sign-in on (lib/auth/two-step.ts).
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");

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
    if (!accountType) {
      setError("Choose Root admin, Admin or User first.");
      return;
    }
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, accountType }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not sign in. Please try again.");
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (data.twoStepRequired && typeof data.challenge === "string") {
        setChallenge(data.challenge);
        setPassword("");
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

  async function handleCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/two-step/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.restart) {
          setChallenge(null);
          setCode("");
        }
        setError(data.error ?? "Could not sign in. Please try again.");
        return;
      }
      if (typeof data.backupCodesLeft === "number" && data.backupCodesLeft <= 3) {
        window.alert(
          `You have ${data.backupCodesLeft} backup code${data.backupCodesLeft === 1 ? "" : "s"} left. Make new ones from Two-step sign-in.`
        );
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (challenge) {
    return (
      <main className="fm-login">
        <div className="fm-login-card glass glass-strong glass-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Food Monk Innovations" width={56} height={56} className="fm-login-logo" />
          <h1>Enter your code</h1>
          <p className="fm-muted fm-login-sub">
            Open your authenticator app and type the six-digit code for Food Monk ERP. Lost your phone? Use one of your
            backup codes instead.
          </p>
          <form onSubmit={handleCode} className="fm-login-form">
            <label htmlFor="code">
              Code
              <input
                id="code"
                autoComplete="one-time-code"
                inputMode="text"
                autoFocus
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            {error ? (
              <p role="alert" className="fm-login-error">
                {error}
              </p>
            ) : null}
            <button type="submit" disabled={submitting} className="fm-login-submit">
              {submitting ? "Checking…" : "Sign in"}
            </button>
            <button
              type="button"
              onClick={() => {
                setChallenge(null);
                setCode("");
                setError(null);
              }}
            >
              Start again
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="fm-login">
      <div className="fm-login-card glass glass-strong glass-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Food Monk Innovations" width={56} height={56} className="fm-login-logo" />
        <h1>Sign in</h1>
        <p className="fm-muted fm-login-sub">Welcome back to Food Monk ERP.</p>

        <form onSubmit={handleSubmit} className="fm-login-form">
          <fieldset className="fm-login-type">
            <legend>Sign in as</legend>
            <div className="fm-login-type-options" role="radiogroup">
              {ACCOUNT_TYPES.map((t) => (
                <label key={t.id} className={accountType === t.id ? "fm-login-type-option is-on" : "fm-login-type-option"}>
                  <input
                    type="radio"
                    name="accountType"
                    value={t.id}
                    checked={accountType === t.id}
                    onChange={() => {
                      setAccountType(t.id);
                      setError(null);
                    }}
                    required
                  />
                  {t.label}
                </label>
              ))}
            </div>
          </fieldset>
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
          {accountType === "admin" || accountType === "user" ? (
            <p className="fm-login-forgot">
              <Link href={`/forgot-password?type=${accountType}`}>Forgot password?</Link>
            </p>
          ) : accountType === "root" ? (
            <p className="fm-muted fm-login-forgot">
              The root admin can&apos;t reset the password from here. Sign in and use Change password in your account
              menu.
            </p>
          ) : null}
        </form>

        <p className="fm-muted fm-login-footnote">
          Account access is created by your Admin. Contact them if you don&apos;t have a login yet.
        </p>
      </div>
    </main>
  );
}
