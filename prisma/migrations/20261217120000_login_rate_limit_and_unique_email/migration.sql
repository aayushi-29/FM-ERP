-- 17 Dec 2026: shared sign-in limit + one account per email.
-- Additive and safe on a live database: no row is deleted.

-- CreateTable
CREATE TABLE "LoginRateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginRateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "LoginRateLimit_resetAt_idx" ON "LoginRateLimit"("resetAt");

-- One account per email, whatever the capitals or spaces. "User"."email"
-- is already UNIQUE; storing every email lower-cased and trimmed makes
-- that uniqueness case-insensitive.
--
-- Step 1: lower-case existing emails, except any that would then collide
-- with another account. Those (if any) are left exactly as they are, for
-- an Admin to resolve; scripts/find-duplicate-emails.ts lists them.
UPDATE "User" AS u
SET "email" = lower(btrim(u."email"))
WHERE u."email" <> lower(btrim(u."email"))
  AND NOT EXISTS (
    SELECT 1 FROM "User" AS o
    WHERE o."id" <> u."id" AND lower(btrim(o."email")) = lower(btrim(u."email"))
  );

-- Step 2: from now on every new or changed email must already be lower-case
-- and trimmed. NOT VALID means existing rows aren't re-checked, so a
-- leftover clash from step 1 can't make this migration (and the deploy)
-- fail; every insert and update is still checked.
ALTER TABLE "User"
  ADD CONSTRAINT "User_email_normalized_check"
  CHECK ("email" = lower(btrim("email"))) NOT VALID;
