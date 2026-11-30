/* Supplier rules (D-139): which supplier a material suggests, what it costs and how long it takes from a given one, whether an order reaches the
   supplier's minimum and when it should arrive. Pure TypeScript, no Convex or React imports. */

import { nameKeyOf } from "./catalogue";

export const ORDER_METHODS = ["phone", "email", "portal", "inPerson"] as const;
export type OrderMethod = (typeof ORDER_METHODS)[number];
export const ORDER_METHOD_LABEL: Record<OrderMethod, string> = { phone: "Phone", email: "Email", portal: "Portal", inPerson: "In person" };

export const MAX_MATERIAL_SUPPLIERS = 20;

/** One supplier on a material's list, with what differs from the material's own price and lead time. */
export type SupplierRow = { supplierId: string; costCents?: number; leadTimeDays?: number; oftenOut?: boolean };
export type SupplierFacts = { name: string; active: boolean; leadTimeDays?: number };
export type MaterialFacts = { supplier: string; costCents?: number; leadTimeDays?: number; suppliers?: SupplierRow[] };
export type Terms = { supplierId: string | null; supplier: string; costCents: number | undefined; leadTimeDays: number | undefined; oftenOut: boolean };

/** The first active supplier in the material's order of preference. */
export const suggestedRow = (rows: SupplierRow[], known: Map<string, SupplierFacts>): SupplierRow | undefined => rows.find((r) => known.get(r.supplierId)?.active);

/** A material bought from one supplier. `supplierId` left out: the suggested one; given: that one, whether the material lists it or not. A material
 *  with no list keeps the name typed on it. */
export function termsFor(m: MaterialFacts, known: Map<string, SupplierFacts>, supplierId?: string): Terms {
  const rows = m.suppliers ?? [];
  const id = supplierId ?? suggestedRow(rows, known)?.supplierId;
  const facts = id === undefined ? undefined : known.get(id);
  if (id === undefined || facts === undefined) {
    const typed = supplierId === undefined && rows.length === 0 ? m.supplier : "";
    return { supplierId: null, supplier: typed, costCents: m.costCents, leadTimeDays: m.leadTimeDays, oftenOut: false };
  }
  const row = rows.find((r) => r.supplierId === id);
  return { supplierId: id, supplier: facts.name, costCents: row?.costCents ?? m.costCents, leadTimeDays: row?.leadTimeDays ?? facts.leadTimeDays ?? m.leadTimeDays, oftenOut: row?.oftenOut ?? false };
}

/** Who a takeoff line is bought from today: its linked supplier under its current name, else the supplier whose name was typed on it (one added to
 *  the list after the line was written), else the typed name. Used to put one supplier's lines together. */
export function supplierResolver(known: Map<string, SupplierFacts>) {
  const byName = new Map([...known].map(([id, s]) => [nameKeyOf(s.name), id]));
  return <T extends string>(row: { supplier: string; supplierId?: T }): { id: T | undefined; name: string } => {
    const typed = row.supplier.trim();
    const id = row.supplierId ?? (typed ? (byName.get(nameKeyOf(typed)) as T | undefined) : undefined);
    return { id, name: (id ? known.get(id)?.name : undefined) ?? typed };
  };
}

/** Which suppliers carry some materials, given each material's list: on every list, on any, and the first material's own order. */
export type Carriers = { all: string[]; listed: string[]; first: string[] };
export function carriersOf(lists: string[][]): Carriers {
  const listed = [...new Set(lists.flat())];
  return { all: listed.filter((id) => lists.every((l) => l.includes(id))), listed, first: lists[0] ?? [] };
}

/** The order a supplier box offers them in: carriers of everything first, then the first material's order of preference, then others that carry
 *  something, then the rest by name. */
export function arrangeChoices<T extends { id: string; name: string }>(choices: T[], c: Carriers) {
  const preferred = (id: string) => {
    const i = c.first.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return choices
    .map((s) => ({ ...s, carriesAll: c.all.includes(s.id), listed: c.listed.includes(s.id) }))
    .sort((a, b) => Number(b.carriesAll) - Number(a.carriesAll) || preferred(a.id) - preferred(b.id) || Number(b.listed) - Number(a.listed) || a.name.localeCompare(b.name));
}

export type Minimum = { state: "under"; minCents: number; totalCents: number; shortCents: number } | { state: "unpriced"; minCents: number };

/** Whether an order is short of the supplier's minimum. null: no minimum, or the priced lines already reach it. */
export function minimumCheck(minCents: number | undefined, lines: { qty: number; unitCostCents?: number }[]): Minimum | null {
  if (!minCents) return null;
  const totalCents = lines.reduce((s, l) => s + Math.round(l.qty * (l.unitCostCents ?? 0)), 0);
  if (totalCents >= minCents) return null;
  if (lines.some((l) => l.unitCostCents === undefined)) return { state: "unpriced", minCents };
  return { state: "under", minCents, totalCents, shortCents: minCents - totalCents };
}

/** `today` (UTC midnight) plus the longest lead time known; undefined when none is. */
export function expectedFrom(today: number, leadDays: (number | undefined)[]): number | undefined {
  const known = leadDays.filter((d): d is number => d !== undefined);
  return known.length ? today + Math.max(...known) * 86_400_000 : undefined;
}
