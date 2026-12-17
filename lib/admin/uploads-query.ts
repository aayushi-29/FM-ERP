import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  IMAGE_EXTENSIONS,
  PAGE_SIZE,
  isImageFileName,
  mergeNewestFirst,
  sourcesFor,
  uploadFileUrl,
  type UploadFilters,
  type UploadKind,
} from "@/lib/admin/uploads";

// 17 Dec 2026: reads for the Admin "Uploads" page. Callers must already
// have checked that the user is an Admin (requireRoleOrRedirect(["ADMIN"])):
// nothing here is scoped to a project or role, by design.

export type UploadLink = { label: string; href: string };

export type UploadItem = {
  kind: UploadKind;
  id: string;
  fileName: string;
  fileSizeBytes: number;
  uploadedAt: Date;
  isImage: boolean;
  uploader: { id: string; name: string; role: Role } | null;
  /** "Technical spec", "COA", plus "v2" when a document has versions. */
  category: string;
  versionNumber?: number;
  internalOnly?: boolean;
  belongsTo: UploadLink[];
  viewUrl: string;
  downloadUrl: string;
};

const imageNameFilter = IMAGE_EXTENSIONS.map((ext) => ({ fileName: { endsWith: ext, mode: "insensitive" as const } }));

function dateFilter(filters: UploadFilters) {
  if (!filters.from && !filters.toExclusive) return undefined;
  return { ...(filters.from ? { gte: filters.from } : {}), ...(filters.toExclusive ? { lt: filters.toExclusive } : {}) };
}

function showFilter(filters: UploadFilters) {
  if (filters.show === "photos") return { OR: imageNameFilter };
  if (filters.show === "files") return { NOT: { OR: imageNameFilter } };
  return {};
}

export function documentVersionWhere(filters: UploadFilters): Prisma.DocumentVersionWhereInput {
  const and: Prisma.DocumentVersionWhereInput[] = [showFilter(filters)];
  const uploadedAt = dateFilter(filters);
  if (uploadedAt) and.push({ uploadedAt });
  if (filters.category && filters.category !== "COA") and.push({ document: { type: filters.category } });
  if (filters.projectId) and.push({ document: { projectId: filters.projectId } });
  if (filters.role) {
    // A version's own uploader, or (rows from before that column) the
    // document's creator.
    and.push({
      OR: [
        { uploadedBy: { role: filters.role } },
        { uploadedById: null, document: { uploadedBy: { role: filters.role } } },
      ],
    });
  }
  if (filters.q) {
    and.push({
      OR: [
        { fileName: { contains: filters.q, mode: "insensitive" } },
        { document: { project: { name: { contains: filters.q, mode: "insensitive" } } } },
        { document: { project: { clientOrg: { name: { contains: filters.q, mode: "insensitive" } } } } },
      ],
    });
  }
  return { AND: and };
}

export function coaWhere(filters: UploadFilters): Prisma.RawMaterialAttachmentWhereInput {
  const and: Prisma.RawMaterialAttachmentWhereInput[] = [showFilter(filters)];
  const uploadedAt = dateFilter(filters);
  if (uploadedAt) and.push({ uploadedAt });
  if (filters.role) and.push({ uploadedBy: { role: filters.role } });
  if (filters.q) {
    and.push({
      OR: [
        { fileName: { contains: filters.q, mode: "insensitive" } },
        { rawMaterial: { name: { contains: filters.q, mode: "insensitive" } } },
      ],
    });
  }
  return { AND: and };
}

const CATEGORY_LABEL: Record<string, string> = {
  CONTRACT: "Contract",
  TECHNICAL_SPEC: "Technical spec",
  FORMULATION_SUMMARY: "Formulation summary",
  TRIAL_RECORD: "Trial record",
  COMMERCIAL: "Commercial",
  OTHER: "Other",
  COA: "Ingredient COA",
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABEL[category] ?? category;
}

const userSelect = { select: { id: true, name: true, role: true } } as const;

