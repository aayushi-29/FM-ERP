import { notFound } from "next/navigation";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { canUploadType, canManageVisibility } from "@/lib/documents/scope";
import { UploadDocumentForm } from "./upload-document-form";
import { DocumentRow } from "./document-row";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import type { Metadata } from "next";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const project = await prisma.project.findUnique({ where: { id: params.id }, select: { name: true } });
  return { title: project ? `Documents — ${project.name}` : "Documents" };
}

export default async function DocumentsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  await assertProjectAccessOrRedirect(user, params.id);

  const project = await prisma.project.findUnique({ where: { id: params.id }, select: { id: true, name: true } });
  if (!project) notFound();

  const documents = await prisma.document.findMany({
    where: {
      projectId: params.id,
      visibility: user.role === "CLIENT" ? "CLIENT_VISIBLE" : undefined,
    },
    select: {
      id: true,
      type: true,
      visibility: true,
      createdAt: true,
      uploadedBy: { select: { name: true } },
      versions: {
        select: { id: true, versionNumber: true, fileName: true, fileSizeBytes: true, uploadedAt: true },
        orderBy: { versionNumber: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const uploadableTypes = (["CONTRACT", "TECHNICAL_SPEC", "FORMULATION_SUMMARY", "TRIAL_RECORD", "COMMERCIAL", "OTHER"] as const)
    .filter((t) => canUploadType(user.role, t));
  const canManage = canManageVisibility(user.role);

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: "Projects", href: "/projects" },
          { label: project.name, href: `/projects/${project.id}` },
          { label: "Documents" },
        ]}
      />
      <div className="fm-page-head">
        <h1>Documents</h1>
        <p>
          {user.role === "CLIENT"
            ? "Files approved for your organization."
            : "Contracts, specs, trial records and other files for this project, with every version kept."}
        </p>
      </div>

      {documents.length === 0 ? (
        <p className="fm-empty">No documents yet.</p>
      ) : (
        <ul className="glass glass-sm fm-section fm-doc-list">
          {documents.map((doc) => (
            <DocumentRow
              key={doc.id}
              document={{
                id: doc.id,
                type: doc.type,
                visibility: doc.visibility,
                uploadedByName: doc.uploadedBy.name,
                versions: doc.versions.map((v) => ({
                  id: v.id,
                  versionNumber: v.versionNumber,
                  fileName: v.fileName,
                  fileSizeBytes: v.fileSizeBytes,
                  uploadedAt: v.uploadedAt.toISOString(),
                })),
              }}
              canManage={canManage}
              canUploadVersion={canUploadType(user.role, doc.type) && !(user.role === "CLIENT" && doc.visibility !== "CLIENT_VISIBLE")}
            />
          ))}
        </ul>
      )}

      {uploadableTypes.length > 0 ? (
        <section className="glass glass-sm fm-section fm-section-spaced fm-narrow">
          <h3>Upload a document</h3>
          <UploadDocumentForm projectId={project.id} allowedTypes={uploadableTypes} canSetVisibility={canManage} />
        </section>
      ) : null}
    </Shell>
  );
}
