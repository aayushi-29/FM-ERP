import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isExecutionUnlocked } from "@/lib/projects/execution-gate";
import { NewProductForm } from "./new-product-form";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDate } from "@/lib/ui/format";
import type { Metadata } from "next";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const project = await prisma.project.findUnique({ where: { id: params.id }, select: { name: true } });
  return { title: project ? `Products — ${project.name}` : "Products" };
}

// Client is excluded from this page entirely (baseline §4: Products/
// Formulations have no Client row at all — their only NPD visibility is a
// single approved formulation version's summary, reached via a link shared
// elsewhere, not this listing).
export default async function ProductsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (user.role === "CLIENT") redirect("/forbidden");
  await assertProjectAccessOrRedirect(user, params.id);

  const project = await prisma.project.findUnique({
    where: { id: params.id },
    select: { id: true, name: true },
  });
  if (!project) notFound();

  const products = await prisma.product.findMany({
    where: { projectId: params.id },
    select: { id: true, name: true, createdAt: true, _count: { select: { formulations: true } } },
    orderBy: { createdAt: "desc" },
  });

  const executionUnlocked = await isExecutionUnlocked(params.id);
  const canCreate = (user.role === "ADMIN" || user.role === "NPD_EXECUTIVE") && executionUnlocked;

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: "Projects", href: "/projects" },
          { label: project.name, href: `/projects/${project.id}` },
          { label: "Products" },
        ]}
      />
      <div className="fm-page-head">
        <h1>Products</h1>
        <p>Products being developed for {project.name}, each with its own formulations.</p>
      </div>
      {!executionUnlocked && (user.role === "ADMIN" || user.role === "NPD_EXECUTIVE") ? (
        <p className="fm-form-error fm-note">
          Locked: the 60% advance payment hasn&apos;t been verified yet, so nothing can start on this project: no new
          products, formulations, or ingredient lines.
        </p>
      ) : null}

      {products.length === 0 ? (
        <p className="fm-empty">No products yet.</p>
      ) : (
        <div className="fm-section-grid">
          {products.map((p) => (
            <Link key={p.id} href={`/products/${p.id}`} className="glass glass-sm glass-card fm-entity-card">
              <div className="fm-entity-card-head">
                <div>
                  <h3>{p.name}</h3>
                  <p className="fm-li-meta">Added {formatDate(p.createdAt)}</p>
                </div>
              </div>
              <div className="fm-entity-card-stats">
                <div className="fm-entity-card-stat">
                  <span className="fm-entity-card-stat-value">{p._count.formulations}</span>
                  <span className="fm-entity-card-stat-label">Formulations</span>
                </div>
              </div>
              <span className="fm-entity-card-cta">Open →</span>
            </Link>
          ))}
        </div>
      )}

      {canCreate ? (
        <section className="glass glass-sm fm-section fm-section-spaced fm-narrow">
          <h3>Add a product</h3>
          <NewProductForm projectId={project.id} />
        </section>
      ) : null}
    </Shell>
  );
}
