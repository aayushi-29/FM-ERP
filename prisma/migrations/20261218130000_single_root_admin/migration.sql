-- 18 Dec 2026: "main admin" becomes the one Root admin. Nothing in the app
-- can grant or remove it any more, so rename the flag and make sure exactly
-- one account holds it: admin@gmail.com if it is a usable Admin, otherwise
-- the oldest current holder, otherwise the oldest active Admin.
ALTER TABLE "User" RENAME COLUMN "isMainAdmin" TO "isRootAdmin";

WITH keep AS (
  SELECT "id" FROM "User"
  WHERE "role" = 'ADMIN' AND "active" = true AND "deletedAt" IS NULL
  ORDER BY ("email" = 'admin@gmail.com') DESC, "isRootAdmin" DESC, "createdAt" ASC
  LIMIT 1
)
UPDATE "User" SET "isRootAdmin" = ("id" IN (SELECT "id" FROM keep));

