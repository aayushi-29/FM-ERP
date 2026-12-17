import { describe, it, expect, vi, beforeEach } from "vitest";

// The real counter is one atomic SQL upsert (checked against Postgres by
// hand); here a small stand-in applies the same rule so the limits
// themselves are pinned down.
const counters = new Map<string, { count: number; resetAt: Date }>();

const fakePrisma = {
  $queryRaw: vi.fn(async (_strings: TemplateStringsArray, key: string, resetAt: Date, now: Date) => {
    const row = counters.get(key);
    if (!row || row.resetAt <= now) counters.set(key, { count: 1, resetAt });
    else row.count += 1;
    return [{ count: counters.get(key)!.count }];
  }),
  loginRateLimit: {
    deleteMany: vi.fn(async ({ where }: { where: { key?: string } }) => {
      if (where.key) counters.delete(where.key);
      return { count: 0 };
    }),
  },
};

vi.mock("@/lib/prisma", () => ({ get prisma() { return fakePrisma; } }));

const {
  isLoginRateLimited,
  clearEmailAttempts,
  clientIp,
  emailKey,
  LOGIN_WINDOW_MS,
  MAX_ATTEMPTS_PER_EMAIL,
  MAX_ATTEMPTS_PER_IP,
} = await import("@/lib/security/rate-limit");

const T0 = new Date("2026-12-17T10:00:00Z");

describe("login rate limit", () => {
  beforeEach(() => counters.clear());

  it("allows 10 attempts per email in 15 minutes, then blocks", async () => {
    for (let i = 0; i < MAX_ATTEMPTS_PER_EMAIL; i++) {
      expect(await isLoginRateLimited("a@x.com", "1.1.1.1", T0)).toBe(false);
    }
    expect(await isLoginRateLimited("a@x.com", "1.1.1.1", T0)).toBe(true);
  });

  it("treats capitals and spaces in the email as the same account", () => {
    expect(emailKey(" A@X.com ")).toBe(emailKey("a@x.com"));
  });

  it("starts counting again after the window", async () => {
    for (let i = 0; i <= MAX_ATTEMPTS_PER_EMAIL; i++) await isLoginRateLimited("a@x.com", "1.1.1.1", T0);
    const later = new Date(T0.getTime() + LOGIN_WINDOW_MS + 1);
    expect(await isLoginRateLimited("a@x.com", "1.1.1.1", later)).toBe(false);
  });

  it("limits one network address trying many accounts", async () => {
    for (let i = 0; i < MAX_ATTEMPTS_PER_IP; i++) {
      expect(await isLoginRateLimited(`user${i}@x.com`, "9.9.9.9", T0)).toBe(false);
    }
    expect(await isLoginRateLimited("someone-new@x.com", "9.9.9.9", T0)).toBe(true);
    expect(await isLoginRateLimited("someone-new@x.com", "8.8.8.8", T0)).toBe(false);
  });

  it("clears an email's count after a successful sign-in", async () => {
    for (let i = 0; i < MAX_ATTEMPTS_PER_EMAIL; i++) await isLoginRateLimited("a@x.com", "1.1.1.1", T0);
    await clearEmailAttempts("A@x.com");
    expect(await isLoginRateLimited("a@x.com", "1.1.1.2", T0)).toBe(false);
  });
});

describe("clientIp", () => {
  it("prefers x-real-ip, then the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({ "x-real-ip": "5.5.5.5", "x-forwarded-for": "6.6.6.6" }))).toBe("5.5.5.5");
    expect(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 10.0.0.1" }))).toBe("6.6.6.6");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
