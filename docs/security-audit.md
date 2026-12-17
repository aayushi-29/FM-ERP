# Security audit — "legal-compliance" branch (12 Nov 2026)

Same approach as `docs/compliance-audit.md`: every item below was actually
checked against this codebase (grep, manual review, `npm audit`), not
assumed. The honest finding is that most of this list was **already solid**
going into this pass — the codebase's own comments reference an earlier
"build brief's security checklist" it was already built against. What
follows is what was verified, what was genuinely missing and got fixed, and
what's flagged rather than force-fixed because fixing it blind would be
riskier than leaving it documented.

## Already in place (verified, not assumed)

| Item | Where / how |
|---|---|
| Authentication | `lib/auth/session.ts` — DB-backed sessions (not stateless JWTs, so a session can be revoked immediately), `fm_session` cookie is `httpOnly`, `secure` in production, `sameSite: "lax"` |
| Admin routes protected | Every one of the 60 mutating API routes calls `requireUser`/`requireRole`; every page except the public landing page, login, and legal pages calls `requireUserOrRedirect`/`requireRoleOrRedirect`. No route or page found without one (checked all of them, not a sample) |
| Users only access their own data | Role checks alone aren't enough and aren't relied on alone — record-level scoping (`clientOrgId`, `assertProjectAccess`, `canRead*`/`canManage*` helpers) gates the data itself; covered by `tests/*/scope.test.ts` and `tests/auth/project-access.test.ts` |
| CSRF protection | `lib/security/origin.ts`'s same-origin check, called in all 60 mutating routes, on top of `SameSite=Lax` on the session cookie |
| Rate limiting | `lib/security/rate-limit.ts` — login is rate-limited per email (10 attempts / 15 min), with a documented, honest caveat: it's in-memory, so it only works correctly on a single server instance — flagged in the code itself as needing a shared store (Redis/Upstash) before a multi-instance production deploy |
| Security headers | `next.config.mjs` already sets CSP (strict in production, relaxed only for dev's hot-reload), HSTS, X-Frame-Options: DENY, X-Content-Type-Options: nosniff, Referrer-Policy, Permissions-Policy |
| Sanitize forms / input validation | 53 of 59 mutating routes validate with Zod; the other 6 either take no body (approve/verify/acknowledge actions, logout) or validate multipart file uploads manually (type allowlist + size cap — see below) |
| XSS protection | No `dangerouslySetInnerHTML`, no `eval`/`innerHTML` anywhere in the codebase; React's default escaping plus a `script-src 'self'` CSP |
| File upload validation | `app/api/raw-materials/[id]/attachments/route.ts` enforces an image-MIME allowlist and a 10MB cap; `lib/storage/local.ts` resolves every file key against its root directory and throws rather than allow escaping it (path-traversal defense in depth) |
| Password hashing | bcrypt, cost factor 12 (above the library default of 10), via `lib/auth/password.ts`; a server-side minimum length check exists (not just client-side) |
| Debug / error handling | `lib/api/respond.ts` never returns a stack trace or internal error detail — generic "Something went wrong" + a server-side `console.error`. No debug/test/bypass routes found anywhere in `app/api` |
| No secrets in the codebase | Grepped for AWS keys, private-key headers, hardcoded DB credentials with real-looking passwords: none found. `.env` is gitignored; only `.env.example` (all placeholder values) is tracked |
| Git history clean | Scanned the **full** history (`git log --all -p`), not just the current tree, for the same secret patterns and for any commit that ever added a `.env`/`.env.local` file: none found |
| Database access | Connection string only ever read by Prisma itself via `DATABASE_URL`/`DIRECT_URL`; never logged, never sent to the client; no query logging enabled (so no risk of a logged query leaking a password/token in production) |

## Fixed in this pass

| Item | Finding | Fix |
|---|---|---|
| Exposed framework info | Next.js sends `X-Powered-By: Next.js` by default | `poweredByHeader: false` added to `next.config.mjs` |
| Search-engine indexing | No `robots.txt` existed — a private internal tool has no reason to ever be crawled/indexed | Added `public/robots.txt` disallowing everything |
| Dependency vulnerabilities (safe subset) | `npm audit` showed 18 known vulnerabilities, all in transitive dev-tooling dependencies | Ran `npm audit fix` (not `--force`) — picks up every fix available within the existing version ranges, with no breaking change. Verified: `package.json` unexpectedly unchanged (only the lockfile moved, as expected), full 90-test suite still green, lint still clean |

## Flagged, not force-fixed

`npm audit` still reports 18 vulnerabilities after the safe fix above. Every
remaining one requires a **major version bump** (`next` 14→16, `vitest` 2→5,
`zod` 3→4) to clear — there's no patched release on the current major line
for any of them. I did not force these:

- **`zod` 3→4** (high — a DoS via oversized input is the actual
  vulnerability, in `zod`, which validates input on every one of this app's
  53 API route schemas). This is a real, runtime-relevant issue, not just a
  dev-tooling one — it's the highest-priority item on this list. But Zod
  v4 renamed/changed parts of its API (e.g. `z.string().email()` →
  `z.email()`, error-customization shape), so a blind bump risks silently
  breaking input validation across the app in ways this sandbox can't catch
  (no live database, no real dev-server smoke test, and `tsc` already has
  unrelated pre-existing errors from the Prisma-client generation limits
  here — see `tests/setup/fakePrisma.ts` — so it can't be used as a safety
  net either). **Recommended next step**: a dedicated pass, on its own
  branch, that upgrades Zod and re-tests every schema against a real
  dev server before merging — not something to do as a drive-by inside a
  compliance/security sweep.
- **`next` 14→16** and **`vitest` 2→5** — the remaining flagged issues here
  (a Server Actions DoS, and a few build-tool-chain CVEs in `postcss`/
  `tinypool`) don't apply to this app's actual runtime attack surface as it
  stands: this app doesn't use Server Actions anywhere (checked — no
  `"use server"` in the codebase; everything goes through explicit
  `/api/*` route handlers), and `tinypool`/`postcss`'s vulnerable code
  paths only run inside the test runner and the build process, never in
  front of a real user. Both are still worth clearing eventually for
  defense-in-depth, but a two-major-version framework bump is a
  significant undertaking that deserves its own planned pass with real
  testing, not something to force through unverified in the same sweep as
  everything else here.

