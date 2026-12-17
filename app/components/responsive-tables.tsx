"use client";

import { useEffect } from "react";

// On phones, wide tables are hard to read even with sideways scrolling.
// This labels every body cell with its column heading (data-label) and
// marks the table, so the CSS in globals.css can show each row as a small
// card of "Heading: value" lines at 640px and narrower. Wider screens are
// unchanged. A table can opt out with data-no-cards.
//
// Done here, once for the whole app, instead of hand-labelling every
// table on every page. Watches the page for tables that appear later
// (filters, next page, a form that adds a row).
function labelTables(root: ParentNode) {
  root.querySelectorAll<HTMLTableElement>("table:not([data-no-cards])").forEach((table) => {
    const headRow = table.tHead?.rows[0];
    if (!headRow) return;
    const labels: string[] = [];
    for (const cell of Array.from(headRow.cells)) {
      const text = cell.textContent?.trim() ?? "";
      for (let i = 0; i < (cell.colSpan || 1); i++) labels.push(text);
    }
    for (const body of Array.from(table.tBodies)) {
      for (const row of Array.from(body.rows)) {
        let col = 0;
        for (const cell of Array.from(row.cells)) {
          const label = labels[col] ?? "";
          if (cell.getAttribute("data-label") !== label) cell.setAttribute("data-label", label);
          col += cell.colSpan || 1;
        }
      }
    }
    if (!table.classList.contains("fm-cards-table")) table.classList.add("fm-cards-table");
  });
}

export function ResponsiveTables() {
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    labelTables(main);
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => labelTables(main));
    });
    observer.observe(main, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);
  return null;
}
