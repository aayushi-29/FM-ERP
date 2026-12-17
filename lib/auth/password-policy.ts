import { MAX_PASSWORD_BYTES } from "@/lib/auth/password";

// 17 Dec 2026: the rules every NEW password must meet, whether an admin
// sets it for a new account (POST /api/users) or the person changes their
// own (POST /api/auth/password). Existing passwords keep working until the
// person changes them; nothing here is checked at sign-in.
//
// Length does most of the work (NIST SP 800-63B favours length and a
// blocklist over complex character rules), plus one letter and one number
// so an all-digit or all-letter password can't pass, a short list of
// passwords that attackers try first, and no reuse of the person's own
// email or name.

export const MIN_PASSWORD_LENGTH = 12;

// Lower-cased. Checked after removing digits and symbols from the ends, so
// "Password123!" and "foodmonk2026" are caught as well.
const COMMON_PASSWORDS = new Set([
  "password",
  "passw0rd",
  "qwerty",
  "qwertyuiop",
  "asdfgh",
  "asdfghjkl",
  "zxcvbnm",
  "abc",
  "abcdef",
  "abcdefgh",
  "letmein",
  "welcome",
  "admin",
  "administrator",
  "iloveyou",
  "monkey",
  "dragon",
  "football",
  "cricket",
  "sunshine",
  "princess",
  "superman",
  "batman",
  "trustno",
  "changeme",
  "secret",
  "master",
  "login",
  "india",
  "foodmonk",
  "foodmonkerp",
  "foodmonkinnovations",
  "fmerp",
  "erp",
]);

const SEQUENCES = ["0123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

function stripEnds(lower: string): string {
  return lower.replace(/^[^a-z]+|[^a-z]+$/g, "");
}

function isOneRepeatedChar(value: string): boolean {
  return value.length > 0 && [...value].every((c) => c === value[0]);
}

function isPlainSequence(lower: string): boolean {
  if (lower.length < 6) return false;
  return SEQUENCES.some((seq) => {
    const reversed = [...seq].reverse().join("");
    return seq.includes(lower) || reversed.includes(lower);
  });
}

// Words from the person's own details that must not appear in the password:
// the part of the email before @, and each word of their name, when at least
// four letters long (shorter ones would block too many good passwords).
function personalWords(context: { email?: string; name?: string }): string[] {
  const words: string[] = [];
  const local = context.email?.split("@")[0]?.toLowerCase() ?? "";
  for (const part of [local, ...local.split(/[._+-]+/)]) {
    if (part.length >= 4) words.push(part);
  }
  for (const part of (context.name ?? "").toLowerCase().split(/\s+/)) {
    if (part.length >= 4) words.push(part);
  }
  return [...new Set(words)];
}

/**
 * Returns the problems with a proposed new password, in plain words for the
 * person to read. An empty list means the password is acceptable.
 */
export function checkNewPassword(
  password: string,
  context: { email?: string; name?: string } = {}
): string[] {
  const problems: string[] = [];
  const lower = password.toLowerCase();

  if ([...password].length < MIN_PASSWORD_LENGTH) {
    problems.push(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    problems.push(`Use at most ${MAX_PASSWORD_BYTES} bytes (about ${MAX_PASSWORD_BYTES} plain letters).`);
  }
  if (!/\p{L}/u.test(password) || !/\p{N}/u.test(password)) {
    problems.push("Include at least one letter and one number.");
  }
  if (password.trim() !== password) {
    problems.push("Don't start or end the password with a space.");
  }

  const core = stripEnds(lower);
  if (
    isOneRepeatedChar(password) ||
    isPlainSequence(lower) ||
    COMMON_PASSWORDS.has(lower) ||
    COMMON_PASSWORDS.has(core) ||
    isOneRepeatedChar(core)
  ) {
    problems.push("This password is too easy to guess. Choose something less common.");
  }

  const word = personalWords(context).find((w) => lower.includes(w));
  if (word) {
    problems.push("Don't use your email or name in the password.");
  }

  return problems;
}
