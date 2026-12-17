"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export type PaletteItem = { label: string; href: string; hint?: string; keywords?: string };

export function CommandPalette({ items }: { items: PaletteItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => `${it.label} ${it.keywords ?? ""}`.toLowerCase().includes(q));
  }, [query, items]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // 29 Oct 2026 (fourth pass): fixed a crash reported on /login —
      // "Cannot read properties of undefined (reading 'toLowerCase')".
      // Some keydown events (password-manager autofill, certain IME
      // composition events, synthetic events some extensions dispatch)
      // fire with e.key undefined/empty rather than a real key value.
      // Optional-chaining this is enough: a missing key just can't be "k".
      const isK = e.key?.toLowerCase() === "k";
      if ((e.metaKey || e.ctrlKey) && isK) {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (e.key === "Escape" && open) {
        setOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  function onInputKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = results[index];
      if (item) go(item.href);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="fm-cmdk-trigger fm-btn-ghost"
        onClick={() => setOpen(true)}
        aria-label="Open quick navigation"
        title="Quick navigation (⌘K)"
      >
        <span aria-hidden="true">⌘</span>K
      </button>
    );
  }

  return (
    <div className="fm-cmdk-overlay" onClick={() => setOpen(false)} role="presentation">
      <div
        className="fm-cmdk glass glass-strong"
        role="dialog"
        aria-modal="true"
        aria-label="Quick navigation"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder="Jump to…"
          className="fm-cmdk-input"
          aria-label="Search pages"
        />
        <ul className="fm-cmdk-list">
          {results.length === 0 ? (
            <li className="fm-cmdk-empty">No matching page.</li>
          ) : (
            results.map((item, i) => (
              <li key={item.href}>
                <button
                  type="button"
                  className={`fm-cmdk-item${i === index ? " fm-cmdk-item-active" : ""}`}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => go(item.href)}
                >
                  <span>{item.label}</span>
                  {item.hint ? <span className="fm-cmdk-hint">{item.hint}</span> : null}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
