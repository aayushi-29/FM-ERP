import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { Shell } from "@/app/components/shell";
import { isTwoStepAvailable, remainingBackupCodes } from "@/lib/auth/two-step";
import { TwoStepSettings } from "./two-step-settings";
import { AccountTabs } from "@/app/account/account-tabs";

export const metadata: Metadata = { title: "Account security" };

// 17 Dec 2026: admins turn two-step sign-in on or off here
// (lib/auth/two-step.ts). Other roles don't have it yet.
export default async function TwoStepPage() {
  const user = await requireRoleOrRedirect(["ADMIN"]);
  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true } });
  const enabled = Boolean(record?.totpEnabledAt);
  const codesLeft = enabled ? await remainingBackupCodes(user.id) : 0;

  return (
    <Shell user={user}>
      <nav className="fm-breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard">Dashboard</Link>
        <span>/</span>
        <span>Account security</span>
      </nav>
      <div className="fm-page-head">
        <h1>Account security</h1>
      </div>
      <AccountTabs current="two-step" showTwoStep />
      <div style={{ maxWidth: 640, marginBottom: 12 }}>
        <h2 style={{ fontSize: "1.1rem", margin: "0 0 6px" }}>Two-step sign-in</h2>
        <p className="fm-muted" style={{ margin: 0 }}>
          After your password, you also type a six-digit code from an authenticator app on your phone, such as
          Google Authenticator or Microsoft Authenticator. Someone who learns your password still can&apos;t sign in.
        </p>
      </div>

      <div className="glass glass-card" style={{ maxWidth: 520 }}>
        {isTwoStepAvailable() ? (
          <TwoStepSettings
            enabled={enabled}
            enabledAt={record?.totpEnabledAt?.toISOString() ?? null}
            codesLeft={codesLeft}
          />
        ) : (
          <p className="fm-muted" style={{ margin: 0 }}>
            Two-step sign-in isn&apos;t switched on for this server yet. It needs the MFA_ENCRYPTION_KEY setting.
          </p>
        )}
      </div>
      <p className="fm-muted" style={{ fontSize: ".85rem", marginTop: 16 }}>
        <Link href="/account/password">Change password</Link>
      </p>
    </Shell>
  );
}
