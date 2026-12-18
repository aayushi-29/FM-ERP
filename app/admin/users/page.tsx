import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { NewUserForm } from "./new-user-form";
import { UserActions } from "./user-actions";
import { ResetTwoStepButton } from "./reset-two-step-button";
import { canResetTwoStep } from "@/lib/auth/two-step";
import { Shell } from "@/app/components/shell";
import { userCardAbilities } from "@/lib/users/permissions";
import "../admin.css";

export const metadata: Metadata = { title: "Users" };

// Internal tooling, not the themed role dashboard promised for step 5 of
// the build order — functional, unstyled-on-purpose, so it doesn't get
// mistaken for finished UI.
export default async function AdminUsersPage() {
  const user = await requireRoleOrRedirect(["ADMIN"]);
  const isRoot = user.isRootAdmin;

  const [users, clientOrgs] = await Promise.all([
    prisma.user.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        isRootAdmin: true,
        deletedAt: true,
        totpEnabledAt: true,
        clientOrg: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.clientOrganization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const roleBadgeClass: Record<string, string> = {
    ADMIN: "fm-badge fm-badge-gold",
    PROJECT_LEAD: "fm-badge fm-badge-good",
    NPD_EXECUTIVE: "fm-badge",
    CLIENT: "fm-badge",
  };

  // 29 Oct 2026 (fourth pass): "there should be columns for admin, lead,
  // npd, client and they should be segregated in those columns" —
  // confirmed with the user. Fixed order/labels so every column shows
  // even when empty, rather than columns appearing/disappearing as the
  // user list changes.
  const ROLE_COLUMNS: { role: "ADMIN" | "PROJECT_LEAD" | "NPD_EXECUTIVE" | "CLIENT"; label: string }[] = [
    { role: "ADMIN", label: "Admin" },
    { role: "PROJECT_LEAD", label: "Project Lead" },
    { role: "NPD_EXECUTIVE", label: "NPD Executive" },
    { role: "CLIENT", label: "Client" },
  ];

  return (
    <Shell user={user}>
      <div className="fm-page-head">
        <h1>Users</h1>
        <p>Admin-only. No self-registration — every account starts here. One account per email address.</p>
      </div>

      <div className="glass glass-sm glass-card fm-section" style={{ marginBottom: 24, maxWidth: 420 }}>
        <h3>Add a user</h3>
        <NewUserForm clientOrgs={clientOrgs} canAddAdmin={isRoot} />
        <p className="fm-main-admin-note">
          {isRoot
            ? "You're the Root admin: you can add and delete users of every role, including other Admins. Nobody can remove the Root admin account."
            : "Only the Root admin can add or change Admin accounts and delete users."}
        </p>
      </div>

      <div className="fm-role-columns">
        {ROLE_COLUMNS.map(({ role, label }) => {
          const inRole = users.filter((u: (typeof users)[number]) => u.role === role);
          return (
            <div key={role}>
              <div className="fm-role-column-head">
                <h3>{label}</h3>
                <span className="fm-role-column-count">{inRole.length}</span>
              </div>
              <div className="fm-role-column-cards">
                {inRole.length === 0 ? (
                  <p className="fm-empty">None yet.</p>
                ) : (
                  inRole.map((u) => (
                    <div key={u.id} className="glass glass-sm glass-card fm-entity-card" style={{ cursor: "default" }}>
                      <div className="fm-entity-card-head">
                        <div>
                          <h3>{u.name}</h3>
                          <p className="fm-li-meta">{u.email}</p>
                        </div>
                        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                          {u.isRootAdmin ? <span className="fm-badge fm-badge-ink">Root admin</span> : null}
                          {u.totpEnabledAt ? <span className="fm-badge">Two-step on</span> : null}
                          <span className={roleBadgeClass[u.role] ?? "fm-badge"}>{u.role}</span>
                        </span>
                      </div>

                      <p className="fm-li-meta" style={{ margin: 0 }}>
                        {u.clientOrg?.name ? `${u.clientOrg.name} · ` : ""}
                        <span className={u.active ? "fm-badge fm-badge-good" : "fm-badge fm-badge-warn"}>
                          {u.active ? "Active" : "Deactivated"}
                        </span>
                      </p>

                      <UserActions
                        id={u.id}
                        name={u.name}
                        active={u.active}
                        {...userCardAbilities(user, u)}
                      />
                      {u.totpEnabledAt && canResetTwoStep(user, u).ok ? (
                        <ResetTwoStepButton id={u.id} name={u.name} />
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}
