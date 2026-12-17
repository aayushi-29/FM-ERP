// 17 Dec 2026: safe Content-Disposition for file downloads.
//
// The download routes used to put the stored file name straight into the
// header with only double quotes removed. HTTP header values must be plain
// bytes, so a name in Hindi or with an emoji made the response throw (a 500
// instead of the file), accented letters came out garbled, and control
// characters were never stripped. This keeps an ASCII-only fallback name for old clients
// and passes the real name in the standard UTF-8 `filename*` form.
export function attachmentDisposition(fileName: string): string {
  const cleaned = fileName.replace(/[\u0000-\u001f\u007f"\\]/g, "").trim();
  const asciiFallback = cleaned.replace(/[^\x20-\x7e]/g, "_").trim() || "download";
  const encoded = encodeURIComponent(cleaned || "download").replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
