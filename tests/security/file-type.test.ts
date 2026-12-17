import { describe, expect, it } from "vitest";
import { checkUploadContents, detectUploadKind } from "@/lib/security/file-type";

const bytes = (...parts: (string | number[])[]) =>
  Buffer.concat(parts.map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p))));

const PDF = bytes("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF");
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "\0\0\0\rIHDR");
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], "\0\x10JFIF");
const WEBP = bytes("RIFF", [0x24, 0, 0, 0], "WEBPVP8 ");
const OLE = bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], "\0\0\0\0");
const DOCX = bytes("PK\x03\x04", "\0\0[Content_Types].xml\0word/document.xml");
const XLSX = bytes("PK\x03\x04", "\0\0[Content_Types].xml\0xl/workbook.xml");
const PLAIN_ZIP = bytes("PK\x03\x04", "\0\0payload.exe");
const CSV = bytes("Ingredient,Qty\nSugar,10\nSalt,2\n");
const EXE = bytes("MZ\x90\0\x03\0\0\0");

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

describe("detectUploadKind", () => {
  it("recognises each allowed kind", () => {
    expect(detectUploadKind(PDF)).toBe("pdf");
    expect(detectUploadKind(PNG)).toBe("image");
    expect(detectUploadKind(JPEG)).toBe("image");
    expect(detectUploadKind(WEBP)).toBe("image");
    expect(detectUploadKind(OLE)).toBe("ole");
    expect(detectUploadKind(DOCX)).toBe("docx");
    expect(detectUploadKind(XLSX)).toBe("xlsx");
    expect(detectUploadKind(CSV)).toBe("text");
    expect(detectUploadKind(bytes([0xff, 0xfe], "a\0,\0b\0"))).toBe("text");
  });

  it("refuses programs, plain zips and other binary data", () => {
    expect(detectUploadKind(EXE)).toBeNull();
    expect(detectUploadKind(PLAIN_ZIP)).toBeNull();
    expect(detectUploadKind(bytes([1, 2, 0, 4, 5]))).toBeNull();
  });
});

describe("checkUploadContents", () => {
  it("accepts files whose bytes, type and name agree", () => {
    expect(checkUploadContents(PDF, "application/pdf", "spec.pdf")).toBeNull();
    expect(checkUploadContents(PNG, "image/png", "label.PNG")).toBeNull();
    expect(checkUploadContents(JPEG, "image/jpeg", "coa.jpg")).toBeNull();
    expect(checkUploadContents(DOCX, DOCX_TYPE, "brief.docx")).toBeNull();
    expect(checkUploadContents(XLSX, XLSX_TYPE, "costing.xlsx")).toBeNull();
    expect(checkUploadContents(OLE, "application/msword", "old.doc")).toBeNull();
    expect(checkUploadContents(CSV, "text/csv", "stock.csv")).toBeNull();
  });

  it("accepts the usual real-world quirks", () => {
    // Windows browsers often send a .csv as application/vnd.ms-excel.
    expect(checkUploadContents(CSV, "application/vnd.ms-excel", "stock.csv")).toBeNull();
    // A password-protected .docx is stored in the older container.
    expect(checkUploadContents(OLE, DOCX_TYPE, "locked.docx")).toBeNull();
    // A photo saved as .png that is really a JPEG is still a photo.
    expect(checkUploadContents(JPEG, "image/png", "photo.png")).toBeNull();
  });

  it("refuses a program renamed as a PDF or image", () => {
    expect(checkUploadContents(EXE, "application/pdf", "invoice.pdf")).toMatch(/don't match its type/);
    expect(checkUploadContents(EXE, "image/png", "coa.png")).toMatch(/don't match its type/);
    expect(checkUploadContents(PDF, "image/jpeg", "coa.jpg")).toMatch(/expected an image/);
  });

  it("refuses a zip that isn't an Office file", () => {
    expect(checkUploadContents(PLAIN_ZIP, DOCX_TYPE, "brief.docx")).toMatch(/don't match its type/);
    expect(checkUploadContents(XLSX, DOCX_TYPE, "brief.docx")).toMatch(/don't match its type/);
  });

  it("refuses a name whose extension doesn't fit the contents", () => {
    expect(checkUploadContents(CSV, "text/plain", "page.html")).toMatch(/file name doesn't fit/);
    expect(checkUploadContents(PDF, "application/pdf", "spec")).toMatch(/file name doesn't fit/);
  });

  it("refuses types outside the allowlist", () => {
    expect(checkUploadContents(CSV, "text/html", "a.html")).toMatch(/isn't allowed/);
    expect(checkUploadContents(CSV, "", "a.txt")).toMatch(/"unknown" isn't allowed/);
  });
});
