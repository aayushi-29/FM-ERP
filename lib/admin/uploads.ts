import type { DocumentType, Role } from "@prisma/client";

// 17 Dec 2026: rules for the Admin "Uploads" page (app/admin/uploads),
// kept free of Prisma calls so they can be unit-tested on their own.
//
// The app stores uploads in two places:
//  - DocumentVersion (each version of a project Document: contracts,
//    specs, trial photos and records; a Trial points at these through
//    TrialAttachment), and
//  - RawMaterialAttachment (ingredient COA images).
// Both keep their bytes in StoredFile (lib/storage/db.ts). The Uploads page
// lists both kinds side by side for Admins only.

export const UPLOAD_KINDS = ["document", "coa"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export function isUploadKind(value: string | undefined | null): value is UploadKind {
  return !!value && (UPLOAD_KINDS as readonly string[]).includes(value);
}

export const DOCUMENT_TYPES: readonly DocumentType[] = [
  "CONTRACT",
  "TECHNICAL_SPEC",
  "FORMULATION_SUMMARY",
  "TRIAL_RECORD",
  "COMMERCIAL",
  "OTHER",
];

// "COA" isn't a DocumentType: it stands for raw-material COA images.
export const UPLOAD_CATEGORIES = [...DOCUMENT_TYPES, "COA"] as const;
export type UploadCategory = (typeof UPLOAD_CATEGORIES)[number];

export const UPLOADER_ROLES: readonly Role[] = ["ADMIN", "PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"];

export const PAGE_SIZE = 24;

// The upload routes accept png, jpeg and webp images
// (lib/documents/scope.ts ALLOWED_MIME_TYPES, and the COA route). The MIME
// type isn't stored, so the page tells photos from other files by name.
export const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"] as const;

export function isImageFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

// Decides how the file route may serve the bytes. The name alone is never
// trusted for that: a file is shown inline only when its first bytes are
// really a png, jpeg or webp image. Everything else is sent as a download.
export type ImageMime = "image/png" | "image/jpeg" | "image/webp";

export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "image/webp";
  }
  return null;
}

// ---------- Filters (plain GET query params, so a view can be bookmarked) ----------

export type UploadShow = "all" | "photos" | "files";

export type UploadFilters = {
  show: UploadShow;
  category?: UploadCategory;
  role?: Role;
  projectId?: string;
  /** Inclusive start, midnight India time on the "from" day. */
  from?: Date;
  /** Exclusive end, midnight India time on the day after the "to" day. */
  toExclusive?: Date;
  /** Raw "YYYY-MM-DD" values, echoed back into the form. */
  fromText?: string;
  toText?: string;
  q?: string;
  page: number;
};

type RawParams = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  const trimmed = v?.trim();
  return trimmed ? trimmed : undefined;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-17" → midnight of that day in India (UTC+05:30), or undefined. */
export function parseIndiaDay(value: string | undefined): Date | undefined {
  if (!value || !DATE_RE.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return undefined;
  // Reject days that roll over, e.g. 2026-02-31.
  const check = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
  return check === value ? d : undefined;
}

const ID_RE = /^[a-z0-9]{8,40}$/i;

export function parseUploadFilters(params: RawParams): UploadFilters {
  const showRaw = one(params.show);
  const show: UploadShow = showRaw === "photos" || showRaw === "files" ? showRaw : "all";

  const categoryRaw = one(params.category);
  const category = (UPLOAD_CATEGORIES as readonly string[]).includes(categoryRaw ?? "")
    ? (categoryRaw as UploadCategory)
    : undefined;

  const roleRaw = one(params.role);
  const role = (UPLOADER_ROLES as readonly string[]).includes(roleRaw ?? "") ? (roleRaw as Role) : undefined;

  const projectRaw = one(params.project);
  const projectId = projectRaw && ID_RE.test(projectRaw) ? projectRaw : undefined;

  let fromText = one(params.from);
  let toText = one(params.to);
  let from = parseIndiaDay(fromText);
  let toStart = parseIndiaDay(toText);
  if (!from) fromText = undefined;
  if (!toStart) toText = undefined;
  // A reversed range is almost always a slip: swap rather than show nothing.
  if (from && toStart && from > toStart) {
    [from, toStart] = [toStart, from];
    [fromText, toText] = [toText, fromText];
  }
  const toExclusive = toStart ? new Date(toStart.getTime() + 24 * 60 * 60 * 1000) : undefined;

  const q = one(params.q)?.slice(0, 100);

  const pageNum = Number.parseInt(one(params.page) ?? "1", 10);
  const page = Number.isFinite(pageNum) && pageNum >= 1 ? Math.min(pageNum, 1000) : 1;

  return { show, category, role, projectId, from, toExclusive, fromText, toText, q, page };
}

/** Which of the two stores a filter set can match at all. */
export function sourcesFor(filters: Pick<UploadFilters, "category" | "projectId">): {
  documents: boolean;
  coas: boolean;
} {
  if (filters.category === "COA") return { documents: false, coas: !filters.projectId };
  if (filters.category) return { documents: true, coas: false };
  // COAs belong to the company-wide materials catalog, not a project.
  return { documents: true, coas: !filters.projectId };
}

/** Builds the page URL for a filter set, dropping empty values. */
export function uploadsHref(filters: Partial<UploadFilters>, overrides: Record<string, string | undefined> = {}): string {
  const qs = new URLSearchParams();
  const values: Record<string, string | undefined> = {
    show: filters.show && filters.show !== "all" ? filters.show : undefined,
    category: filters.category,
    role: filters.role,
    project: filters.projectId,
    from: filters.fromText,
    to: filters.toText,
    q: filters.q,
    page: filters.page && filters.page > 1 ? String(filters.page) : undefined,
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) qs.set(key, value);
  }
  const query = qs.toString();
  return query ? `/admin/uploads?${query}` : "/admin/uploads";
}

// ---------- Merging the two lists ----------

/**
 * Merges two lists that are each already sorted newest first, and returns
 * one page of the combined list. Each input must hold at least
 * page * pageSize rows (or all of its rows) for the page to be right.
 */
export function mergeNewestFirst<T extends { uploadedAt: Date }>(a: T[], b: T[], page: number, pageSize: number): T[] {
  const merged: T[] = [];
  let i = 0;
  let j = 0;
  const want = page * pageSize;
  while (merged.length < want) {
    const x = a[i];
    const y = b[j];
    if (x === undefined && y === undefined) break;
    if (y === undefined || (x !== undefined && x.uploadedAt.getTime() >= y.uploadedAt.getTime())) {
      merged.push(x as T);
      i++;
    } else {
      merged.push(y);
      j++;
    }
  }
  return merged.slice((page - 1) * pageSize, want);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function uploadFileUrl(kind: UploadKind, id: string, download = false): string {
  return `/api/admin/uploads/${kind}/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;
}