## 17 Dec 2026 pass: idle sign-out and small fixes

| Item | Change |
|---|---|
| Idle sign-out | `lib/auth/idle.ts`. 10 minutes with no click, key press, scroll or touch signs the user out (`SESSION_IDLE_TIMEOUT_MINUTES`, default 10). Enforced by the server in `getCurrentUser()` using the session's `lastSeenAt`, plus a browser timer shared across tabs that warns a minute before. The notification bell's poll is marked as background so it never keeps a session alive. Tests: `tests/auth/idle.test.ts` |
| Login timing | Unknown or inactive emails now run one bcrypt comparison too, so response time no longer shows which emails have accounts |
| Old session on sign-in | Signing in ends any session the browser already held |
| Download file names | `lib/http/content-disposition.ts`: non-English file names no longer make downloads fail; control characters stripped. Tests: `tests/auth/content-disposition.test.ts` |
| Headers | CSP `object-src 'none'`; `Cross-Origin-Opener-Policy: same-origin` |
| Password storage | Already bcrypt (cost 12). Now: anything that isn't a bcrypt hash is refused instead of compared as text, older weaker hashes are upgraded at sign-in, passwords over bcrypt's 72-byte limit are refused, the session lookup no longer loads the hash, and passwords and tokens are scrubbed from error logs (`lib/security/redact.ts`) |
| Sign-in attempt limit | `lib/security/rate-limit.ts` now keeps counts in the `LoginRateLimit` table with one atomic upsert, so the limit holds across every Vercel instance (10 tries per email, 50 per network address, per 15 minutes). The change-password form counts against the same limit |
| zod | Updated 3 to 4 (4.6.7), which clears its `npm audit` advisory. `next` and `postcss` advisories remain and need a Next.js major upgrade |
| One account per email | Emails are trimmed and lower-cased at sign-in, account creation and in the seed; creating an account checks case-insensitively; a database check (`User_email_normalized_check`, added `NOT VALID` so existing rows aren't blocked) refuses new mixed-case emails. The migration lower-cases existing emails only where that can't clash. `npx tsx scripts/find-duplicate-emails.ts` lists any accounts that differ only by capitals, for a person to merge by hand |
| Change password | `/account/password` (click your name at the top right). Needs the current password; new passwords, here and for admin-created accounts, must pass `lib/auth/password-policy.ts`: 12+ characters, a letter and a number, not a common or patterned password, not the person's email or name. Changing it signs out every other session and is audit-logged as `PASSWORD_CHANGED` |
| Upload contents | `lib/security/file-type.ts`: the three upload routes now check a file's first bytes (PDF, PNG/JPEG/WebP, Word/Excel, plain text) and its extension, not just the type the browser sent. Programs, plain zips and renamed files are refused. Not a virus scan |

## 17 Dec 2026 pass 2: sessions, cookie, two-step sign-in

| Item | Change |
|---|---|
| Old sessions cleared | Every sign-in deletes sessions that have expired or gone idle (`pruneDeadSessions` in `lib/auth/session.ts`), with indexes on `expiresAt` and `lastSeenAt` so it stays fast. Tests: `tests/auth/session-prune.test.ts` |
| Stricter cookie | In production the session cookie is now `__Host-fm_session` (Secure, HttpOnly, whole site only, no domain) with `SameSite=Strict`. The old `fm_session` cookie is deleted, so everyone signs in again once after this deploy. A link into the app from outside lands on the sign-in page, which notices the session and goes straight to the dashboard |
| Two-step sign-in for admins | Opt-in per admin at `/account/two-step`: scan a QR code with an authenticator app, confirm a code, save 10 one-time backup codes. Sign-in then asks for a 6-digit code (or a backup code) after the password; the code step is limited to 5 tries and 5 minutes, and each app code works once. Secrets are encrypted with `MFA_ENCRYPTION_KEY` (AES-256-GCM); backup codes are stored hashed. Turning it on, off, new backup codes and resets are audit-logged |
| Two-step recovery | In order: a backup code; the main admin's "Reset two-step" on the Users page (for other admins, never the main admin's own); for the main admin, `npx tsx scripts/reset-two-step.ts <email>` run by someone with database access. Changing or losing `MFA_ENCRYPTION_KEY` stops app codes working but backup codes still do |

