import { describe, it, expect } from "vitest";
import { attachmentDisposition } from "@/lib/http/content-disposition";

// Every value must be a valid HTTP header (bytes 0x20-0x7e only), or the
// download route throws instead of sending the file.
const isHeaderSafe = (v: string) => /^[\x20-\x7e]*$/.test(v);

describe("attachmentDisposition", () => {
  it("keeps a plain name as is", () => {
    expect(attachmentDisposition("COA batch 12.pdf")).toBe(
      `attachment; filename="COA batch 12.pdf"; filename*=UTF-8''COA%20batch%2012.pdf`
    );
  });

  it("makes non-English names header-safe and keeps the real name in filename*", () => {
    const value = attachmentDisposition("रिपोर्ट é.pdf");
    expect(isHeaderSafe(value)).toBe(true);
    expect(value).toContain(`filename*=UTF-8''${encodeURIComponent("रिपोर्ट é.pdf")}`);
  });

  it("strips quotes, backslashes and line breaks", () => {
    const value = attachmentDisposition('a"b\\c\r\nSet-Cookie: x.pdf');
    expect(isHeaderSafe(value)).toBe(true);
    expect(value.startsWith(`attachment; filename="abcSet-Cookie: x.pdf"`)).toBe(true);
  });

  it("never sends an empty name", () => {
    expect(attachmentDisposition('""')).toContain('filename="download"');
  });
});
