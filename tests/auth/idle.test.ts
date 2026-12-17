import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "crypto";
import {
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  formatCountdown,
  getIdleTimeoutMs,
  heartbeatIntervalMs,
  idleState,
  isBackgroundRequest,
  isSessionIdle,
  shouldSendHeartbeat,
  warningLeadMs,
} from "@/lib/auth/idle";

// Idle sign-out (17 Dec 2026). The rules themselves, then the server-side
// enforcement in getCurrentUser(), which is the part that actually
// protects an unattended screen.

const MIN = 60_000;

describe("getIdleTimeoutMs", () => {
  it("defaults to 10 minutes when the env var is unset or blank", () => {
    expect(DEFAULT_IDLE_TIMEOUT_MINUTES).toBe(10);
    expect(getIdleTimeoutMs(undefined)).toBe(10 * MIN);
    expect(getIdleTimeoutMs("")).toBe(10 * MIN);
    expect(getIdleTimeoutMs("  ")).toBe(10 * MIN);
  });

  it("uses a valid configured value", () => {
    expect(getIdleTimeoutMs("15")).toBe(15 * MIN);
    expect(getIdleTimeoutMs("2.5")).toBe(2.5 * MIN);
  });

  it("falls back to the default for garbage", () => {
    expect(getIdleTimeoutMs("ten")).toBe(10 * MIN);
  });

  it("clamps to between 1 minute and the 12-hour session life", () => {
    expect(getIdleTimeoutMs("0")).toBe(1 * MIN);
    expect(getIdleTimeoutMs("-5")).toBe(1 * MIN);
    expect(getIdleTimeoutMs("100000")).toBe(12 * 60 * MIN);
  });
});

describe("isSessionIdle", () => {
  const timeout = 10 * MIN;
  const lastSeen = new Date("2026-12-17T10:00:00Z");

  it("is not idle just before the limit", () => {
    expect(isSessionIdle(lastSeen, new Date(lastSeen.getTime() + timeout - 1), timeout)).toBe(false);
  });

  it("is idle at and after the limit", () => {
    expect(isSessionIdle(lastSeen, new Date(lastSeen.getTime() + timeout), timeout)).toBe(true);
    expect(isSessionIdle(lastSeen, new Date(lastSeen.getTime() + 3 * timeout), timeout)).toBe(true);
  });
});

describe("idleState (browser timer)", () => {
  const timeout = 10 * MIN;

  it("is active for the first 9 minutes", () => {
    expect(idleState(0, 0, timeout).phase).toBe("active");
    expect(idleState(0, 9 * MIN - 1, timeout).phase).toBe("active");
  });

  it("warns in the last minute, with the time left", () => {
    const state = idleState(0, 9 * MIN + 15_000, timeout);
    expect(state.phase).toBe("warning");
    expect(state.remainingMs).toBe(45_000);
  });

  it("expires at 10 minutes", () => {
    expect(idleState(0, 10 * MIN, timeout)).toEqual({ phase: "expired", remainingMs: 0 });
  });

  it("scales the warning down for very short timeouts", () => {
    expect(warningLeadMs(10 * MIN)).toBe(60_000);
    expect(warningLeadMs(1 * MIN)).toBe(15_000);
  });
});

describe("shouldSendHeartbeat", () => {
  const timeout = 10 * MIN;

  it("never sends without new activity, however long it's been", () => {
    expect(shouldSendHeartbeat(1000, 1000, 1000 + 5 * MIN, timeout)).toBe(false);
  });

  it("waits at least the heartbeat interval after the last one", () => {
    expect(heartbeatIntervalMs(timeout)).toBe(60_000);
    expect(shouldSendHeartbeat(20_000, 0, 59_999, timeout)).toBe(false);
    expect(shouldSendHeartbeat(20_000, 0, 60_000, timeout)).toBe(true);
  });
});

describe("small helpers", () => {
  it("recognises only the exact background marker", () => {
    expect(isBackgroundRequest("1")).toBe(true);
    expect(isBackgroundRequest(null)).toBe(false);
    expect(isBackgroundRequest("true")).toBe(false);
  });

  it("formats a countdown", () => {
    expect(formatCountdown(60_000)).toBe("1:00");
    expect(formatCountdown(45_200)).toBe("0:46");
    expect(formatCountdown(-5)).toBe("0:00");
  });
});

// ---- getCurrentUser(): server-side enforcement ----------------------------

const TOKEN = "test-token";
const TOKEN_HASH = createHash("sha256").update(TOKEN).digest("hex");

type FakeSession = { id: string; tokenHash: string; expiresAt: Date; lastSeenAt: Date; user: any };
const sessions: FakeSession[] = [];
let requestHeaders = new Headers();

const fakePrisma = {
  session: {
    findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) =>
      sessions.find((s) => s.tokenHash === where.tokenHash) ?? null
    ),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const i = sessions.findIndex((s) => s.id === where.id);
      if (i >= 0) sessions.splice(i, 1);
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { lastSeenAt: Date } }) => {
      const s = sessions.find((x) => x.id === where.id);
      if (s) s.lastSeenAt = data.lastSeenAt;
    }),
  },
};

vi.mock("@/lib/prisma", () => ({ get prisma() { return fakePrisma; } }));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: (name: string) => (name === "fm_session" ? { value: TOKEN } : undefined) }),
  headers: () => requestHeaders,
}));

const { getCurrentUser } = await import("@/lib/auth/session");

const NOW = new Date("2026-12-17T10:00:00Z");

function seedSession(lastSeenMinutesAgo: number) {
  sessions.length = 0;
  sessions.push({
    id: "s1",
    tokenHash: TOKEN_HASH,
    expiresAt: new Date(NOW.getTime() + 6 * 60 * MIN),
    lastSeenAt: new Date(NOW.getTime() - lastSeenMinutesAgo * MIN),
    user: {
      id: "u1",
      email: "u@example.com",
      name: "User",
      role: "ADMIN",
      clientOrgId: null,
      active: true,
      policiesAcceptedAt: null,
      policiesVersion: null,
    },
  });
}

describe("getCurrentUser idle enforcement", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    requestHeaders = new Headers();
    delete process.env.SESSION_IDLE_TIMEOUT_MINUTES;
  });
  afterEach(() => vi.useRealTimers());

  it("keeps a recently used session and moves its idle clock forward", async () => {
    seedSession(9);
    const user = await getCurrentUser();
    expect(user?.id).toBe("u1");
    expect(sessions[0]?.lastSeenAt).toEqual(NOW);
  });

  it("signs out a session idle for 10 minutes and deletes it", async () => {
    seedSession(10);
    expect(await getCurrentUser()).toBeNull();
    expect(sessions).toHaveLength(0);
  });

  it("honours SESSION_IDLE_TIMEOUT_MINUTES", async () => {
    process.env.SESSION_IDLE_TIMEOUT_MINUTES = "30";
    seedSession(20);
    expect((await getCurrentUser())?.id).toBe("u1");
  });

  it("checks background polls but never lets them count as activity", async () => {
    seedSession(5);
    requestHeaders = new Headers({ "x-fm-background": "1" });
    expect((await getCurrentUser())?.id).toBe("u1");
    expect(fakePrisma.session.update).not.toHaveBeenCalled();
    expect(sessions[0]?.lastSeenAt).toEqual(new Date(NOW.getTime() - 5 * MIN));
  });

  it("rejects an idle session even on a background poll", async () => {
    seedSession(11);
    requestHeaders = new Headers({ "x-fm-background": "1" });
    expect(await getCurrentUser()).toBeNull();
  });
});
