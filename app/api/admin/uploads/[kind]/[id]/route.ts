import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/rbac";
import { storage } from "@/lib/storage";
import { logAudit } from "@/lib/audit";
import { errorResponse } from "@/lib/api/respond";
import { attachmentDisposition } from "@/lib/http/content-disposition";
import { isUploadKind, sniffImageMime } from "@/lib/admin/uploads";

// 17 Dec 2026: serves the files listed on the Admin Uploads page
// (app/admin/uploads). Admin only, checked here on every request; no other
// role gets anything new from this route. The existing per-project and
// per-material download routes keep their own rules unchanged.
//
// Two modes:
//  - default: a real png/jpeg/webp image (checked from its first bytes,
//    never from the file name) is sent inline so the page can show a
//    thumbnail and a full-size preview. Anything else is sent as a
//    download. Previews aren't written to the audit log one by one (a page
//    of thumbnails would add dozens of rows per visit).
//  - ?download=1: always a download, and audited exactly like the existing
//    download routes.
export async function GET(request: Request, props: { params: Promise<{ kind: string; id: string }> }) {
  const params = await props.params;
  try {
    const user = await requireRole(["ADMIN"]);

    if (!isUploadKind(params.kind)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const file =
      params.kind === "document"
        ? await prisma.documentVersion.findUnique({
            where: { id: params.id },
            select: { id: true, storageKey: true, fileName: true, fileSizeBytes: true },
          })
        : await prisma.rawMaterialAttachment.findUnique({
            where: { id: params.id },
            select: { id: true, storageKey: true, fileName: true, fileSizeBytes: true },
          });
    if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // A record whose bytes are gone (e.g. uploaded with the old local-disk
    // driver before Dec 11) shows as a broken file, not a server error.
    const bytes = await storage.read(file.storageKey).catch(() => null);
    if (!bytes) return NextResponse.json({ error: "File is missing" }, { status: 404 });
    const wantsDownload = new URL(request.url).searchParams.get("download") === "1";
    const imageMime = wantsDownload ? null : sniffImageMime(bytes);

    const headers: Record<string, string> = {
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, no-store",
      // The response is a bare file: it may run nothing and embed nothing.
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    };

    if (imageMime) {
      headers["Content-Type"] = imageMime;
      headers["Content-Disposition"] = attachmentDisposition(file.fileName).replace(/^attachment/, "inline");
      return new NextResponse(bytes, { status: 200, headers });
    }

    await logAudit({
      actorId: user.id,
      action: params.kind === "document" ? "document_version.downloaded" : "raw_material_attachment.downloaded",
      targetType: params.kind === "document" ? "DocumentVersion" : "RawMaterialAttachment",
      targetId: file.id,
      after: { fileName: file.fileName, via: "admin_uploads" },
    });

    headers["Content-Type"] = "application/octet-stream";
    headers["Content-Disposition"] = attachmentDisposition(file.fileName);
    return new NextResponse(bytes, { status: 200, headers });
  } catch (err) {
    return errorResponse(err);
  }
}
