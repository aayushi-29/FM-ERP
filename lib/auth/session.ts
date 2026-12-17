import { randomBytes, createHash } from "crypto";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";
import { BACKGROUND_REQUEST_HEADER, getIdleTimeoutMs, isBackgroundRequest, isSessionIdle } from "@/lib/auth/idle";

// DB-backed sessions, not stateless JWTs: an admin can revoke access
// immediately (Decision #9, user offboarding) by deleting rows here, and a
// leaked database read alone can't forge a session — only the hash is
// stored, never the raw token the browser holds.

// 17 Dec 2026: in production the cookie carries the __Host- prefix, which
// browsers only accept from this exact host, over HTTPS, for the whole
// site and with no Domain attribute. So no other subdomain or plain-HTTP
// page can plant or overwrite it. Renaming it signs everyone out once.
// Local development (plain http) keeps the short name.
const LEGACY_SESSION_COOKIE_NAME = "fm_session";
export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-fm_session" : LEGACY_SESSION_COOKIE_NAME;
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours; revisit with Food Monk

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  // 17 Dec 2026: see lib/users/permissions.ts.
  isMainAdmin: boolean;
  clientOrgId: string | null;
  // 12 Nov 2026, "legal-compliance" branch (docs/decisions.md item #19):
  // surfaced here, not gated here — app/components/shell.tsx decides what
  // to do with it. Keeping the gate out of this file means the many
  // existing requireUser()/requireUserOrRedirect() call sites (API routes,
  // pages, the full existing test suite) keep behaving exactly as before.
  policiesAcceptedAt: Date | null;
  policiesVersion: string | null;
};

export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: { userId, tokenHash, expiresAt },
  });

  // Every sign-in also clears out sessions that can never be used again,
  // so the table doesn't grow forever (17 Dec 2026). Best-effort: a failed
  // clean-up must not block the sign-in.
  await pruneDeadSessions().catch(() => {});

  return token;
}

/**
 * Deletes every session past its 12-hour life or idle for longer than the
 * idle timeout. getCurrentUser() already refuses these and deletes the one
 * it was shown; this removes the ones nobody comes back to (a closed
 * laptop, a cleared browser). Returns how many were removed.
 */
export async function pruneDeadSessions(now: Date = new Date()): Promise<number> {
  const idleCutoff = new Date(now.getTime() - getIdleTimeoutMs());
  const { count } = await prisma.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: now } }, { lastSeenAt: { lt: idleCutoff } }] },
  });
  return count;
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // Strict: the browser never sends it on a request that starts on
    // another site, not even a link click. The login page notices an
    // existing session and goes straight on (app/login/page.tsx).
    sameSite: "strict",
    path: "/",
    expires: new Date(Date.now() + SESSION_TTL_MS),
  });
  // The pre-17-Dec cookie name, if this browser still has it.
  if (SESSION_COOKIE_NAME !== LEGACY_SESSION_COOKIE_NAME) store.delete(LEGACY_SESSION_COOKIE_NAME);
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
  if (SESSION_COOKIE_NAME !== LEGACY_SESSION_COOKIE_NAME) store.delete(LEGACY_SESSION_COOKIE_NAME);
}

export async function destroySession(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  await prisma.session.deleteMany({ where: { tokenHash } });
}

// Called when a user is offboarded (Decision #9) or an admin force-logs-out
// a user. Deletes every session row for that user, not just the current one.
export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const tokenHash = hashToken(token);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    // Only the fields a session needs: the password hash is never loaded
    // on ordinary requests (17 Dec 2026).
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isMainAdmin: true,
          clientOrgId: true,
          active: true,
          deletedAt: true,
          policiesAcceptedAt: true,
          policiesVersion: true,
        },
      },
    },
  });

  if (!session) return null;

  const now = new Date();

  // 17 Dec 2026: idle sign-out (lib/auth/idle.ts). A session nobody has
  // used for SESSION_IDLE_TIMEOUT_MINUTES (default 10) is dead, even if its
  // 12-hour hard life hasn't run out — enforced here, server-side, so it
  // doesn't depend on the browser's timer.
  if (
    session.expiresAt < now ||
    !session.user.active ||
    Boolean(session.user.deletedAt) ||
    isSessionIdle(session.lastSeenAt, now, getIdleTimeoutMs())
  ) {
    // Prune it now rather than leaving dead rows — an inactive user's old
    // sessions shouldn't just sit there unreadable-but-present.
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  // Sliding visibility: touch lastSeenAt without extending expiresAt itself —
  // a 12h hard session life is a deliberate choice, not a bug, until Food
  // Monk confirms a different policy. Awaited (not fire-and-forget): a
  // serverless function can be frozen the instant the response is sent, so
  // an un-awaited write here would be unreliable.
  //
  // lastSeenAt is also the idle clock, so background polls (marked with
  // BACKGROUND_REQUEST_HEADER) are checked above but never touch it.
  if (!(await isBackgroundCall())) {
    await prisma.session
      .update({ where: { id: session.id }, data: { lastSeenAt: now } })
      .catch(() => {
        /* best-effort — a failed touch shouldn't fail the request */
      });
  }

  const { user } = session;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isMainAdmin: user.isMainAdmin,
    clientOrgId: user.clientOrgId,
    policiesAcceptedAt: user.policiesAcceptedAt,
    policiesVersion: user.policiesVersion,
  };
}

async function isBackgroundCall(): Promise<boolean> {
  try {
    const h = await headers();
    return isBackgroundRequest(h.get(BACKGROUND_REQUEST_HEADER));
  } catch {
    // Outside a request (scripts, tests): nothing to read, so not background.
    return false;
  }
}
