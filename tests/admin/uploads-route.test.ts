import { describe, it, expect, vi, beforeEach } from "vitest";

// The file route behind the Admin Uploads page
// (app/api/admin/uploads/[kind]/[id]/route.ts): Admin only, images inline
// only when the bytes really are an image, downloads audited.

let currentUser: { id: string; role: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => currentUser }));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>");

const files: Record<string, Buffer> = { "k-photo": PNG, "k-fake": HTML, "k-coa": PNG };
vi.mock("@/lib/storage", () => ({
  storage: { read: async (key: string) => files[key], save: async () => {} },
}));

const versions: Record<string, { id: string; storageKey: string; fileName: string; fileSizeBytes: number }> = {
  v1: { id: "v1", storageKey: "k-photo", fileName: "trial photo.png", fileSizeBytes: PNG.length },
  v2: { id: "v2", storageKey: "k-fake", fileName: "looks-like.png", fileSizeBytes: HTML.length },
};
const coas: Record<string, { id: string; storageKey: string; fileName: string; fileSizeBytes: number }> = {
  c1: { id: "c1", storageKey: "k-coa", fileName: "coa.png", fileSizeBytes: PNG.length },
};
const auditCreate = vi.fn(async () => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    documentVersion: { findUnique: async ({ where }: { where: { id: string } }) => versions[where.id] ?? null },
    rawMaterialAttachment: { findUnique: async ({ where }: { where: { id: string } }) => coas[where.id] ?? null },
    auditLog: { create: (...args: unknown[]) => auditCreate(...(args as [])) },
  },
}));

const { GET } = await import("@/app/api/admin/uploads/[kind]/[id]/route");

function call(kind: string, id: string, query = "") {
  return GET(new Request(`http://localhost/api/admin/uploads/${kind}/${id}${query}`), { params: Promise.resolve({ kind, id }) });
}

describe("GET /api/admin/uploads/[kind]/[id]", () => {
  beforeEach(() => {
    auditCreate.mockClear();
    currentUser = { id: "admin-1", role: "ADMIN" };
  });

  it("asks a signed-out visitor to sign in", async () => {
    currentUser = null;
    expect((await call("document", "v1")).status).toBe(401);
  });

  it.each(["PROJECT_LEAD", "NPD_EXECUTIVE", "CLIENT"])("refuses %s, even for a file they could reach elsewhere", async (role) => {
    currentUser = { id: "u-1", role };
    expect((await call("document", "v1")).status).toBe(403);
    expect((await call("coa", "c1", "?download=1")).status).toBe(403);
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it("shows a real image inline to an Admin, without an audit row per view", async () => {
    const res = await call("document", "v1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG);
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it("never serves a fake image inline: it becomes an audited download", async () => {
    const res = await call("document", "v2");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(auditCreate).toHaveBeenCalledTimes(1);
  });

  it("downloads on ?download=1 and writes the audit row", async () => {
    const res = await call("coa", "c1", "?download=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: "admin-1",
          action: "raw_material_attachment.downloaded",
          targetType: "RawMaterialAttachment",
          targetId: "c1",
        }),
      })
    );
  });

  it("returns 404 for an unknown kind or id", async () => {
    expect((await call("user", "v1")).status).toBe(404);
    expect((await call("document", "nope")).status).toBe(404);
    expect((await call("coa", "v1")).status).toBe(404);
  });
});

describe("missing file bytes", () => {
  it("returns 404 instead of a server error", async () => {
    currentUser = { id: "admin-1", role: "ADMIN" };
    versions.v9 = { id: "v9", storageKey: "k-missing", fileName: "gone.png", fileSizeBytes: 1 };
    expect((await call("document", "v9")).status).toBe(404);
  });
});
