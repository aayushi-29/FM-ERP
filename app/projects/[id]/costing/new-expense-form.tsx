"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";

export function NewExpenseForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description, amount }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not log the expense.");
        return;
      }
      setDescription("");
      setAmount("");
      notify("Expense added");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", maxWidth: 480 }}>
      <label style={{ flex: 1, minWidth: 160 }}>
        Description
        <input value={description} onChange={(e) => setDescription(e.target.value)} required />
      </label>
      <label style={{ width: 120 }}>
        Amount
        <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" required />
      </label>
      <button type="submit" disabled={submitting}>{submitting ? "Adding…" : "Log expense"}</button>
      {error ? <p role="alert" className="fm-form-error fm-full">{error}</p> : null}
    </form>
  );
}
