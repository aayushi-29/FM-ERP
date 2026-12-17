import Link from "next/link";
import type { Metadata } from "next";
import { requireUserOrRedirect } from "@/lib/auth/rbac";
import { Shell } from "@/app/components/shell";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

// 17 Dec 2026: every role can change its own password here. The rules
// live in lib/auth/password-policy.ts and are checked on the server by
// POST /api/auth/password.
export default async function ChangePasswordPage() {
  const user = await requireUserOrRedirect();

  return (
    <Shell user={user}>
      <nav className="fm-breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard">Dashboard</Link>
        <span>/</span>
        <span>Change password</span>
      </nav>
      <div className="fm-page-head">
        <h1>Change password</h1>
        <p>Changing it signs you out everywhere else, so any other device has to sign in again.</p>
      </div>

      <div className="glass glass-card" style={{ maxWidth: 440 }}>
        <ChangePasswordForm minLength={MIN_PASSWORD_LENGTH} />
      </div>
      {user.role === "ADMIN" ? (
        <p className="fm-muted" style={{ fontSize: ".85rem", marginTop: 16 }}>
          Admins can also turn on <Link href="/account/two-step">two-step sign-in</Link>.
        </p>
      ) : null}
    </Shell>
  );
}
