// 17 Dec 2026: checks an upload's actual bytes, not just the type the
// browser sent. `file.type` comes from the uploader (a browser guesses it
// from the file name, and anyone calling the API can write anything), so
// on its own it lets a program or web page be stored as "invoice.pdf".
// Here the first bytes ("magic numbers") must match a real PDF, image,
// Office file or plain text, and the file name's extension must agree.
//
// This is a cheap first filter, not a virus scan: a real PDF or Word file
// can still carry something harmful. Downloads are always served as
// attachments with nosniff, which stays the main protection.

export type UploadKind = "pdf" | "image" | "ole" | "rtf" | "docx" | "xlsx" | "text";

const KIND_LABEL: Record<UploadKind, string> = {
  pdf: "a PDF",
  image: "an image",
  ole: "an older Word or Excel file",
  rtf: "a Word file",
  docx: "a Word file",
  xlsx: "an Excel file",
  text: "a text or CSV file",
};

// Which real contents each allowed browser type may have. An old-style
// .doc can be RTF; a password-protected .docx/.xlsx is stored in the older
// OLE container; and on Windows a .csv often arrives as
// application/vnd.ms-excel.
const KINDS_FOR_TYPE: Record<string, UploadKind[]> = {
  "application/pdf": ["pdf"],
  "application/msword": ["ole", "rtf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx", "ole"],
  "application/vnd.ms-excel": ["ole", "text"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx", "ole"],
  "text/csv": ["text"],
  "text/plain": ["text"],
  "image/png": ["image"],
  "image/jpeg": ["image"],
  "image/webp": ["image"],
};

// The file name's extension must fit what the contents turned out to be,
// so a text file can't be stored as "page.html" and an image as "x.exe".
const EXTENSIONS_FOR_KIND: Record<UploadKind, string[]> = {
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "jpe", "jfif", "webp"],
  ole: ["doc", "xls", "docx", "xlsx"],
  rtf: ["doc", "rtf"],
  docx: ["docx"],
  xlsx: ["xlsx"],
  text: ["csv", "txt"],
};

function startsWith(buf: Uint8Array, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}

function containsAscii(buf: Buffer, s: string): boolean {
  return buf.indexOf(s, 0, "latin1") !== -1;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP = [0x50, 0x4b, 0x03, 0x04];

// Signatures of programs and archives that must never pass as text.
const BINARY_SIGNATURES = [
  ascii("MZ"), // Windows program
  [0x7f, 0x45, 0x4c, 0x46], // Linux program
  [0xcf, 0xfa, 0xed, 0xfe], // macOS program
  [0xca, 0xfe, 0xba, 0xbe],
  ZIP,
  OLE,
  ascii("%PDF-"),
  PNG,
  JPEG,
  [0x1f, 0x8b], // gzip
  ascii("Rar!"),
  [0x37, 0x7a, 0xbc, 0xaf], // 7z
];

function looksLikeText(buf: Buffer): boolean {
  if (BINARY_SIGNATURES.some((sig) => startsWith(buf, sig))) return false;
  // Excel's "Unicode text" export is UTF-16 with a byte-order mark, which
  // is full of zero bytes; anything else with a zero byte is binary.
  if (startsWith(buf, [0xff, 0xfe]) || startsWith(buf, [0xfe, 0xff])) return true;
  const sample = buf.subarray(0, 8192);
  return !sample.includes(0);
}

/** What the file's bytes actually are, or null when they're none of the allowed kinds. */
export function detectUploadKind(buf: Buffer): UploadKind | null {
  // PDF readers accept the header anywhere in the first 1 KB.
  const pdfAt = buf.subarray(0, 1024).indexOf("%PDF-", 0, "latin1");
  if (pdfAt !== -1) return "pdf";
  if (startsWith(buf, PNG) || startsWith(buf, JPEG)) return "image";
  if (startsWith(buf, ascii("RIFF")) && startsWith(buf, ascii("WEBP"), 8)) return "image";
  if (startsWith(buf, OLE)) return "ole";
  if (startsWith(buf, ascii("{\\rtf"))) return "rtf";
  if (startsWith(buf, ZIP)) {
    // Office files are zip archives with a fixed layout; any other zip is refused.
    if (!containsAscii(buf, "[Content_Types].xml")) return null;
    if (containsAscii(buf, "word/")) return "docx";
    if (containsAscii(buf, "xl/")) return "xlsx";
    return null;
  }
  if (looksLikeText(buf)) return "text";
  return null;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/**
 * Checks an upload against the type the browser claimed and its file name.
 * Returns null when everything agrees, or a message for the person.
 */
export function checkUploadContents(buf: Buffer, declaredType: string, fileName: string): string | null {
  const allowed = KINDS_FOR_TYPE[declaredType];
  if (!allowed) return `File type "${declaredType || "unknown"}" isn't allowed`;

  const kind = detectUploadKind(buf);
  if (!kind || !allowed.includes(kind)) {
    return `This file's contents don't match its type (expected ${KIND_LABEL[allowed[0]!]}). Please upload the original file.`;
  }
  if (!EXTENSIONS_FOR_KIND[kind].includes(extensionOf(fileName))) {
    return `The file name doesn't fit its contents (it looks like ${KIND_LABEL[kind]}). Please check the file's extension.`;
  }
  return null;
}
