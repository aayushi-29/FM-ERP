// Decision #8 resolution: store file bytes in the same Postgres database
// the rest of the app already uses, instead of a separate paid
// object-storage product. This is the default driver (see index.ts) —
// it costs nothing beyond the Postgres storage already being paid for,
// and unlike lib/storage/local.ts it is durable across Vercel redeploys
// and shared across every serverless instance, because it IS the database.
//
// Trade-off, noted honestly: this is fine for this app's actual volume
// (COAs, trial photos, formulation documents — not a media-heavy
// consumer app), but every upload/download now also counts against
// Postgres storage and bandwidth, and very large files are heavier here
// than they'd be in purpose-built object storage. If that ever stops
// being true, swap this file out for an S3/R2/Blob driver — every route
// still only calls save()/read() on the FileStorage interface, so no
// route changes needed, same as when this interface was first written.
import { prisma } from "@/lib/prisma";
import type { FileStorage } from "./index";

export const dbFileStorage: FileStorage = {
  async save(key, data) {
    await prisma.storedFile.upsert({
      where: { key },
      create: { key, data },
      update: { data },
    });
  },
  async read(key) {
    const row = await prisma.storedFile.findUnique({ where: { key } });
    if (!row) {
      throw new Error(`No stored file for key: ${key}`);
    }
    return Buffer.from(row.data);
  },
};
