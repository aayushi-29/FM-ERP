-- 17 Dec 2026: admin Uploads page. Each DocumentVersion now records who
-- uploaded it (a later version can come from someone other than the
-- document's creator). Additive: one nullable column, two indexes, and a
-- backfill of existing rows. No data is changed or removed.

-- AlterTable
ALTER TABLE "DocumentVersion" ADD COLUMN "uploadedById" TEXT;

-- Backfill 1: version 1 was uploaded by whoever created the document.
UPDATE "DocumentVersion" AS dv
SET "uploadedById" = d."uploadedById"
FROM "Document" AS d
WHERE dv."documentId" = d."id" AND dv."versionNumber" = 1 AND dv."uploadedById" IS NULL;

-- Backfill 2: later versions, from the audit entry written when they were
-- uploaded (app/api/documents/[id]/versions/route.ts).
UPDATE "DocumentVersion" AS dv
SET "uploadedById" = a."actorId"
FROM "AuditLog" AS a
WHERE a."action" = 'document_version.uploaded'
  AND a."targetType" = 'DocumentVersion'
  AND a."targetId" = dv."id"
  AND dv."uploadedById" IS NULL;

-- CreateIndex
CREATE INDEX "DocumentVersion_uploadedAt_idx" ON "DocumentVersion"("uploadedAt");

-- CreateIndex
CREATE INDEX "RawMaterialAttachment_uploadedAt_idx" ON "RawMaterialAttachment"("uploadedAt");

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
