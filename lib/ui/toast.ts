// Tiny app-wide "Saved" message. Any client component calls notify(...)
// after a successful save; <ToastHost /> (rendered once in the root
// layout) shows it for a few seconds. A window event keeps this free of a
// React context, so forms don't need wrapping in a provider.

export type ToastTone = "success" | "error" | "info";
export type ToastDetail = { message: string; tone: ToastTone };

export const TOAST_EVENT = "fm:toast";

export function notify(message: string, tone: ToastTone = "success") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { message, tone } }));
}
