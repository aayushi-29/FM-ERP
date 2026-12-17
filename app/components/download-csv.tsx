import { hrefWith } from "@/lib/ui/paging";

// A plain link to a CSV download route. The route applies the same access
// rules and filters as the list it sits on.
export function DownloadCsv({ href, params = {} }: { href: string; params?: Record<string, string | undefined> }) {
  return (
    <a href={hrefWith(href, params)} className="fm-btn fm-btn-ghost" download>
      Download CSV
    </a>
  );
}
