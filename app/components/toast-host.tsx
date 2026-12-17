"use client";

import { useEffect, useState } from "react";
import { TOAST_EVENT, type ToastDetail } from "@/lib/ui/toast";

type Toast = ToastDetail & { id: number };

export function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    let nextId = 1;
    function onToast(e: Event) {
      const detail = (e as CustomEvent<ToastDetail>).detail;
      if (!detail?.message) return;
      const id = nextId++;
      setToasts((t) => [...t.slice(-2), { ...detail, id }]);
      window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
    }
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  return (
    <div className="fm-toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`fm-toast fm-toast-${t.tone}`}>
          <span aria-hidden="true" className="fm-toast-icon">
            {t.tone === "success" ? "✓" : t.tone === "error" ? "!" : "i"}
          </span>
          {t.message}
        </div>
      ))}
    </div>
  );
}
