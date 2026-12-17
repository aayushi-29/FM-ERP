import { NextResponse } from "next/server";
import { cronAuthorized, runDailyReminders } from "@/lib/reminders/daily";

// Vercel Cron calls this once a day (vercel.json) with
// "Authorization: Bearer $CRON_SECRET". Without CRON_SECRET set, the route
// refuses every call, so nobody can trigger emails from outside.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Reminders are not set up (CRON_SECRET is missing)." }, { status: 503 });
  if (!cronAuthorized(req.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const summary = await runDailyReminders();
  return NextResponse.json({ ok: true, ...summary });
}
