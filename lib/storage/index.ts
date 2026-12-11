// File storage is behind this interface specifically so Decision #8
// ("private object storage, no public file URLs; provider TBD") can be
// resolved later without touching a single API route. Every document
// route below calls only these three functions — never `fs` directly,
// never an S3 SDK directly — so swapping the local-disk implementation
// for S3/R2/whatever Food Monk picks is a one-file change.
//
// `storageKey` is an opaque string the driver controls the shape of; API
// routes never construct a public URL from it and never serve it as a
// static asset — every read goes through an authorized download route
// that streams the bytes after a permission check (baseline §9: "Store
// files privately and authorize every upload, preview, download, and
// export").
export interface FileStorage {
  save(key: string, data: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
}

import { localFileStorage } from "./local";
import { dbFileStorage } from "./db";

// Decision #8, resolved: rather than pay for a separate object-storage
// product, file bytes are stored in the same Postgres database the app
// already runs on (lib/storage/db.ts) — zero additional cost, and
// durable across Vercel redeploys/instances, unlike local disk. That is
// the default everywhere. FILE_STORAGE_DRIVER=local is kept only as an
// explicit opt-out for someone who wants files on their own machine's
// disk during local development; it is never selected automatically,
// specifically so a dev machine with this env var unset doesn't produce
// files that silently don't exist once deployed.
export const storage: FileStorage =
  process.env.FILE_STORAGE_DRIVER === "local" ? localFileStorage : dbFileStorage;
