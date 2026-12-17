"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";

export function NewMilestoneForm({ projectId, maxDueDate }: { projectId: string; maxDueDate?: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, dueDate: dueDate ? new Date(dueDate).toISOString() : undefined }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not add the milestone.");
        return;
      }
      setTitle("");
      setDueDate("");
      notify("Milestone added");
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
        Milestone title
        <input value={title} onChange={(e) => setTitle(e.target.value)} required />
      </label>
      <label>
        Due date{maxDueDate ? ` (by ${maxDueDate})` : ""}
        <input type="date" value={dueDate} max={maxDueDate} onChange={(e) => setDueDate(e.target.value)} />
      </label>
      <button type="submit" disabled={submitting}>{submitting ? "Adding…" : "Add milestone"}</button>
      {error ? <p role="alert" className="fm-form-error fm-full">{error}</p> : null}
    </form>
  );
}
