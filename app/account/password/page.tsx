import Link from "next/link";
import type { Metadata } from "next";
import { requireUserOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { AccountTabs } from "@/app/account/account-tabs";
import { Shell } from "@/app/components/shell";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Account security" };

// 17 Dec 2026: every role can change its own password here. The rules
// live in lib/auth/password-policy.ts and are checked on the server by
// POST /api/auth/password.
export default async function ChangePasswordPage() {
  const user = await requireUserOrRedirect();
  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true } });
  const twoStepOn = Boolean(record?.totpEnabledAt);

  return (
    <Shell user={user}>
      <nav className="fm-breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard">Dashboard</Link>
        <span>/</span>
        <span>Account security</span>
      </nav>
      <div className="fm-page-head">
        <h1>Account security</h1>
        <p>Signed in as {user.email}. Changing your password signs you out everywhere else, so any other device has to sign in again.</p>
      </div>
      <AccountTabs current="password" showTwoStep={user.role === "ADMIN"} />
      <h2 style={{ fontSize: "1.1rem", margin: "0 0 12px" }}>Change password</h2>

      <div className="glass glass-card" style={{ maxWidth: 440 }}>
        <ChangePasswordForm minLength={MIN_PASSWORD_LENGTH} twoStepOn={twoStepOn} />
      </div>
    </Shell>
  );
}
