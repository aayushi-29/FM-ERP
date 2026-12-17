import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { requireUserOrRedirect, assertProjectAccessOrRedirect } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { Shell } from "@/app/components/shell";
import { StatusBadge } from "@/app/components/status-badge";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDate } from "@/lib/ui/format";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  const formulation = await prisma.formulation.findUnique({ where: { id: params.id }, select: { name: true } });
  return { title: formulation?.name ?? "Formulation" };
}

export default async function FormulationDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUserOrRedirect();
  if (user.role === "CLIENT") redirect("/forbidden");

  const formulation = await prisma.formulation.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      name: true,
      product: { select: { id: true, name: true, projectId: true } },
      versions: {
        select: { id: true, versionNumber: true, status: true, createdAt: true, decidedAt: true },
        orderBy: { versionNumber: "desc" },
      },
    },
  });
  if (!formulation) notFound();

  await assertProjectAccessOrRedirect(user, formulation.product.projectId);

  return (
    <Shell user={user}>
      <Breadcrumbs
        items={[
          { label: "Projects", href: "/projects" },
          { label: formulation.product.name, href: `/products/${formulation.product.id}` },
          { label: formulation.name },
        ]}
      />
      <div className="fm-page-head">
        <h1>{formulation.name}</h1>
        <p>
          {formulation.versions.length} {formulation.versions.length === 1 ? "version" : "versions"} of this recipe
        </p>
      </div>

      {formulation.versions.length === 0 ? (
        <p className="fm-empty">No versions yet.</p>
      ) : (
        <section className="fm-table-card">
          <h3>Versions</h3>
          <div className="fm-table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Created</th>
                  <th scope="col">Decided</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {formulation.versions.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Link href={`/formulation-versions/${v.id}`} className="fm-strong-link">
                        v{v.versionNumber}
                      </Link>
                    </td>
                    <td>{formatDate(v.createdAt)}</td>
                    <td>{formatDate(v.decidedAt)}</td>
                    <td>
                      <StatusBadge status={v.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </Shell>
  );
}
