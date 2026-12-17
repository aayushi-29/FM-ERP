// Page-by-page lists. Each list page reads ?page=, asks the database for one
// page of rows plus the total count, and shows a Pager. Keeps big tables
// fast, and nothing is silently cut off.

export const PAGE_SIZE = 25;

export function readPage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 100000) : 1;
}

export function pageSlice(page: number, size = PAGE_SIZE) {
  return { skip: (page - 1) * size, take: size };
}

export function pageInfo(total: number, page: number, size = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(total / size));
  // A page past the end (old link, rows deleted since) shows nothing.
  const start = (page - 1) * size;
  if (start >= total) return { page, totalPages, total, from: 0, to: 0, size };
  return { page, totalPages, total, from: start + 1, to: Math.min(total, page * size), size };
}

/** Builds "/path?a=1&b=2", dropping empty values. */
export function hrefWith(
  basePath: string,
  params: Record<string, string | undefined>,
  overrides: Record<string, string | undefined> = {},
): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...overrides })) {
    if (value) qs.set(key, value);
  }
  const query = qs.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/** Page numbers to show around the current one, with null for a gap. */
export function pageNumbers(page: number, totalPages: number): (number | null)[] {
  const keep = new Set([1, totalPages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= totalPages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((n, i) => {
    const prev = sorted[i - 1];
    if (i > 0 && prev !== undefined && n - prev > 1) out.push(null);
    out.push(n);
  });
  return out;
}
