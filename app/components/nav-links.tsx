"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export type NavLink = { href: string; label: string };

// Pulled out of Shell (a Server Component) because highlighting the active
// link needs the current pathname, and usePathname() only works in a
// Client Component.
//
// Dec 2026: on phones (760px and narrower, see globals.css) the links fold
// behind one Menu button instead of wrapping over two or three rows. On
// wider screens the button is hidden and the links show as before.
export function NavLinks({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  // Remembers which page the menu was opened on, so it reads as closed
  // again as soon as the user moves to another page.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn !== null && openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);

  // Escape closes the menu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenOn(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="fm-menu-toggle"
        aria-expanded={open}
        aria-controls="fm-primary-nav"
        onClick={() => setOpen(!open)}
      >
        <span className="fm-menu-icon" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="fm-menu-label">{open ? "Close" : "Menu"}</span>
      </button>
      <nav id="fm-primary-nav" className={`fm-shell-links${open ? " is-open" : ""}`} aria-label="Primary">
        {links.map((l) => {
          // Dashboard only lights up on an exact match (every other route
          // starts with "/"); everything else also lights up for its own
          // sub-pages, e.g. "/projects/abc123/documents" keeps "Projects"
          // highlighted.
          const isActive = pathname === l.href || (l.href !== "/dashboard" && pathname?.startsWith(`${l.href}/`));
          return (
            <Link key={l.href} href={l.href} aria-current={isActive ? "page" : undefined}>
              {l.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
