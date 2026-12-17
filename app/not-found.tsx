import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not found" };

// Shown for any unknown address, and wherever a page calls notFound() for
// a record that doesn't exist or isn't visible to this user.
export default function NotFound() {
  return (
    <main className="fm-state-page">
      <div className="glass glass-card fm-state-card">
        <span className="fm-state-code" aria-hidden="true">404</span>
        <h1>We couldn&apos;t find that page</h1>
        <p className="fm-muted">It may have been moved, or the link may be out of date.</p>
        <div className="fm-state-actions">
          <Link href="/dashboard" className="fm-btn">
            Go to your dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
