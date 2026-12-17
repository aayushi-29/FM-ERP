import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

// Cost factor 12: deliberately above bcryptjs's default (10) for an app that
// holds client financial and formulation data. Revisit only with a measured
// reason (e.g. login latency under real load), not by default.
const SALT_ROUNDS = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// 17 Dec 2026: when the email is unknown or the account is inactive, the
// login route still runs one full bcrypt comparison (against a throwaway
// hash made once per server instance, at the same cost factor), so those
// answers take as long as a wrong password does and response time can't
// be used to find out which emails have accounts.
let dummyHash: Promise<string> | null = null;

export async function burnPasswordCheckTime(plain: string): Promise<void> {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString("hex"), SALT_ROUNDS);
  await bcrypt.compare(plain, await dummyHash);
}

// Minimum bar enforced server-side at signup/password-change time — never
// trust a client-side check alone. Food Monk should confirm this is enough
// or whether a stricter policy (length + complexity + breach-list check) is
// wanted before go-live.
export function isPasswordStrongEnough(plain: string): boolean {
  return plain.length >= 10;
}
