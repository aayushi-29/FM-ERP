"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";
import { formatDate } from "@/lib/ui/format";

type Version = {
  id: string;
  versionNumber: number;
  fileName: string;
  fileSizeBytes: number;
  uploadedAt: string;
};

type Doc = {
  id: string;
  type: string;
  visibility: "INTERNAL_ONLY" | "CLIENT_VISIBLE";
  uploadedByName: string;
  versions: Version[];
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentRow({
  document,
  canManage,
  canUploadVersion,
}: {
  document: Doc;
  canManage: boolean;
  canUploadVersion: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const latest = document.versions[0];

  async function toggleVisibility() {
    setTogglingVisibility(true);
    setError(null);
    try {
      const next = document.visibility === "CLIENT_VISIBLE" ? "INTERNAL_ONLY" : "CLIENT_VISIBLE";
      const res = await fetch(`/api/documents/${document.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not change visibility.");
        return;
      }
      notify("Visibility changed");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setTogglingVisibility(false);
    }
  }

  async function uploadNewVersion() {
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setError("Choose a file first.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch(`/api/documents/${document.id}/versions`, { method: "POST", body });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not upload a new version.");
        return;
      }
      if (fileInputRef.current) fileInputRef.current.value = "";
      notify("New version uploaded");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <li>
      {error ? <p role="alert" className="fm-form-error">{error}</p> : null}

      <div className="fm-row-between">
        <strong>{document.type.replace(/_/g, " ")}</strong>
        <span className="fm-muted fm-small">
          {document.visibility === "CLIENT_VISIBLE" ? "Client-visible" : "Internal only"} · uploaded by {document.uploadedByName}
        </span>
        {canManage ? (
          <button disabled={togglingVisibility} onClick={toggleVisibility} className="fm-btn-ghost">
            {togglingVisibility
              ? "Updating…"
              : document.visibility === "CLIENT_VISIBLE"
                ? "Make internal"
                : "Make client-visible"}
          </button>
        ) : null}
      </div>

      {latest ? (
        <p className="fm-small">
          <a href={`/api/documents/${document.id}/versions/${latest.id}/download`}>
            {latest.fileName}
          </a>
          <span className="fm-muted">
            {" "}(v{latest.versionNumber} · {formatSize(latest.fileSizeBytes)} · {formatDate(latest.uploadedAt)})
          </span>
        </p>
      ) : null}

      {document.versions.length > 1 ? (
        <details>
          <summary className="fm-muted fm-small">
            {document.versions.length - 1} earlier version{document.versions.length - 1 === 1 ? "" : "s"}
          </summary>
          <ul>
            {document.versions.slice(1).map((v) => (
              <li key={v.id} className="fm-small">
                <a href={`/api/documents/${document.id}/versions/${v.id}/download`}>{v.fileName}</a>
                <span className="fm-muted"> (v{v.versionNumber} · {formatSize(v.fileSizeBytes)})</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {canUploadVersion ? (
        <div className="fm-row-between">
          <input ref={fileInputRef} type="file" />
          <button disabled={uploading} onClick={uploadNewVersion}>
            {uploading ? "Uploading…" : "Upload new version"}
          </button>
        </div>
      ) : null}
    </li>
  );
}