## 17 Dec 2026 pass 3: checks and error alerts

| Item | Change |
|---|---|
| Automatic checks | `.github/workflows/ci.yml` runs the type check, lint, tests and a production build on every push and pull request. It deploys nothing and uses no real database |
| Status check | `/api/health`: 200 with `"status":"ok"` when the app and database are up, 503 when the database can't be reached. No sign-in; shows no data, error details or settings values |
| Error alerts | `lib/monitoring/error-alerts.ts` sends unexpected server errors to Sentry when `SENTRY_DSN` is set; off otherwise. No Sentry package. Sends the error type, scrubbed message and stack, the path without its query string, and the deploy; never cookies, bodies, headers, emails or names. Errors that happen only in the browser are not sent |

## Not applicable / nothing found

- **"Remove anything I don't need"** — reviewed `scripts/`, `public/`, and
  the repo root for dead/backup/scratch files. The only script present
  (`scripts/cleanup-leaked-finance-notifications.ts`) is a deliberate,
  already-run one-off data-migration tool, not leftover debug code —
  nothing removed.
- **"Check core settings" / "turn off debug mode"** — no separate debug
  flag exists in this app; `NODE_ENV` is the only environment switch, and
  every place that reads it (`lib/prisma.ts`'s dev-only global singleton,
  the session cookie's `secure` flag, the CSP's dev/prod split) already
  behaves correctly in each environment.
- **"Check for exposed files"** — `public/` contains only the app's own
  logo; no `.env`, no `.git`, no backup/config files are ever served
  statically.

## Verification

- Full test suite: 90/90 passing, no regressions (`npm test`).
- Lint: clean repo-wide except one pre-existing, unrelated Next.js font
  warning in `app/layout.tsx` (`npm run lint`).
- `package.json` unchanged by the safe dependency fix; only the lockfile
  moved, within existing version ranges.
