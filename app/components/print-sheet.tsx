import Link from "next/link";
import type { ReactNode } from "react";
import { PrintButton } from "./print-button";

// A standalone, branded A4-style document used by the printable invoice and
// cost-sheet pages. It deliberately skips the app Shell (nav, footer) so the
// printed page only carries the document itself.
export function PrintSheet({
  title,
  subtitle,
  backHref,
  backLabel,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  backHref: string;
  backLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="fm-print-page">
      <div className="fm-print-toolbar fm-no-print">
        <Link href={backHref} className="fm-btn fm-btn-ghost">
          &larr; {backLabel}
        </Link>
        <span className="fm-muted">Choose &ldquo;Save as PDF&rdquo; in the print window.</span>
        <PrintButton />
      </div>
      <article className="fm-print-sheet">
        <header className="fm-print-head">
          <div className="fm-print-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" width={64} height={64} />
            <div>
              <div className="fm-print-company">Food Monk Innovations</div>
              <div className="fm-print-tag">Food product development</div>
            </div>
          </div>
          <div className="fm-print-title">
            <h1>{title}</h1>
            {subtitle ? <div className="fm-print-subtitle">{subtitle}</div> : null}
          </div>
        </header>
        {children}
        <footer className="fm-print-foot">Food Monk Innovations · Generated from FM-ERP</footer>
      </article>
    </div>
  );
}
