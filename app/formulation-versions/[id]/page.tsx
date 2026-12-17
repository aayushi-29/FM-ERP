import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { getProjectIdForFormulationVersion, CLIENT_SAFE_VERSION_SELECT } from "@/lib/npd/scope";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const version = await prisma.formulationVersion.findUnique({
    where: { id: params.id },
    select: { versionNumber: true, formulation: { select: { name: true } } },
  });
  return { title: version ? `v${version.versionNumber} — ${version.formulation.name}` : "Formulation Version" };
}
import { isExecutionUnlocked } from "@/lib/projects/execution-gate";
import { canReadInventory } from "@/lib/inventory/scope";
import { IngredientLines } from "./ingredient-lines";
import { TrialsSection } from "./trials-section";
import { VersionActions } from "./version-actions";
import { RevisionRequestsSection } from "./revision-requests-section";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { StatusBadge } from "@/app/components/status-badge";
import { formatDate, statusLabel } from "@/lib/ui/format";

export default async function FormulationVersionPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();

  const projectId = await getProjectIdForFormulationVersion(params.id);
  if (!projectId) notFound();
  await assertProjectAccessOrRedirect(user, projectId);

  if (user.role === "CLIENT") {
    // "Approved summary only" — both a reduced field set and gated on
    // status, mirroring the API route's CLIENT branch exactly.
    const version = await prisma.formulationVersion.findUnique({
      where: { id: params.id, status: "APPROVED" },
      select: CLIENT_SAFE_VERSION_SELECT,
    });
    if (!version) notFound();

    const revisionRequests = await prisma.revisionRequest.findMany({
      where: { formulationVersionId: params.id },
      select: {
        id: true,
        notes: true,
        status: true,
        createdAt: true,
        addressedAt: true,
        requestedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return (
      <Shell user={user}>
        <Breadcrumbs items={[{ label: "Portal", href: "/portal" }, { label: `${version.formulation.name} v${version.versionNumber}` }]} />
        <div className="fm-page-head fm-page-head-row">
          <div>
            <h1>
              {version.formulation.product.name}: {version.formulation.name}
            </h1>
            <p>
              Version {version.versionNumber}
              {version.decidedAt ? `, approved on ${formatDate(version.decidedAt)}` : ""}
            </p>
          </div>
          <StatusBadge status="APPROVED" />
        </div>

        <section className="glass glass-sm fm-section">
          <h3>Rework requests</h3>
          <RevisionRequestsSection
          versionId={version.id}
          revisionRequests={revisionRequests.map((r) => ({
            id: r.id,
            notes: r.notes,
            status: r.status,
            createdAt: r.createdAt.toISOString(),
            addressedAt: r.addressedAt ? r.addressedAt.toISOString() : null,
            requestedBy: r.requestedBy,
          }))}
          canFile
          />
        </section>
      </Shell>
    );
  }

  const version = await prisma.formulationVersion.findUnique({
    where: { id: params.id },
    include: {
      formulation: { select: { id: true, name: true, product: { select: { id: true, name: true } } } },
      author: { select: { id: true, name: true } },
      ingredientLines: { orderBy: { materialName: "asc" } },
      trials: {
        select: {
          id: true,
          status: true,
          parameters: true,
          results: true,
          conductedById: true,
          conductedAt: true,
          attachments: { select: { id: true, document: { select: { id: true, type: true } } } },
        },
        orderBy: { conductedAt: "desc" },
      },
      approvals: { include: { approver: { select: { id: true, name: true } } }, orderBy: { decidedAt: "desc" } },
      nextVersions: { select: { id: true } },
      revisionRequests: {
        select: {
          id: true,
          notes: true,
          status: true,
          createdAt: true,
          addressedAt: true,
          requestedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!version) notFound();

  const openRevisionRequest = version.revisionRequests.find((r) => r.status === "OPEN") ?? null;

  // Project documents available to attach to a trial — only the id/type
  // (enough to label a dropdown option and link to the full document
  // page), not the full Documents-module query.
  const projectDocuments = await prisma.document.findMany({
    where: { projectId },
    select: { id: true, type: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  // "Research -> identify ingredients -> ingredients selection" — the
  // catalog an ingredient line is picked from (lib/inventory/scope.ts's
  // canReadInventory governs the /raw-materials page too; NPD Executive,
  // who actually edits ingredient lines, always passes this check).
  // 29 Oct 2026 (fourth pass): materials-approval workflow — a material an
  // NPD Executive submitted can't be picked here until a Project Lead or
  // Admin approves it (enforced again, server-side, in the ingredient-lines
  // POST route — this filter is what keeps it out of the dropdown at all).
  const rawMaterials = canReadInventory(user.role)
    ? await prisma.rawMaterial.findMany({
        where: { approvalStatus: "APPROVED" },
        select: { id: true, name: true, defaultUnit: true, supplier: { select: { name: true } } },
        orderBy: { name: "asc" },
      })
    : [];

  const canEditDraft = user.role === "ADMIN" || user.role === "NPD_EXECUTIVE";
  const canDecide = user.role === "ADMIN" || user.role === "PROJECT_LEAD";
  const canRevise = canEditDraft && version.nextVersions.length === 0;
  const executionUnlocked = await isExecutionUnlocked(projectId);
  const linesEditable = canEditDraft && version.status === "DRAFT" && executionUnlocked;
  const trialsCreatable = canEditDraft && executionUnlocked; // scope narrows per-trial to the conductor

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: version.formulation.product.name, href: `/products/${version.formulation.product.id}` },
          { label: version.formulation.name, href: `/formulations/${version.formulation.id}` },
          { label: `Version ${version.versionNumber}` },
        ]}
      />
      <div className="fm-page-head fm-page-head-row">
        <div>
          <h1>
            {version.formulation.name} · v{version.versionNumber}
          </h1>
          <p>
            Drafted by {version.author.name}
            {version.submittedAt ? ` · submitted ${formatDate(version.submittedAt)}` : ""}
            {version.decidedAt ? ` · decided ${formatDate(version.decidedAt)}` : ""}
          </p>
        </div>
        <StatusBadge status={version.status} />
      </div>

      {version.processNotes ? (
        <section className="glass glass-sm fm-section fm-section-spaced">
          <h3>Process notes</h3>
          <p className="fm-prewrap">{version.processNotes}</p>
        </section>
      ) : null}

      <section className="glass glass-sm fm-section fm-section-spaced">
      <h3>Actions</h3>
      <VersionActions
        versionId={version.id}
        status={version.status}
        canEdit={canEditDraft}
        canDecide={canDecide}
        canRevise={canRevise}
        openRevisionRequestId={openRevisionRequest?.id ?? null}
      />
      </section>

      {version.approvals.length > 0 ? (
        <section className="glass glass-sm fm-section fm-section-spaced">
          <h3>Decision history</h3>
          <ul>
            {version.approvals.map((a) => (
              <li key={a.id}>
                {statusLabel(a.decision)} by {a.approver.name} on {formatDate(a.decidedAt)}
                {a.comment ? ` — "${a.comment}"` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {version.revisionRequests.length > 0 ? (
        <section className="glass glass-sm fm-section fm-section-spaced">
          <h3>Rework requests</h3>
          <RevisionRequestsSection
            versionId={version.id}
            revisionRequests={version.revisionRequests.map((r) => ({
              id: r.id,
              notes: r.notes,
              status: r.status,
              createdAt: r.createdAt.toISOString(),
              addressedAt: r.addressedAt ? r.addressedAt.toISOString() : null,
              requestedBy: r.requestedBy,
            }))}
            canFile={false}
          />
        </section>
      ) : null}

      <section className="fm-table-card fm-section-spaced">
      <h3>Ingredient lines</h3>
      {canEditDraft && version.status === "DRAFT" && !executionUnlocked ? (
        <p className="fm-form-error">
          Locked: the 60% advance payment hasn&apos;t been verified yet, so ingredient lines
          can&apos;t be edited on this project.
        </p>
      ) : null}
      <IngredientLines
        versionId={version.id}
        // Prisma's Decimal is a class instance, not a plain serializable
        // value — it can't cross the server/client component boundary, so
        // it's stringified here before handing lines to the client form.
        lines={version.ingredientLines.map((line) => ({
          id: line.id,
          materialName: line.materialName,
          rawMaterialId: line.rawMaterialId,
          quantity: line.quantity.toString(),
          unit: line.unit,
          percentage: line.percentage ? line.percentage.toString() : null,
          technicalNotes: line.technicalNotes,
        }))}
        editable={linesEditable}
        rawMaterials={rawMaterials.map((m) => ({
          id: m.id,
          name: m.name,
          defaultUnit: m.defaultUnit,
          supplierName: m.supplier?.name ?? null,
        }))}
      />
      </section>

      <section className="glass glass-sm fm-section fm-section-spaced">
      <h3>Trials</h3>
      {canEditDraft && !executionUnlocked ? (
        <p className="fm-form-error">
          Locked: the 60% advance payment hasn&apos;t been verified yet, so new trials can&apos;t
          be logged on this project.
        </p>
      ) : null}
      <TrialsSection
        versionId={version.id}
        trials={version.trials.map((t) => ({
          id: t.id,
          status: t.status,
          parameters: t.parameters,
          results: t.results,
          conductedById: t.conductedById,
          conductedAt: t.conductedAt.toISOString(),
          attachments: t.attachments,
        }))}
        canCreate={trialsCreatable}
        currentUserId={user.id}
        projectDocuments={projectDocuments.map((d) => ({ id: d.id, type: d.type, createdAt: d.createdAt.toISOString() }))}
      />
      </section>
    </Shell>
  );
}
