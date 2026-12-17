"use client";

// Opens the browser's print dialog. Choosing "Save as PDF" there gives the
// user a PDF of the printable page; no PDF library is needed.
export function PrintButton({ label = "Download PDF" }: { label?: string }) {
  return (
    <button type="button" className="fm-btn fm-no-print" onClick={() => window.print()}>
      {label}
    </button>
  );
}
