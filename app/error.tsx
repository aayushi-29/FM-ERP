"use client";

import Link from "next/link";
import { useEffect } from "react";

// Catches an unexpected failure on any page (for example the database
// being briefly unreachable) and shows a calm message with a retry,
// instead of Next.js's default error screen.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="fm-state-page">
      <div className="glass glass-card fm-state-card" role="alert">
        <span className="fm-state-code" aria-hidden="true">!</span>
        <h1>Something went wrong</h1>
        <p className="fm-muted">This page didn&apos;t load. Your data is safe; please try again.</p>
        {error.digest ? <p className="fm-li-meta">Reference: {error.digest}</p> : null}
        <div className="fm-state-actions">
          <button type="button" onClick={() => reset()}>
            Try again
          </button>
          <Link href="/dashboard" className="fm-btn fm-btn-ghost">
            Go to your dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
