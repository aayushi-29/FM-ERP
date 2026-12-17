import { describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ where: [] as unknown[] }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    session: {
      create: async () => ({}),
      deleteMany: async ({ where }: { where: unknown }) => {
        calls.where.push(where);
        return { count: 3 };
      },
    },
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({}), headers: async () => new Headers() }));

import { createSession, pruneDeadSessions } from "@/lib/auth/session";

describe("pruneDeadSessions", () => {
  it("deletes sessions past their life or idle past the timeout", async () => {
    const now = new Date("2026-12-17T10:00:00Z");
    expect(await pruneDeadSessions(now)).toBe(3);
    expect(calls.where.at(-1)).toEqual({
      OR: [
        { expiresAt: { lt: now } },
        { lastSeenAt: { lt: new Date("2026-12-17T09:50:00Z") } },
      ],
    });
  });

  it("runs on every sign-in", async () => {
    const before = calls.where.length;
    const token = await createSession("u1");
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(calls.where.length).toBe(before + 1);
  });
});
