-- 17 Dec 2026: main admin flag, soft-deleted users, audit log categories,
-- and audit rows with no actor (failed sign-in for an unknown email).

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "isMainAdmin" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'other',
ALTER COLUMN "actorId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "AuditLog_category_createdAt_idx" ON "AuditLog"("category", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- Main admin: admin@gmail.com for now. If that account doesn't exist,
-- the oldest active Admin becomes main admin so there is always one.
UPDATE "User" SET "isMainAdmin" = true
WHERE lower("email") = 'admin@gmail.com' AND "role" = 'ADMIN';

UPDATE "User" SET "isMainAdmin" = true
WHERE "id" = (
  SELECT "id" FROM "User"
  WHERE "role" = 'ADMIN' AND "active" = true
  ORDER BY "createdAt" ASC
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "User" WHERE "isMainAdmin" = true);

-- Backfill categories with the same rules as lib/audit-categories.ts.
UPDATE "AuditLog" SET "category" = CASE
  WHEN lower("action") LIKE 'auth.%' OR lower("action") LIKE '%password%' THEN 'security'
  WHEN lower("action") = 'user.accepted_policies' OR lower("action") LIKE 'data_request.%' THEN 'privacy'
  WHEN "targetType" IN ('Auth', 'Session') THEN 'security'
  WHEN "targetType" = 'User' THEN 'users'
  WHEN "targetType" IN ('ClientOrganization', 'ClientContact', 'Lead', 'Proposal') THEN 'clients'
  WHEN "targetType" IN ('Project', 'ProjectAssignment', 'Milestone', 'Task', 'Product', 'Formulation',
                        'FormulationVersion', 'IngredientLine', 'Trial', 'RevisionRequest') THEN 'projects'
  WHEN "targetType" IN ('RawMaterial', 'Supplier', 'StockMovement', 'StockBatch') THEN 'materials'
  WHEN "targetType" IN ('CostSheet', 'ProjectExpense', 'Invoice', 'Payment', 'PaymentClaim', 'CreditNote') THEN 'finance'
  WHEN "targetType" IN ('Document', 'DocumentVersion', 'RawMaterialAttachment', 'TrialAttachment', 'StoredFile') THEN 'documents'
  WHEN "targetType" = 'DataSubjectRequest' THEN 'privacy'
  ELSE 'other'
END;
