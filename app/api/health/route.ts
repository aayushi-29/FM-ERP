import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isErrorAlertsEnabled } from "@/lib/monitoring/error-alerts";

// 17 Dec 2026: a status check for the live site. Open /api/health in a
// browser, or point an uptime monitor at it: 200 means the app is running
// and can reach the database, 503 means it can't. Needs no sign-in, so it
// shows nothing private: no error details, no data, no settings values.
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let database: "ok" | "unreachable" = "ok";
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000)),
    ]);
  } catch {
    database = "unreachable";
  }
  const ok = database === "ok";
  return NextResponse.json(
    {
      status: ok ? "ok" : "down",
      database,
      errorAlerts: isErrorAlertsEnabled() ? "on" : "off",
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
      checkedAt: new Date().toISOString(),
      responseMs: Date.now() - started,
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
