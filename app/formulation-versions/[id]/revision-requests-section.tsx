"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";
import { formatDate } from "@/lib/ui/format";
import { StatusBadge } from "@/app/components/status-badge";

type RevisionRequest = {
  id: string;
  notes: string;
  status: "OPEN" | "ADDRESSED";
  createdAt: string;
  addressedAt: string | null;
  requestedBy: { id: string; name: string };
};

// "After approval add rework section when client changes their
// requirements" — this renders on an APPROVED version. A CLIENT sees a
// form to file a new request (only while none is OPEN); every role with
// project access sees the list, so internal roles know a rework was asked
// for even before they open the Revise flow.
export function RevisionRequestsSection({
  versionId,
  revisionRequests,
  canFile,
}: {
  versionId: string;
  revisionRequests: RevisionRequest[];
  canFile: boolean; // CLIENT only, and only the page decides whether status===APPROVED
}) {
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hasOpenRequest = revisionRequests.some((r) => r.status === "OPEN");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/formulation-versions/${versionId}/revision-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not file the rework request.");
        return;
      }
      setNotes("");
      notify("Rework request filed");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {revisionRequests.length === 0 ? (
        <p className="fm-muted">No rework requests on this version.</p>
      ) : (
        <ul>
          {revisionRequests.map((r) => (
            <li key={r.id} style={{ padding: "8px 0", borderBottom: "1px solid #eee", fontSize: ".9rem" }}>
              <StatusBadge status={r.status} />
              <span style={{ color: "#5f5f5f", marginLeft: 6 }}>
                by {r.requestedBy.name} · {formatDate(r.createdAt)}
                {r.addressedAt ? ` · addressed ${formatDate(r.addressedAt)}` : ""}
              </span>
              <p style={{ margin: "4px 0 0" }}>{r.notes}</p>
            </li>
          ))}
        </ul>
      )}

      {canFile && !hasOpenRequest ? (
        <form onSubmit={handleSubmit} style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6, maxWidth: 480 }}>
          <label>
            Request a change
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What would you like changed about this formulation?"
              rows={3}
              required

            />
          </label>
          <button type="submit" disabled={submitting} style={{ alignSelf: "flex-start" }}>
            {submitting ? "Sending…" : "Send request"}
          </button>
          {error ? <p role="alert" className="fm-form-error">{error}</p> : null}
        </form>
      ) : null}
      {canFile && hasOpenRequest ? (
        <p style={{ color: "#5f5f5f", fontSize: ".85rem", marginTop: 8 }}>
          You already have an open rework request on this version.
        </p>
      ) : null}
    </div>
  );
}
