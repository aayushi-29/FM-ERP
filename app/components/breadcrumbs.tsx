import Link from "next/link";

export type Crumb = { label: string; href?: string };

// "Dashboard / Projects / Mango Bar" above a page title, so every page has
// a visible way back up without the browser's back button.
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav className="fm-breadcrumb" aria-label="Breadcrumb">
      <ol>
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`}>
              {c.href && !last ? <Link href={c.href}>{c.label}</Link> : <span aria-current={last ? "page" : undefined}>{c.label}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
