// 17 Dec 2026: scrub secrets out of anything written to the server logs.
//
// lib/api/respond.ts logs unexpected errors with console.error, and those
// end up in Vercel's logs. A Prisma error's message echoes the query it
// failed on, so an error while saving a user could have printed the
// bcrypt hash (or, from a malformed body, a typed password). This replaces
// any bcrypt hash, and the value of any password/token/secret-like field,
// before the text is logged.
const BCRYPT_HASH_ANYWHERE = /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/g;
const SECRET_FIELD =
  /((?:password\w*|passwordHash|tokenHash|token|secret|apiKey|authorization|cookie)["']?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,}\]]+)/gi;

export function redactSecrets(text: string): string {
  return text.replace(BCRYPT_HASH_ANYWHERE, "[redacted]").replace(SECRET_FIELD, "$1[redacted]");
}

// What respond.ts logs instead of the raw error object.
export function safeErrorForLog(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    const head = `${err.name}${typeof code === "string" ? ` (${code})` : ""}`;
    return redactSecrets(`${head}: ${err.message}\n${err.stack ?? ""}`);
  }
  try {
    return redactSecrets(JSON.stringify(err));
  } catch {
    return "Unknown error (could not be serialised)";
  }
}
