"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

// 17 Dec 2026: the menu under your name at the top right. It makes
// "Change password" (and two-step sign-in for admins) easy to find once
// signed in, on every page and on phones too. There is deliberately no
// "forgot password" on the sign-in screen.
export function AccountMenu({
  name,
  email,
  roleLabel,
  showTwoStep,
}: {
  name: string;
  email: string;
  roleLabel: string;
  showTwoStep: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="fm-account-menu" ref={rootRef}>
      <button
        type="button"
        className="fm-account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fm-shell-name">{name}</span>
        <span className="fm-badge fm-badge-gold">{roleLabel}</span>
        <span aria-hidden="true" className="fm-account-caret">▾</span>
      </button>
      {open ? (
        <div className="fm-account-panel glass glass-sm" role="menu">
          <div className="fm-account-who">
            <strong>{name}</strong>
            <span className="fm-muted">{email}</span>
          </div>
          <Link role="menuitem" href="/account/password" onClick={() => setOpen(false)}>
            Change password
          </Link>
          {showTwoStep ? (
            <Link role="menuitem" href="/account/two-step" onClick={() => setOpen(false)}>
              Two-step sign-in
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
