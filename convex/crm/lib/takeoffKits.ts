/* The takeoff built from kits (user, 2026-11-30). Each kit added to a job is sized by a line of the approved quote, with the numbers the
   quote lacks typed beside it. The job's kit lines are worked out from all its added kits, so a material two of them need adds up. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { catalogue } from "../../shared/catalogue";
import { priceUnit } from "../../shared/priceList";
import { nameKeyOf } from "./catalogue";
import { formulaInputs } from "./formula";
import { materialSnapshot, suppliersMap } from "./supplierData";
import { lineQuantity } from "./takeoff";
import { workAreasOf } from "./visitData";

export type QuoteUnit = "SF" | "LF" | "EA" | null;

/** What a quoted quantity counts: the price list's unit, otherwise what the name says (a size band such as "[300 - 699 SF]" or "linear ft"). */
export function unitOfQuoteLine(name: string): QuoteUnit {
  const item = catalogue.find((c) => c.name === name);
  if (item) return priceUnit(item);
  if (/\bLF\b|linear/i.test(name)) return "LF";
  return /\bSF\b|sq\.?\s*ft/i.test(name) ? "SF" : null;
}

/** The kit measurement a quote line's quantity fills, or null when the kit uses none that fits. */
export function quoteInput(unit: QuoteUnit, uses: string[]): string | null {
  const wanted = unit === "SF" ? ["area"] : unit === "LF" ? ["length", "perimeter"] : unit === "EA" ? ["quantity"] : [];
  return wanted.find((k) => uses.includes(k)) ?? null;
}

/** Measurements the project's site visit holds: its work areas added up. Null when there is nothing to read. */
export async function visitMeasurements(ctx: QueryCtx, p: Doc<"opportunities">): Promise<{ area: number; perimeter: number } | null> {
  const areas = await workAreasOf(ctx, p);
  if (areas === null) return null;
  let area = 0;
  let perimeter = 0;
  for (const a of areas) {
    // A location with areas A, B, C (D-172): each area's size counts; a measured L x W also gives its perimeter.
    if (a.sections) {
      for (const s of a.sections) {
        area += s.size ?? 0;
        if (s.length !== null && s.width !== null) perimeter += 2 * (s.length + s.width);
      }
      continue;
    }
    if (a.length === null || a.width === null) continue;
    const n = a.quantity ?? 1;
    area += a.length * a.width * n;
    perimeter += 2 * (a.length + a.width) * n;
  }
  return area > 0 ? { area: Math.round(area * 100) / 100, perimeter: Math.round(perimeter * 100) / 100 } : null;
}

/** The quote the job was sold on (the newest approved or converted one) and its priced lines that count: an optional one only when ticked. */
export async function approvedQuoteLines(ctx: QueryCtx, opportunityId: Id<"opportunities">) {
  const quotes = await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", opportunityId)).take(50);
  const quote = quotes.filter((q) => q.status === "Approved" || q.status === "Converted").sort((a, b) => b.createdAt - a.createdAt || b.number - a.number)[0] ?? null;
  const rows = quote ? await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quote._id)).take(200) : [];
  const lines = rows.filter((l) => l.kind !== "text" && !(l.optional && !l.selected))
    .map((l) => ({ id: l._id, name: l.name, quantity: l.quantity, unit: unitOfQuoteLine(l.catalogueName ?? l.name), product: l.catalogueName ?? l.name }));
  return { quote, lines };
}

/** The measurements a kit's formulas read. */
export async function kitUses(ctx: QueryCtx, kit: Doc<"materialKits">) {
  const materials = await Promise.all(kit.materialIds.map((id) => ctx.db.get(id)));
  return [...new Set(materials.flatMap((m) => (m ? formulaInputs(m.formula) : [])))];
}

/** Makes the job's kit lines match its added kits: new materials are added, shared ones add up, and those no kit needs any more are removed.
 *  A person's own quantity and supplier on a line stay. A material removed by hand stays away (`excluded`). */
