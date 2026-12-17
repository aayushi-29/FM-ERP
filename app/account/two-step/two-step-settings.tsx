"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";

type Setup = { secret: string; uri: string; qrSvg: string };

async function post(path: string, body: unknown) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}

function errorOf(data: Record<string, unknown>, fallback: string) {
  return typeof data.error === "string" ? data.error : fallback;
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Save your backup codes</h2>
      <p className="fm-muted" style={{ margin: 0 }}>
        If you lose your phone, each of these codes signs you in once. They won&apos;t be shown again, so print them
        or keep them in a password manager now.
      </p>
      <pre style={{ fontSize: "1rem", lineHeight: 1.7, columns: 2, margin: 0 }}>{codes.join("\n")}</pre>
      <button type="button" onClick={() => void navigator.clipboard?.writeText(codes.join("\n")).then(() => notify("Codes copied"))}>
        Copy codes
      </button>
      <button type="button" onClick={onDone}>
        I&apos;ve saved them
      </button>
    </div>
  );
}

export function TwoStepSettings({
  enabled,
  enabledAt,
  codesLeft,
}: {
  enabled: boolean;
  enabledAt: string | null;
  codesLeft: number;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  function finish() {
    setBackupCodes(null);
    setSetup(null);
    setPassword("");
    setCode("");
    router.refresh();
  }

  if (backupCodes) return <BackupCodes codes={backupCodes} onDone={finish} />;

  const startSetup = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { ok, data } = await post("/api/auth/two-step/setup", { currentPassword: password });
      if (!ok) return setError(errorOf(data, "Could not start the setup."));
      setPassword("");
      setSetup(data as unknown as Setup);
    });
  };

  const confirmSetup = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { ok, data } = await post("/api/auth/two-step/enable", { code });
      if (!ok) return setError(errorOf(data, "Could not turn on two-step sign-in."));
      notify("Two-step sign-in is on");
      setBackupCodes(data.backupCodes as string[]);
    });
  };

  const turnOff = (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm("Turn off two-step sign-in? Your password alone will sign you in again.")) return;
    void run(async () => {
      const { ok, data } = await post("/api/auth/two-step/disable", { currentPassword: password, code });
      if (!ok) return setError(errorOf(data, "Could not turn off two-step sign-in."));
      notify("Two-step sign-in is off");
      finish();
    });
  };

  const newCodes = () => {
    if (!password) return setError("Enter your current password first.");
    void run(async () => {
      const { ok, data } = await post("/api/auth/two-step/backup-codes", { currentPassword: password });
      if (!ok) return setError(errorOf(data, "Could not make new codes."));
      setBackupCodes(data.backupCodes as string[]);
    });
  };

  const errorLine = error ? <p role="alert" className="fm-form-error">{error}</p> : null;
  const formStyle = { display: "flex", flexDirection: "column" as const, gap: 12 };

  if (enabled) {
    return (
      <form onSubmit={turnOff} style={formStyle}>
        <p style={{ margin: 0 }}>
          <span className="fm-badge fm-badge-good">On</span>{" "}
          {enabledAt ? `since ${new Date(enabledAt).toLocaleDateString()}` : null}. You have {codesLeft} unused backup
          code{codesLeft === 1 ? "" : "s"}.
        </p>
        <label>
          Current password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="button" onClick={newCodes} disabled={busy}>
          Make new backup codes
        </button>
        <label>
          Code from your app, or a backup code
          <input inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        {errorLine}
        <button type="submit" disabled={busy || !password || !code}>
          Turn off two-step sign-in
        </button>
      </form>
    );
  }

  if (setup) {
    return (
      <form onSubmit={confirmSetup} style={formStyle}>
        <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>Open your authenticator app and add an account.</li>
          <li>Scan this QR code, or type the key below.</li>
          <li>Enter the six-digit code the app shows.</li>
        </ol>
        {/* The SVG is made on our server from our own otpauth link (qrcode package). */}
        <div
          aria-label="QR code for your authenticator app"
          role="img"
          style={{ width: 200, height: 200, background: "#fff", padding: 8, borderRadius: 8 }}
          dangerouslySetInnerHTML={{ __html: setup.qrSvg }}
        />
        <p style={{ margin: 0, fontSize: ".85rem" }}>
          Key: <code style={{ userSelect: "all" }}>{setup.secret}</code>
        </p>
        <label>
          Six-digit code
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
        </label>
        {errorLine}
        <button type="submit" disabled={busy}>
          {busy ? "Checking…" : "Turn on two-step sign-in"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={startSetup} style={formStyle}>
      <p style={{ margin: 0 }}>
        <span className="fm-badge fm-badge-warn">Off</span> Confirm your password to start.
      </p>
      <label>
        Current password
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      {errorLine}
      <button type="submit" disabled={busy}>
        {busy ? "Starting…" : "Set up two-step sign-in"}
      </button>
    </form>
  );
}