export async function listUploads(filters: UploadFilters): Promise<{
  items: UploadItem[];
  total: number;
  totalPages: number;
  page: number;
}> {
  const sources = sourcesFor(filters);
  const take = filters.page * PAGE_SIZE;
  const docWhere = documentVersionWhere(filters);
  const coaFilter = coaWhere(filters);

  const [versions, versionCount, coas, coaCount] = await Promise.all([
    sources.documents
      ? prisma.documentVersion.findMany({
          where: docWhere,
          orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
          take,
          select: {
            id: true,
            versionNumber: true,
            fileName: true,
            fileSizeBytes: true,
            uploadedAt: true,
            uploadedBy: userSelect,
            document: {
              select: {
                id: true,
                type: true,
                visibility: true,
                uploadedBy: userSelect,
                project: { select: { id: true, name: true, clientOrg: { select: { name: true } } } },
                trialAttachments: {
                  select: {
                    trial: {
                      select: {
                        id: true,
                        formulationVersion: {
                          select: {
                            id: true,
                            versionNumber: true,
                            formulation: { select: { name: true, product: { select: { id: true, name: true } } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    sources.documents ? prisma.documentVersion.count({ where: docWhere }) : Promise.resolve(0),
    sources.coas
      ? prisma.rawMaterialAttachment.findMany({
          where: coaFilter,
          orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
          take,
          select: {
            id: true,
            fileName: true,
            fileSizeBytes: true,
            uploadedAt: true,
            uploadedBy: userSelect,
            rawMaterial: { select: { id: true, name: true, supplier: { select: { name: true } } } },
          },
        })
      : Promise.resolve([]),
    sources.coas ? prisma.rawMaterialAttachment.count({ where: coaFilter }) : Promise.resolve(0),
  ]);

  const docItems: UploadItem[] = versions.map((v) => {
    const project = v.document.project;
    const belongsTo: UploadLink[] = [
      { label: `${project.name} (${project.clientOrg.name})`, href: `/projects/${project.id}/documents` },
    ];
    for (const a of v.document.trialAttachments) {
      const fv = a.trial.formulationVersion;
      belongsTo.push({
        label: `Trial on ${fv.formulation.product.name}, ${fv.formulation.name} v${fv.versionNumber}`,
        href: `/formulation-versions/${fv.id}`,
      });
    }
    return {
      kind: "document",
      id: v.id,
      fileName: v.fileName,
      fileSizeBytes: v.fileSizeBytes,
      uploadedAt: v.uploadedAt,
      isImage: isImageFileName(v.fileName),
      uploader: v.uploadedBy ?? v.document.uploadedBy,
      category: categoryLabel(v.document.type),
      versionNumber: v.versionNumber,
      internalOnly: v.document.visibility === "INTERNAL_ONLY",
      belongsTo,
      viewUrl: uploadFileUrl("document", v.id),
      downloadUrl: uploadFileUrl("document", v.id, true),
    };
  });

  const coaItems: UploadItem[] = coas.map((c) => ({
    kind: "coa",
    id: c.id,
    fileName: c.fileName,
    fileSizeBytes: c.fileSizeBytes,
    uploadedAt: c.uploadedAt,
    isImage: isImageFileName(c.fileName),
    uploader: c.uploadedBy,
    category: categoryLabel("COA"),
    belongsTo: [
      {
        label: `Material: ${c.rawMaterial.name}${c.rawMaterial.supplier ? ` (${c.rawMaterial.supplier.name})` : ""}`,
        href: `/raw-materials#material-${c.rawMaterial.id}`,
      },
    ],
    viewUrl: uploadFileUrl("coa", c.id),
    downloadUrl: uploadFileUrl("coa", c.id, true),
  }));

  const total = versionCount + coaCount;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(filters.page, totalPages);
  // A page number past the end shows the last page rather than nothing.
  const items =
    page === filters.page
      ? mergeNewestFirst(docItems, coaItems, page, PAGE_SIZE)
      : (await listUploads({ ...filters, page })).items;

  return { items, total, totalPages, page };
}

/** Counts for the tiles at the top of the page (ignores the filters). */
export async function uploadTotals() {
  const photoDocs = { OR: imageNameFilter };
  const [docs, docPhotos, coas, coaPhotos] = await Promise.all([
    prisma.documentVersion.count(),
    prisma.documentVersion.count({ where: photoDocs }),
    prisma.rawMaterialAttachment.count(),
    prisma.rawMaterialAttachment.count({ where: photoDocs }),
  ]);
  return { all: docs + coas, photos: docPhotos + coaPhotos, files: docs + coas - docPhotos - coaPhotos, coas };
}

/** Projects that have at least one upload, for the project filter. */
export async function projectsWithUploads() {
  return prisma.project.findMany({
    where: { documents: { some: {} } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}
