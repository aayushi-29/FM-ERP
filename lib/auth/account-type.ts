import type { Role } from "@prisma/client";

// 17 Dec 2026: the sign-in screen asks which kind of account the person is
// signing in to. The choice is only checked against the account, never
// trusted: picking "Root admin" grants nothing an account doesn't have.
//   root  = the Root admin (role ADMIN with isRootAdmin)
//   admin = any other Admin
//   user  = Project Lead, NPD Executive or Client

export const ACCOUNT_TYPES = [
  { id: "root", label: "Root admin" },
  { id: "admin", label: "Admin" },
  { id: "user", label: "User" },
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number]["id"];

export function isAccountType(v: unknown): v is AccountType {
  return v === "root" || v === "admin" || v === "user";
}

export function accountTypeOf(user: { role: Role; isRootAdmin: boolean }): AccountType {
  if (user.role === "ADMIN") return user.isRootAdmin ? "root" : "admin";
  return "user";
}

export function accountTypeLabel(t: AccountType): string {
  return ACCOUNT_TYPES.find((a) => a.id === t)?.label ?? "User";
}

/** Forgot password is offered to Admin and User accounts, never the root admin. */
export function canResetPasswordByEmail(user: { role: Role; isRootAdmin: boolean }): boolean {
  return accountTypeOf(user) !== "root";
}
