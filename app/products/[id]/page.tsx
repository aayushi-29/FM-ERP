import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { isExecutionUnlocked } from "@/lib/projects/execution-gate";
import { NewFormulationForm } from "./new-formulation-form";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import type { Metadata } from "next";
import { formatDate } from "@/lib/ui/format";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const product = await prisma.product.findUnique({ where: { id: params.id }, select: { name: true } });
  return { title: product?.name ?? "Product" };
}

export default async function ProductDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (user.role === "CLIENT") redirect("/forbidden");

  const product = await prisma.product.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      name: true,
      projectId: true,
      project: { select: { name: true } },
      formulations: {
        select: {
          id: true,
          name: true,
          createdAt: true,
          versions: {
            select: { id: true, versionNumber: true, status: true },
            orderBy: { versionNumber: "desc" },
            take: 1,
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!product) notFound();

  await assertProjectAccessOrRedirect(user, product.projectId);

  const executionUnlocked = await isExecutionUnlocked(product.projectId);
  const canCreate = (user.role === "ADMIN" || user.role === "NPD_EXECUTIVE") && executionUnlocked;

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: "Projects", href: "/projects" },
          { label: product.project.name, href: `/projects/${product.projectId}` },
          { label: "Products", href: `/projects/${product.projectId}/products` },
          { label: product.name },
        ]}
      />
      <div className="fm-page-head">
        <h1>{product.name}</h1>
        <p>
          {product.formulations.length} {product.formulations.length === 1 ? "formulation" : "formulations"} in{" "}
          {product.project.name}
        </p>
      </div>
      {!executionUnlocked && (user.role === "ADMIN" || user.role === "NPD_EXECUTIVE") ? (
        <p className="fm-form-error fm-note">
          Locked: the 60% advance payment hasn&apos;t been verified yet, so no new formulations can be drafted on this
          project.
        </p>
      ) : null}

      {product.formulations.length === 0 ? (
        <p className="fm-empty">No formulations yet.</p>
      ) : (
        <div className="fm-section-grid">
          {product.formulations.map((f) => {
            const latest = f.versions[0];
            return (
              <Link key={f.id} href={`/formulations/${f.id}`} className="glass glass-sm glass-card fm-entity-card">
                <div className="fm-entity-card-head">
                  <div>
                    <h3>{f.name}</h3>
                    <p className="fm-li-meta">Started {formatDate(f.createdAt)}</p>
                  </div>
                  {latest ? <StatusBadge status={latest.status} /> : null}
                </div>
                <div className="fm-entity-card-stats">
                  <div className="fm-entity-card-stat">
                    <span className="fm-entity-card-stat-value">{latest ? `v${latest.versionNumber}` : "—"}</span>
                    <span className="fm-entity-card-stat-label">Latest version</span>
                  </div>
                </div>
                <span className="fm-entity-card-cta">Open →</span>
              </Link>
            );
          })}
        </div>
      )}

      {canCreate ? (
        <section className="glass glass-sm fm-section fm-section-spaced fm-narrow">
          <h3>Add a formulation</h3>
          <NewFormulationForm productId={product.id} />
        </section>
      ) : null}
    </Shell>
  );
}
