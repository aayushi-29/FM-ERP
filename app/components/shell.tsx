import Link from "next/link";
import type { ReactNode } from "react";
import type { SessionUser } from "@/lib/auth/session";
import { SignOutButton } from "@/app/dashboard/sign-out-button";
import { AccountMenu } from "@/app/components/account-menu";
import { NotificationBell } from "./notification-bell";
import { NavLinks } from "./nav-links";
import { Footer } from "./footer";
import { PolicyGate } from "./policy-gate";
import { CommandPalette, type PaletteItem } from "./command-palette";
import { CURRENT_POLICY_VERSION } from "@/lib/legal/policy";
import { IdleLogout } from "./idle-logout";
import { ResponsiveTables } from "./responsive-tables";
import { getIdleTimeoutMs } from "@/lib/auth/idle";

const ROLE_LABEL: Record<SessionUser["role"], string> = {
  ADMIN: "Admin",
  PROJECT_LEAD: "Project Lead",
  NPD_EXECUTIVE: "NPD Executive",
  CLIENT: "Client",
};

type NavLink = { href: string; label: string };

function linksForRole(role: SessionUser["role"]): NavLink[] {
  const links: NavLink[] = [{ href: "/dashboard", label: "Dashboard" }];
  if (role === "ADMIN" || role === "PROJECT_LEAD") {
    links.push({ href: "/leads", label: "Leads" }, { href: "/clients", label: "Clients" });
  }
  // 29 Oct 2026: dedicated Client Portal page (baseline §11) — confirmed
  // with the user, replacing the dashboard as the Client's primary landing
  // view, same as a company user's "Leads"/"Clients" links above.
  if (role === "CLIENT") {
    links.push({ href: "/portal", label: "Portal" });
  }
  links.push({ href: "/projects", label: "Projects" });
  if (role === "ADMIN" || role === "PROJECT_LEAD" || role === "NPD_EXECUTIVE") {
    links.push({ href: "/raw-materials", label: "Materials" });
  }
  if (role === "ADMIN") {
    links.push(
      { href: "/invoices", label: "Invoices" },
      { href: "/admin/users", label: "Users" },
      { href: "/admin/uploads", label: "Uploads" },
      { href: "/admin/audit-log", label: "Audit log" },
      { href: "/admin/data-requests", label: "Data requests" }
    );
  }
  return links;
}

// The quick-navigation menu (Ctrl/Cmd+K) only offers what this role can
// actually open — it used to list Users, Audit log and New project to
// every role, including Clients, who then landed on /forbidden.
function paletteItemsForRole(role: SessionUser["role"], links: NavLink[]): PaletteItem[] {
  const HINTS: Record<string, string> = {
    "/dashboard": "Your overview",
    "/leads": "Sales pipeline",
    "/clients": "Client organizations",
    "/portal": "Your projects and invoices",
    "/projects": "All projects",
    "/raw-materials": "Suppliers, stock and batches",
    "/invoices": "Billing and payments",
    "/admin/users": "Team accounts and roles",
    "/admin/uploads": "Every photo and file uploaded",
    "/admin/audit-log": "Who changed what",
  };
  const KEYWORDS: Record<string, string> = {
    "/leads": "crm prospect convert",
    "/raw-materials": "inventory stock supplier batch",
    "/invoices": "billing payment finance money",
    "/admin/users": "team accounts roles",
    "/admin/uploads": "photos files documents images coa attachments",
    "/admin/audit-log": "history activity log",
  };
  const items: PaletteItem[] = links.map((l) => ({ label: l.label, href: l.href, hint: HINTS[l.href], keywords: KEYWORDS[l.href] }));
  if (role === "ADMIN") items.push({ label: "New project", href: "/projects/new", keywords: "create add" });
  items.push({ label: "Notifications", href: "/notifications", keywords: "alerts inbox" });
  items.push({ label: "Your data", href: "/data-requests", keywords: "privacy export delete" });
  items.push({ label: "Change password", href: "/account/password", keywords: "account security password" });
  if (role === "ADMIN") items.push({ label: "Two-step sign-in", href: "/account/two-step", keywords: "2fa mfa authenticator security" });
  return items;
}

export function Shell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const links = linksForRole(user.role);
  // 12 Nov 2026, "legal-compliance" branch — see docs/decisions.md item #19.
  // Every page already renders through this one Shell, so gating here
  // covers the whole app without touching the many individual
  // requireUserOrRedirect() call sites. /accept-policies itself renders
  // without Shell (see that page), so there's no loop.
  const needsPolicyAcceptance =
    !user.policiesAcceptedAt || user.policiesVersion !== CURRENT_POLICY_VERSION;

  return (
    <>
      <header className="fm-shell-nav glass glass-sm" role="banner">
        <div className="fm-shell-nav-inner">
          <Link href="/dashboard" className="fm-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Food Monk Innovations" width={34} height={34} />
            <span>Food Monk ERP</span>
          </Link>

          <NavLinks links={links} />

          <div className="fm-shell-user">
            <NotificationBell />
            <AccountMenu
              name={user.name}
              email={user.email}
              roleLabel={ROLE_LABEL[user.role]}
              showTwoStep={user.role === "ADMIN"}
            />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="fm-shell-main">{needsPolicyAcceptance ? <PolicyGate /> : children}</main>
      <Footer />
      {/* 17 Dec 2026: idle sign-out, see lib/auth/idle.ts */}
      <IdleLogout timeoutMs={getIdleTimeoutMs()} />
      <CommandPalette items={paletteItemsForRole(user.role, links)} />
      <ResponsiveTables />
    </>
  );
}
