import Link from "next/link";
import type { Metadata } from "next";
import { requireRoleOrRedirect } from "@/lib/auth/rbac";
import { Shell } from "@/app/components/shell";
import { Breadcrumbs } from "@/app/components/breadcrumbs";
import { formatDateTime, statusLabel } from "@/lib/ui/format";
import {
  UPLOAD_CATEGORIES,
  UPLOADER_ROLES,
  formatFileSize,
  parseUploadFilters,
  uploadsHref,
} from "@/lib/admin/uploads";
import { categoryLabel, listUploads, projectsWithUploads, uploadTotals, type UploadItem } from "@/lib/admin/uploads-query";
import { PhotoGrid, type PhotoCard } from "./photo-grid";

export const metadata: Metadata = { title: "Uploads" };

// 17 Dec 2026: every photo and file anyone has uploaded, in one place, for
// Admins only. Covers project documents (all versions, including trial
// photos and records) and ingredient COA images. The role check below and
// the one in app/api/admin/uploads/[kind]/[id]/route.ts are the only gates:
// no other role can open this page or its files.
export default async function UploadsPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireRoleOrRedirect(["ADMIN"]);
  const filters = parseUploadFilters(searchParams);

  const [{ items, total, totalPages, page }, totals, projects] = await Promise.all([
    listUploads(filters),
    uploadTotals(),
    projectsWithUploads(),
  ]);

  const photos = items.filter((i) => i.isImage);
  const files = items.filter((i) => !i.isImage);
  const filtered = Boolean(
    filters.show !== "all" || filters.category || filters.role || filters.projectId || filters.fromText || filters.toText || filters.q
  );

  const photoCards: PhotoCard[] = photos.map((p) => ({
    key: `${p.kind}-${p.id}`,
    fileName: p.fileName,
    viewUrl: p.viewUrl,
    downloadUrl: p.downloadUrl,
    caption: captionFor(p),
    meta: `${p.uploader ? `${p.uploader.name} (${statusLabel(p.uploader.role)})` : "Unknown uploader"} · ${formatDateTime(p.uploadedAt)}`,
    belongsTo: p.belongsTo,
    badges: badgesFor(p),
  }));

  return (
    <Shell user={user}>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Uploads" }]} />
      <div className="fm-page-head">
        <h1>Uploads</h1>
        <p>
          Every photo and file uploaded by the team, Project Leads, NPD Executives and Admins, across all projects and
          materials. Only Admins can see this page.
        </p>
      </div>

      <div className="fm-stat-row">
        <Link href="/admin/uploads" className="glass glass-sm fm-stat fm-stat-link">
          <div className="fm-stat-value">{totals.all}</div>
          <div className="fm-stat-label">All uploads</div>
        </Link>
        <Link href="/admin/uploads?show=photos" className="glass glass-sm fm-stat fm-stat-link">
          <div className="fm-stat-value">{totals.photos}</div>
          <div className="fm-stat-label">Photos</div>
        </Link>
        <Link href="/admin/uploads?show=files" className="glass glass-sm fm-stat fm-stat-link">
          <div className="fm-stat-value">{totals.files}</div>
          <div className="fm-stat-label">Other files</div>
        </Link>
        <Link href="/admin/uploads?category=COA" className="glass glass-sm fm-stat fm-stat-link">
          <div className="fm-stat-value">{totals.coas}</div>
          <div className="fm-stat-label">Ingredient COAs</div>
        </Link>
      </div>

      <form method="get" action="/admin/uploads" className="fm-list-toolbar fm-uploads-filters glass glass-sm" role="search">
        <label className="fm-sr-only" htmlFor="up-q">
          Search
        </label>
        <input
          id="up-q"
          type="search"
          name="q"
          defaultValue={filters.q ?? ""}
          placeholder="Search file, project, client or material"
          autoComplete="off"
        />

        <label className="fm-sr-only" htmlFor="up-show">
          Type
        </label>
        <select id="up-show" name="show" defaultValue={filters.show}>
          <option value="all">Photos and files</option>
          <option value="photos">Photos only</option>
          <option value="files">Other files only</option>
        </select>

        <label className="fm-sr-only" htmlFor="up-category">
          Category
        </label>
        <select id="up-category" name="category" defaultValue={filters.category ?? ""}>
          <option value="">All categories</option>
          {UPLOAD_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {categoryLabel(c)}
            </option>
          ))}
        </select>

        <label className="fm-sr-only" htmlFor="up-role">
          Uploaded by
        </label>
        <select id="up-role" name="role" defaultValue={filters.role ?? ""}>
          <option value="">Anyone</option>
          {UPLOADER_ROLES.map((r) => (
            <option key={r} value={r}>
              {statusLabel(r)}
            </option>
          ))}
        </select>

        <label className="fm-sr-only" htmlFor="up-project">
          Project
        </label>
        <select id="up-project" name="project" defaultValue={filters.projectId ?? ""}>
          <option value="">All projects and materials</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <span className="fm-uploads-dates">
          <label htmlFor="up-from">From</label>
          <input id="up-from" type="date" name="from" defaultValue={filters.fromText ?? ""} />
          <label htmlFor="up-to">to</label>
          <input id="up-to" type="date" name="to" defaultValue={filters.toText ?? ""} />
        </span>

        <button type="submit">Filter</button>
        {filtered ? (
          <Link href="/admin/uploads" className="fm-list-toolbar-clear">
            Clear
          </Link>
        ) : null}
        <span className="fm-list-toolbar-count" aria-live="polite">
          {total} {total === 1 ? "upload" : "uploads"}
        </span>
      </form>

      {items.length === 0 ? (
        <p className="fm-empty">{filtered ? "No uploads match these filters." : "Nothing has been uploaded yet."}</p>
      ) : (
        <>
          {photos.length > 0 ? (
            <section className="fm-section-spaced" aria-labelledby="up-photos">
              <h2 id="up-photos" className="fm-uploads-heading">
                Photos <span className="fm-li-meta">({photos.length} on this page)</span>
              </h2>
              <PhotoGrid photos={photoCards} />
            </section>
          ) : null}

          {files.length > 0 ? (
            <section className="fm-section-spaced" aria-labelledby="up-files">
              <h2 id="up-files" className="fm-uploads-heading">
                Files <span className="fm-li-meta">({files.length} on this page)</span>
              </h2>
              <div className="fm-table-card fm-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">File</th>
                      <th scope="col">Uploaded by</th>
                      <th scope="col">When</th>
                      <th scope="col">Belongs to</th>
                      <th scope="col" className="fm-num">
                        Size
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((f) => (
                      <tr key={`${f.kind}-${f.id}`}>
                        <td>
                          <a href={f.downloadUrl} className="fm-strong-link">
                            {f.fileName}
                          </a>
                          <span className="fm-li-meta">
                            {captionFor(f)}
                            {f.kind === "document" ? ` · ${badgesFor(f, false).join(" · ")}` : ""}
                          </span>
                        </td>
                        <td>
                          {f.uploader ? (
                            <>
                              {f.uploader.name}
                              <span className="fm-li-meta">{statusLabel(f.uploader.role)}</span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(f.uploadedAt)}</td>
                        <td>
                          {f.belongsTo.map((b, i) => (
                            <div key={i}>
                              <Link href={b.href}>{b.label}</Link>
                            </div>
                          ))}
                        </td>
                        <td className="fm-num">{formatFileSize(f.fileSizeBytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <nav className="fm-uploads-pager" aria-label="Pages">
            {page > 1 ? (
              <Link href={uploadsHref(filters, { page: String(page - 1) })}>&larr; Newer</Link>
            ) : (
              <span className="fm-li-meta">&larr; Newer</span>
            )}
            <span className="fm-li-meta">
              Page {page} of {totalPages}
            </span>
            {page < totalPages ? (
              <Link href={uploadsHref(filters, { page: String(page + 1) })}>Older &rarr;</Link>
            ) : (
              <span className="fm-li-meta">Older &rarr;</span>
            )}
          </nav>
        </>
      )}
    </Shell>
  );
}

function captionFor(item: UploadItem): string {
  return item.versionNumber && item.versionNumber > 1 ? `${item.category}, version ${item.versionNumber}` : item.category;
}

function badgesFor(item: UploadItem, withSize = true): string[] {
  const badges: string[] = [];
  if (item.kind === "document") badges.push(item.internalOnly ? "Internal only" : "Visible to client");
  if (withSize) badges.push(formatFileSize(item.fileSizeBytes));
  return badges;
}
