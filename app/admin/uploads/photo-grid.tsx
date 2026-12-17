"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

export type PhotoCard = {
  key: string;
  fileName: string;
  viewUrl: string;
  downloadUrl: string;
  caption: string;
  meta: string;
  belongsTo: { label: string; href: string }[];
  badges: string[];
};

// Thumbnail grid plus a full-size preview for the Admin Uploads page. The
// images come from app/api/admin/uploads/[kind]/[id], which checks the
// Admin role on every request, so nothing here is a public URL.
export function PhotoGrid({ photos }: { photos: PhotoCard[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const open = openIndex === null ? null : photos[openIndex];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const step = useCallback(
    (delta: number) => {
      setOpenIndex((i) => (i === null ? i : (i + delta + photos.length) % photos.length));
    },
    [photos.length]
  );

  return (
    <>
      <ul className="fm-photo-grid">
        {photos.map((p, i) => (
          <li key={p.key} className="fm-photo-card">
            <button
              type="button"
              className="fm-photo-thumb"
              onClick={() => setOpenIndex(i)}
              aria-label={`Preview ${p.fileName}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.viewUrl} alt={p.fileName} loading="lazy" decoding="async" />
            </button>
            <div className="fm-photo-body">
              <span className="fm-photo-name" title={p.fileName}>
                {p.fileName}
              </span>
              <span className="fm-li-meta">{p.caption}</span>
              <span className="fm-li-meta">{p.meta}</span>
              {p.belongsTo.map((b, j) => (
                <Link key={j} href={b.href} className="fm-photo-link">
                  {b.label}
                </Link>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        className="fm-photo-dialog"
        aria-label={open ? `Preview of ${open.fileName}` : "Photo preview"}
        onClose={() => setOpenIndex(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
        onClick={(e) => {
          // A click on the dark area around the picture closes it.
          if (e.target === dialogRef.current) setOpenIndex(null);
        }}
      >
        {open ? (
          <div className="fm-photo-dialog-inner">
            <div className="fm-photo-dialog-head">
              <div>
                <strong>{open.fileName}</strong>
                <span className="fm-li-meta">
                  {open.caption} · {open.meta}
                  {open.badges.length ? ` · ${open.badges.join(" · ")}` : ""}
                </span>
              </div>
              <div className="fm-photo-dialog-actions">
                {photos.length > 1 ? (
                  <>
                    <button type="button" className="fm-btn-ghost" onClick={() => step(-1)} aria-label="Previous photo">
                      &larr;
                    </button>
                    <button type="button" className="fm-btn-ghost" onClick={() => step(1)} aria-label="Next photo">
                      &rarr;
                    </button>
                  </>
                ) : null}
                <a href={open.downloadUrl} className="fm-btn-ghost fm-photo-download">
                  Download
                </a>
                <button type="button" onClick={() => setOpenIndex(null)}>
                  Close
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={open.viewUrl} alt={open.fileName} className="fm-photo-full" />
            <div className="fm-photo-dialog-links">
              {open.belongsTo.map((b, j) => (
                <Link key={j} href={b.href} onClick={() => setOpenIndex(null)}>
                  {b.label}
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
