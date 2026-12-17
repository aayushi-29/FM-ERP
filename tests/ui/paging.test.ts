import { describe, expect, it } from "vitest";
import { hrefWith, pageInfo, pageNumbers, pageSlice, readPage } from "@/lib/ui/paging";

describe("paging", () => {
  it("reads a page number safely", () => {
    expect(readPage(undefined)).toBe(1);
    expect(readPage("3")).toBe(3);
    expect(readPage("-2")).toBe(1);
    expect(readPage("abc")).toBe(1);
    expect(readPage(["4", "5"])).toBe(4);
  });

  it("works out the rows to fetch and the range shown", () => {
    expect(pageSlice(3, 25)).toEqual({ skip: 50, take: 25 });
    expect(pageInfo(120, 3, 25)).toMatchObject({ from: 51, to: 75, totalPages: 5 });
    expect(pageInfo(0, 1, 25)).toMatchObject({ from: 0, to: 0, totalPages: 1 });
    expect(pageInfo(10, 4, 25)).toMatchObject({ from: 0, to: 0 });
  });

  it("keeps filters in page links and drops empty ones", () => {
    expect(hrefWith("/invoices", { q: "acme", status: undefined }, { page: "2" })).toBe("/invoices?q=acme&page=2");
    expect(hrefWith("/invoices", {})).toBe("/invoices");
  });

  it("shows the first, last and nearby pages with gaps", () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(5, 10)).toEqual([1, null, 4, 5, 6, null, 10]);
    expect(pageNumbers(2, 4)).toEqual([1, 2, 3, 4]);
  });
});
