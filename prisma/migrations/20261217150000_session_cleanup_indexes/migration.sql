-- 17 Dec 2026: lets pruneDeadSessions() (lib/auth/session.ts) find expired
-- and idle sessions without scanning the whole table.
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");
CREATE INDEX "Session_lastSeenAt_idx" ON "Session"("lastSeenAt");
