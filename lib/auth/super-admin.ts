// 17 Dec 2026: the "main admin" used to be one email address checked in
// code (PRIMARY_ADMIN_EMAIL, default admin@gmail.com). It is now the
// User.isMainAdmin flag, set for admin@gmail.com by the migration
// 20261217140000_main_admin_and_audit_categories and by the seed, so it can
// move to another Admin from the Users page without a code change. The
// rules for what a main admin may do are in lib/users/permissions.ts.
export function isMainAdmin(user: { role: string; isMainAdmin: boolean }): boolean {
  return user.role === "ADMIN" && user.isMainAdmin;
}
