import Link from "next/link";
import { hrefWith, pageInfo, pageNumbers } from "@/lib/ui/paging";

// "Showing 26–50 of 120" plus page links. A plain server component: each
// page is a normal link that keeps the current search and filters.
export function Pager({
  basePath,
  params,
  total,
  page,
  size,
  noun = "results",
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  total: number;
  page: number;
  size?: number;
  noun?: string;
}) {
  const info = pageInfo(total, page, size);
  if (total === 0) return null;
  const link = (n: number) => hrefWith(basePath, params, { page: n === 1 ? undefined : String(n) });

  return (
    <nav className="fm-pager" aria-label="Pages">
      <span className="fm-pager-count">
        {info.from > 0 ? (
          <>
            Showing {info.from}–{info.to} of {total} {noun}
          </>
        ) : (
          <>
            No {noun} on this page. <Link href={link(1)}>Go to page 1</Link>
          </>
        )}
      </span>
      {info.totalPages > 1 ? (
        <span className="fm-pager-links">
          {page > 1 ? (
            <Link href={link(page - 1)} rel="prev">
              &larr; Previous
            </Link>
          ) : (
            <span className="fm-pager-off">&larr; Previous</span>
          )}
          {pageNumbers(Math.min(page, info.totalPages), info.totalPages).map((n, i) =>
            n === null ? (
              <span key={`gap-${i}`} className="fm-pager-gap" aria-hidden="true">
                …
              </span>
            ) : n === page ? (
              <span key={n} className="fm-pager-current" aria-current="page">
                {n}
              </span>
            ) : (
              <Link key={n} href={link(n)} aria-label={`Page ${n}`}>
                {n}
              </Link>
            ),
          )}
          {page < info.totalPages ? (
            <Link href={link(page + 1)} rel="next">
              Next &rarr;
            </Link>
          ) : (
            <span className="fm-pager-off">Next &rarr;</span>
          )}
        </span>
      ) : null}
    </nav>
  );
}
