"use client";

import { useState, type FormEvent } from "react";
import { notify } from "@/lib/ui/toast";

export function ChangePasswordForm({ minLength, twoStepOn = false }: { minLength: number; twoStepOn?: boolean }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("The two new passwords don't match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(twoStepOn ? { currentPassword, newPassword, code } : { currentPassword, newPassword }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not change your password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setCode("");
      notify("Password changed. Other devices are signed out.");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <label>
        Current password
        <input
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
        />
      </label>
      <label>
        New password
        <input
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          minLength={minLength}
          required
        />
      </label>
      <label>
        New password again
        <input
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          minLength={minLength}
          required
        />
      </label>
      {twoStepOn ? (
        <label>
          Code from your authenticator app
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456 or a backup code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={20}
            required
          />
        </label>
      ) : null}
      <ul className="fm-muted" style={{ fontSize: ".82rem", margin: 0, paddingLeft: 18 }}>
        <li>At least {minLength} characters. A short phrase is easy to remember.</li>
        <li>At least one letter and one number.</li>
        <li>Not a common password, and not your email or name.</li>
      </ul>
      {error ? <p role="alert" className="fm-form-error">{error}</p> : null}
      <button type="submit" disabled={submitting} style={{ padding: "8px 14px" }}>
        {submitting ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