export async function syncKitLines(ctx: MutationCtx, p: Doc<"opportunities">, takeoff: Doc<"takeoffs">) {
  const excluded = new Set<string>(takeoff.excluded ?? []);
  const needs = new Map<Id<"materials">, Map<string, number>>();
  for (const entry of takeoff.kits ?? []) {
    const kit = await ctx.db.get(entry.kitId);
    if (!kit) continue;
    const amounts = { ...entry.numbers, ...(entry.fromQuote ? { [entry.fromQuote.key]: entry.fromQuote.value } : {}) };
    for (const id of new Set(kit.materialIds)) {
      if (excluded.has(id)) continue;
      const mine = needs.get(id) ?? new Map<string, number>();
      for (const [key, value] of Object.entries(amounts)) mine.set(key, (mine.get(key) ?? 0) + value);
      needs.set(id, mine);
    }
  }
  const existing = await ctx.db.query("takeoffLines").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(500);
  /** Every measurement the formula reads, at 0 where no kit gave it, so the job's old typed measurements never leak in. */
  const measuresFor = (formula: string, amounts: Map<string, number>) => Object.fromEntries(formulaInputs(formula).map((k) => [k, Math.round((amounts.get(k) ?? 0) * 1000) / 1000]));
  const worked = (l: Pick<Doc<"takeoffLines">, "formula" | "wastagePercent" | "rounding">, measures: Record<string, number>) => {
    const r = lineQuantity({ formula: l.formula, wastagePercent: l.wastagePercent, rounding: l.rounding, inputs: { ...takeoff.inputs, ...measures } });
    return r.ok ? { calcQty: r.qty, calcError: undefined } : { calcQty: undefined, calcError: r.error };
  };
  const have = new Set<Id<"materials">>();
  for (const l of existing) {
    const amounts = l.materialId ? needs.get(l.materialId) : undefined;
    if (amounts) {
      have.add(l.materialId!);
      const measures = measuresFor(l.formula, amounts);
      await ctx.db.patch(l._id, { fromKits: true, measures, ...worked(l, measures) });
    } else if (l.fromKits) await ctx.db.delete(l._id);
  }
  let position = existing.reduce((n, l) => Math.max(n, l.position + 1), 0);
  const known = await suppliersMap(ctx, p.businessId);
  for (const [id, amounts] of needs) {
    if (have.has(id)) continue;
    const m = await ctx.db.get(id);
    if (m === null || m.businessId !== p.businessId) continue;
    const measures = measuresFor(m.formula, amounts);
    const { calcQty, calcError } = worked(m, measures);
    await ctx.db.insert("takeoffLines", {
      businessId: p.businessId, opportunityId: p._id, position: position++, ...materialSnapshot(m, known), notes: "", fromKits: true, measures,
      ...(calcError === undefined ? { calcQty } : { calcError }),
    });
  }
}

export type SoldLine = Awaited<ReturnType<typeof approvedQuoteLines>>["lines"][number];

/** The default kits (client feedback, 2026-12-29) the approved quote's lines bring from their products in Products & Services, minus those
 *  already on the line or offered before. `auto`: the quote sizes the kit fully, so it is added by itself; otherwise it is a suggestion with
 *  boxes for the numbers the quote lacks, as the picker asks for them. */
export async function defaultKitPlan(ctx: QueryCtx, p: Doc<"opportunities">, takeoff: Doc<"takeoffs"> | null, lines: SoldLine[]) {
  const done = new Set([...(takeoff?.offered ?? []), ...(takeoff?.kits ?? [])].map((o) => `${o.quoteLineId ?? ""}|${o.kitId}`));
  const out: { line: SoldLine; kit: Doc<"materialKits">; uses: string[]; auto: boolean }[] = [];
  const kitCache = new Map<Id<"materialKits">, { kit: Doc<"materialKits">; uses: string[] } | null>();
  for (const line of lines) {
    const item = await ctx.db.query("catalogueItems").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", p.businessId).eq("nameKey", nameKeyOf(line.product))).first();
    for (const kitId of item?.defaultKitIds ?? []) {
      if (done.has(`${line.id}|${kitId}`)) continue;
      if (!kitCache.has(kitId)) {
        const kit = await ctx.db.get(kitId);
        kitCache.set(kitId, kit && kit.businessId === p.businessId ? { kit, uses: await kitUses(ctx, kit) } : null);
      }
      const k = kitCache.get(kitId);
      if (!k) continue;
      const key = quoteInput(line.unit, k.uses);
      const sized = k.uses.length === 0 || (key !== null && line.quantity > 0);
      out.push({ line, kit: k.kit, uses: k.uses, auto: sized && k.uses.every((u) => u === key) });
    }
  }
  return out;
}
