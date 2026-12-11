-- Decision #8 resolution: file bytes now live in Postgres (StoredFile)
-- instead of local disk, so uploads survive Vercel redeploys/instances
-- without paying for a separate object-storage product. Purely additive:
-- creates one new table, touches nothing existing.

-- CreateTable
CREATE TABLE "StoredFile" (
    "key" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("key")
);
