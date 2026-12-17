import { describe, it, expect } from "vitest";
import {
  isImageFileName,
  sniffImageMime,
  parseUploadFilters,
  parseIndiaDay,
  sourcesFor,
  mergeNewestFirst,
  uploadsHref,
  isUploadKind,
} from "@/lib/admin/uploads";

// Rules behind the Admin Uploads page (lib/admin/uploads.ts).

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const PDF = new TextEncoder().encode("%PDF-1.7 ...");
const HTML = new TextEncoder().encode("<html><script>alert(1)</script>");

describe("telling photos from files", () => {
  it("treats png, jpg, jpeg and webp names as photos, any case", () => {
    expect(isImageFileName("trial-3.PNG")).toBe(true);
    expect(isImageFileName("coa.jpeg")).toBe(true);
    expect(isImageFileName("coa.JPG")).toBe(true);
    expect(isImageFileName("shot.webp")).toBe(true);
    expect(isImageFileName("spec.pdf")).toBe(false);
    expect(isImageFileName("png")).toBe(false);
    expect(isImageFileName("costing.xlsx")).toBe(false);
  });

  it("only calls bytes an image when the file really is one", () => {
    expect(sniffImageMime(PNG)).toBe("image/png");
    expect(sniffImageMime(JPEG)).toBe("image/jpeg");
    expect(sniffImageMime(WEBP)).toBe("image/webp");
    expect(sniffImageMime(PDF)).toBeNull();
    // An HTML page renamed to photo.png must never be served inline.
    expect(sniffImageMime(HTML)).toBeNull();
    expect(sniffImageMime(new Uint8Array())).toBeNull();
  });

  it("knows the two upload kinds and nothing else", () => {
    expect(isUploadKind("document")).toBe(true);
    expect(isUploadKind("coa")).toBe(true);
    expect(isUploadKind("user")).toBe(false);
    expect(isUploadKind(undefined)).toBe(false);
  });
});

describe("parseUploadFilters", () => {
  it("defaults to everything, page 1", () => {
    expect(parseUploadFilters({})).toMatchObject({ show: "all", page: 1 });
  });

  it("keeps valid values and drops unknown ones", () => {
    const f = parseUploadFilters({
      show: "photos",
      category: "TRIAL_RECORD",
      role: "NPD_EXECUTIVE",
      project: "cmabc12345xyz",
      q: "  mango  ",
      page: "3",
    });
    expect(f).toMatchObject({
      show: "photos",
      category: "TRIAL_RECORD",
      role: "NPD_EXECUTIVE",
      projectId: "cmabc12345xyz",
      q: "mango",
      page: 3,
    });

    const bad = parseUploadFilters({ show: "videos", category: "SECRET", role: "ROOT", project: "../x", page: "-2" });
    expect(bad.show).toBe("all");
    expect(bad.category).toBeUndefined();
    expect(bad.role).toBeUndefined();
    expect(bad.projectId).toBeUndefined();
    expect(bad.page).toBe(1);
  });

  it("reads dates as whole days in India time, the end day included", () => {
    const f = parseUploadFilters({ from: "2026-12-01", to: "2026-12-17" });
    expect(f.from?.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(f.toExclusive?.toISOString()).toBe("2026-12-17T18:30:00.000Z");
    expect(f.fromText).toBe("2026-12-01");
  });

  it("swaps a reversed date range and ignores impossible dates", () => {
    const f = parseUploadFilters({ from: "2026-12-17", to: "2026-12-01" });
    expect(f.fromText).toBe("2026-12-01");
    expect(f.toText).toBe("2026-12-17");
    expect(parseIndiaDay("2026-02-31")).toBeUndefined();
    expect(parseIndiaDay("17/12/2026")).toBeUndefined();
  });
});

describe("sourcesFor", () => {
  it("looks in both stores by default", () => {
    expect(sourcesFor({})).toEqual({ documents: true, coas: true });
  });
  it("COA category means materials only, a document category means documents only", () => {
    expect(sourcesFor({ category: "COA" })).toEqual({ documents: false, coas: true });
    expect(sourcesFor({ category: "CONTRACT" })).toEqual({ documents: true, coas: false });
  });
  it("a project filter leaves out COAs, which belong to no project", () => {
    expect(sourcesFor({ projectId: "p1" })).toEqual({ documents: true, coas: false });
    expect(sourcesFor({ projectId: "p1", category: "COA" })).toEqual({ documents: false, coas: false });
  });
});

describe("mergeNewestFirst", () => {
  const at = (iso: string, id: string) => ({ id, uploadedAt: new Date(iso) });
  const docs = [at("2026-12-17T10:00:00Z", "d1"), at("2026-12-15T10:00:00Z", "d2"), at("2026-12-10T10:00:00Z", "d3")];
  const coas = [at("2026-12-16T10:00:00Z", "c1"), at("2026-12-11T10:00:00Z", "c2")];

  it("interleaves the two lists by upload time", () => {
    expect(mergeNewestFirst(docs, coas, 1, 10).map((x) => x.id)).toEqual(["d1", "c1", "d2", "c2", "d3"]);
  });
  it("returns the right page", () => {
    expect(mergeNewestFirst(docs, coas, 1, 2).map((x) => x.id)).toEqual(["d1", "c1"]);
    expect(mergeNewestFirst(docs, coas, 2, 2).map((x) => x.id)).toEqual(["d2", "c2"]);
    expect(mergeNewestFirst(docs, coas, 3, 2).map((x) => x.id)).toEqual(["d3"]);
    expect(mergeNewestFirst([], [], 1, 2)).toEqual([]);
  });
});

describe("uploadsHref", () => {
  it("keeps the filters and drops empty ones", () => {
    const f = parseUploadFilters({ show: "files", role: "PROJECT_LEAD", from: "2026-12-01" });
    expect(uploadsHref(f, { page: "2" })).toBe("/admin/uploads?show=files&role=PROJECT_LEAD&from=2026-12-01&page=2");
    expect(uploadsHref(parseUploadFilters({}))).toBe("/admin/uploads");
  });
});
