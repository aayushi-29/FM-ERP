"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";

// 17 Dec 2026: shown to the main admin on another admin's card when that
// admin has two-step sign-in on (rules in lib/auth/two-step.ts).
export function ResetTwoStepButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    const sure = window.confirm(
      `Turn off two-step sign-in for ${name}? Use this only if they've lost their phone and backup codes. They'll be signed out and can sign in with their password.`
    );
    if (!sure) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/users/${id}/two-step`, { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        notify(`Two-step sign-in turned off for ${name}`);
        router.refresh();
      } else {
        setError(body.error ?? "That didn't work. Try again.");
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={reset} disabled={pending} style={{ padding: "6px 12px", fontSize: ".8rem" }}>
        {pending ? "Resetting…" : "Reset two-step"}
      </button>
      {error ? <p role="alert" className="fm-form-error">{error}</p> : null}
    </div>
  );
}
