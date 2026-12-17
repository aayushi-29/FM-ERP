import Link from "next/link";
import { statusLabel } from "@/lib/ui/format";

// Search box + status filter for a list page. A plain GET form (no client
// JavaScript): the values land in the URL (?q=…&status=…), so a filtered
// list can be bookmarked or shared, and the page itself does the filtering
// in its database query.
export function ListToolbar({
  basePath,
  q,
  status,
  statuses,
  placeholder,
  resultCount,
}: {
  basePath: string;
  q?: string;
  status?: string;
  statuses?: readonly string[];
  placeholder: string;
  resultCount: number;
}) {
  const filtered = Boolean(q || status);
  return (
    <form method="get" action={basePath} className="fm-list-toolbar glass glass-sm" role="search">
      <label className="fm-sr-only" htmlFor="fm-list-q">
        Search
      </label>
      <input id="fm-list-q" type="search" name="q" defaultValue={q ?? ""} placeholder={placeholder} autoComplete="off" />
      {statuses && statuses.length > 0 ? (
        <>
          <label className="fm-sr-only" htmlFor="fm-list-status">
            Status
          </label>
          <select id="fm-list-status" name="status" defaultValue={status ?? ""}>
            <option value="">All statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </>
      ) : null}
      <button type="submit">Filter</button>
      {filtered ? (
        <Link href={basePath} className="fm-list-toolbar-clear">
          Clear
        </Link>
      ) : null}
      <span className="fm-list-toolbar-count" aria-live="polite">
        {resultCount} {resultCount === 1 ? "result" : "results"}
      </span>
    </form>
  );
}

/** Reads one string value from Next's searchParams (which may be an array). */
export function param(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  const t = v?.trim();
  return t ? t.slice(0, 100) : undefined;
}

/** Keeps a status filter to known values only, so a bad URL can't break the query. */
export function pickStatus<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}
