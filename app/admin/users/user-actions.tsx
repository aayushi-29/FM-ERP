"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";

// Buttons on one user card. Which ones show comes from
// lib/users/permissions.ts (userCardAbilities); the /api/users routes run
// the same checks again, so a hidden button is never the only protection.
export function UserActions({
  id,
  name,
  active,
  canToggleActive,
  canDelete,
  canGrantMainAdmin,
  canRemoveMainAdmin,
}: {
  id: string;
  name: string;
  active: boolean;
  canToggleActive: boolean;
  canDelete: boolean;
  canGrantMainAdmin: boolean;
  canRemoveMainAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(init: RequestInit, done: (body: Record<string, unknown>) => string) {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/users/${id}`, {
        ...init,
        headers: init.body ? { "Content-Type": "application/json" } : undefined,
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok) {
        notify(done(body));
        router.refresh();
      } else {
        setError(typeof body.error === "string" ? body.error : "That didn't work. Try again.");
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setPending(false);
    }
  }

  function toggleActive() {
    return send({ method: "PATCH", body: JSON.stringify({ active: !active }) }, () =>
      active ? `${name} deactivated` : `${name} reactivated`
    );
  }

  function setMainAdmin(value: boolean) {
    const question = value
      ? `Make ${name} a main admin? They'll be able to add and delete Admins, including you.`
      : `Remove main admin from ${name}? They stay an Admin.`;
    if (!confirm(question)) return;
    return send({ method: "PATCH", body: JSON.stringify({ isMainAdmin: value }) }, () =>
      value ? `${name} is now a main admin` : `${name} is no longer a main admin`
    );
  }

  function deleteUser() {
    if (
      !confirm(
        `Delete ${name}? They're signed out and can't sign in again. If their name is on projects, invoices or other records, those stay as they are and the account is kept as a name only.`
      )
    ) {
      return;
    }
    return send({ method: "DELETE" }, (body) =>
      body.mode === "retired" ? `${name} deleted (kept as a name on past records)` : `${name} deleted`
    );
  }

  if (!canToggleActive && !canDelete && !canGrantMainAdmin && !canRemoveMainAdmin) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
      <div className="fm-user-actions">
        {canToggleActive ? (
          <button type="button" className="fm-btn-ghost" onClick={toggleActive} disabled={pending}>
            {pending ? "…" : active ? "Deactivate" : "Reactivate"}
          </button>
        ) : null}
        {canGrantMainAdmin ? (
          <button type="button" className="fm-btn-ghost" onClick={() => setMainAdmin(true)} disabled={pending}>
            Make main admin
          </button>
        ) : null}
        {canRemoveMainAdmin ? (
          <button type="button" className="fm-btn-ghost" onClick={() => setMainAdmin(false)} disabled={pending}>
            Remove main admin
          </button>
        ) : null}
        {canDelete ? (
          <button type="button" className="fm-btn-danger" onClick={deleteUser} disabled={pending}>
            {pending ? "…" : "Delete"}
          </button>
        ) : null}
      </div>
      {error ? (
        <span role="alert" className="fm-user-actions-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}
