import type { InvoiceStatus, MaterialCategory, Prisma, ProjectStatus } from "@prisma/client";

// Where-clauses for the list pages, shared with their CSV downloads so a
// download always holds exactly the rows the filtered list shows.

type Params = Record<string, string | string[] | undefined>;

/** Reads one string value from Next's searchParams (which may be an array). */
export function listParam(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  const t = v?.trim();
  return t ? t.slice(0, 100) : undefined;
}

export function pickOne<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

export function fromUrl(url: URL): Params {
  const out: Params = {};
  for (const key of new Set(url.searchParams.keys())) out[key] = url.searchParams.get(key) ?? undefined;
  return out;
}

// ---- Projects ----
export const PROJECT_STATUSES = ["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"] as const satisfies readonly ProjectStatus[];

export function projectFilters(params: Params) {
  return { q: listParam(params.q), status: pickOne(listParam(params.status), PROJECT_STATUSES) };
}

export function projectListWhere(
  visible: string[] | "ALL",
  f: ReturnType<typeof projectFilters>,
): Prisma.ProjectWhereInput {
  // The visibility scope always applies; search and status only narrow it.
  return {
    ...(visible === "ALL" ? {} : { id: { in: visible } }),
    ...(f.status ? { status: f.status } : {}),
    ...(f.q ? { name: { contains: f.q, mode: "insensitive" as const } } : {}),
  };
}

// ---- Invoices ----
export const INVOICE_STATUSES = ["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "CANCELLED"] as const satisfies readonly InvoiceStatus[];
// "OVERDUE" isn't a stored status: it means still unpaid with a due date
// already past.
export const INVOICE_FILTERS = [...INVOICE_STATUSES, "OVERDUE"] as const;
export const UNPAID_INVOICE: InvoiceStatus[] = ["SENT", "PARTIALLY_PAID"];

export function invoiceFilters(params: Params) {
  return { q: listParam(params.q), status: pickOne(listParam(params.status), INVOICE_FILTERS) };
}

export function invoiceListWhere(f: ReturnType<typeof invoiceFilters>, now: Date): Prisma.InvoiceWhereInput {
  return {
    ...(f.status === "OVERDUE"
      ? { status: { in: UNPAID_INVOICE }, dueDate: { lt: now } }
      : f.status
        ? { status: f.status }
        : {}),
    ...(f.q
      ? {
          OR: [
            { invoiceNumber: { contains: f.q, mode: "insensitive" } },
            { project: { name: { contains: f.q, mode: "insensitive" } } },
            { project: { clientOrg: { name: { contains: f.q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
}

// ---- Raw materials ----
export const MATERIAL_CATEGORY_FILTERS = ["STANDARD", "PERISHABLE", "PACKAGING"] as const satisfies readonly MaterialCategory[];

export function materialFilters(params: Params) {
  return { q: listParam(params.q), category: pickOne(listParam(params.category), MATERIAL_CATEGORY_FILTERS) };
}

export function materialListWhere(f: ReturnType<typeof materialFilters>): Prisma.RawMaterialWhereInput {
  return {
    ...(f.category ? { category: f.category } : {}),
    ...(f.q
      ? {
          OR: [
            { name: { contains: f.q, mode: "insensitive" } },
            { supplier: { name: { contains: f.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}
