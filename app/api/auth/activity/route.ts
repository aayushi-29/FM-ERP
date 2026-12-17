import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/rbac";
import { isSameOrigin } from "@/lib/security/origin";
import { errorResponse } from "@/lib/api/respond";

// Heartbeat for the idle sign-out (lib/auth/idle.ts). The browser calls
// this at most once a minute, and only after real activity (a click, key
// press, scroll or touch), so someone typing a long form for 15 minutes
// isn't signed out just because they made no other request. requireUser()
// does the work: it rejects an already-idle session (401) and otherwise
// moves the session's lastSeenAt forward.
export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    await requireUser();
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
