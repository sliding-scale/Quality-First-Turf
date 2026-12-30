import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireProject } from "./lib/access";
import { allows } from "./lib/permissions";
import { emptyInputs, lineQuantity, summarize, TAKEOFF_INPUTS } from "./lib/takeoff";
import { approvedQuoteLines, defaultKitPlan, kitUses, quoteInput, syncKitLines, visitMeasurements, type SoldLine } from "./lib/takeoffKits";
import { freeStockFor } from "./lib/stock";
import { materialSnapshot, pickSupplier, suppliersMap } from "./lib/supplierData";
import { supplierResolver, termsFor } from "./lib/suppliers";
import { nameKeyOf } from "./lib/catalogue";

/** A project's material takeoff (PRD 4.2, plan 2026-11-19-takeoff): the measurements, the materials with the quantity each formula works out, and
 *  the requirements summary. It is Preplanning work, so it follows the Preplanning module whatever stage the project is at. A line is a labelled
 *  snapshot of its material; changing the catalogue later changes no takeoff until someone refreshes the line. */

async function projectOf(ctx: QueryCtx, id: Id<"opportunities">, need: "view" | "edit") {
  const p = await ctx.db.get(id);
  if (p === null || p.outcome !== "won") throw new ConvexError("That project is not ready for a takeoff yet. It needs to be Closed Won.");
  const staff = await requireProject(ctx, p, "pipelinePreplanning", need);
  return { p, staff };
}

async function takeoffOf(ctx: QueryCtx, id: Id<"opportunities">) {
  return ctx.db.query("takeoffs").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).unique();
}
async function linesOf(ctx: QueryCtx, id: Id<"opportunities">) {
  return ctx.db.query("takeoffLines").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(500);
}

/** The measurements as every formula input, missing ones as zero. */
function inputsOf(t: Doc<"takeoffs"> | null): Record<string, number> {
  return { ...emptyInputs(), ...(t?.inputs ?? {}) };
}

export const get = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, args) => {
    const p = await ctx.db.get(args.id);
    if (p === null || p.outcome !== "won") return null;
    const staff = await requireProject(ctx, p, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const t = await takeoffOf(ctx, p._id);
    const rows = await linesOf(ctx, p._id);
    const stock = await freeStockFor(ctx, p._id, rows);
    const supplierOf = supplierResolver(await suppliersMap(ctx, p.businessId));
    const lines = await Promise.all(rows.map(async (l) => ({
      id: l._id, name: l.name, category: l.category ?? (l.materialId ? (await ctx.db.get(l.materialId))?.category ?? "" : ""), sku: l.sku, unit: l.unit, formula: l.formula, wastagePercent: l.wastagePercent, calcQty: l.calcQty ?? null, calcError: l.calcError ?? null,
      qtyOverride: l.qtyOverride ?? null, qty: l.qtyOverride ?? l.calcQty ?? 0, unitCostCents: costs ? l.unitCostCents ?? null : null, supplier: l.supplier,
      leadTimeDays: l.leadTimeDays ?? null, notes: l.notes, materialId: l.materialId ?? null, supplierId: l.supplierId ?? null,
      // Who it is bought from today, for putting one supplier's lines together; `supplier` stays as written (D-139).
      supplierGroup: supplierOf(l).name, measures: l.measures ?? null,
      // What is in the yard, and how much of it is free for this job after the jobs ahead of it (D-138). null: not tracked.
      onHand: stock.get(l._id)!.onHand, inStock: stock.get(l._id)!.free,
    })));
    const sold = await approvedQuoteLines(ctx, p._id);
    const kits = await Promise.all((t?.kits ?? []).map(async (k) => ({
      kitId: k.kitId, quoteLineId: k.quoteLineId ?? null, name: (await ctx.db.get(k.kitId))?.name ?? "A removed kit", service: k.service ?? "", fromQuote: k.fromQuote ?? null, numbers: k.numbers,
    })));
    // Default kits from the quote lines' products (client feedback, 2026-12-29): the ones the quote sizes are added by `applyDefaultKits`, the rest are suggested.
    const plan = await defaultKitPlan(ctx, p, t, sold.lines);
    const summary = summarize(lines.map((l) => ({ name: l.name, unit: l.unit, qty: l.qty, unitCostCents: l.unitCostCents, supplier: l.supplierGroup, leadTimeDays: l.leadTimeDays, inStock: l.inStock })));
    return {
      inputs: inputsOf(t), saved: t !== null, updatedAt: t?.updatedAt ?? null, updatedByName: t?.updatedByName ?? null, suggested: await visitMeasurements(ctx, p), stockUsedAt: t?.stockUsedAt ?? null,
      lines, summary, kits, kitDefaultsPending: plan.filter((d) => d.auto).length,
      kitSuggestions: plan.filter((d) => !d.auto).map((d) => ({ quoteLineId: d.line.id, kitId: d.kit._id })), quote: sold.quote ? { number: sold.quote.number, lines: sold.lines } : null, canSeeCosts: costs, inputList: TAKEOFF_INPUTS.map((i) => ({ key: i.key, label: i.label, unit: i.unit, group: i.group as string })),
    };
  },
});

/** Works every line out again from the measurements, unless the person typed their own quantity for it (that stays, and the worked-out one is still kept). */
async function recalc(ctx: MutationCtx, id: Id<"opportunities">, inputs: Record<string, number>) {
  for (const l of await linesOf(ctx, id)) {
    const r = lineQuantity({ formula: l.formula, wastagePercent: l.wastagePercent, rounding: l.rounding, inputs: { ...inputs, ...(l.measures ?? {}) } });
    await ctx.db.patch(l._id, r.ok ? { calcQty: r.qty, calcError: undefined } : { calcQty: undefined, calcError: r.error });
  }
}

export const saveInputs = mutation({
  args: { id: v.id("opportunities"), inputs: v.record(v.string(), v.number()), now: v.number() },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    const known = new Set<string>(TAKEOFF_INPUTS.map((i) => i.key));
    const clean: Record<string, number> = {};
    for (const [k, val] of Object.entries(args.inputs)) {
      if (!known.has(k)) throw new ConvexError(`"${k}" is not a measurement.`);
      if (!Number.isFinite(val) || val < 0 || val > 10_000_000) throw new ConvexError(`Check the ${k}.`);
      clean[k] = Math.round(val * 1000) / 1000;
    }
    const merged = { ...emptyInputs(), ...clean };
    const t = await takeoffOf(ctx, p._id);
    if (t) await ctx.db.patch(t._id, { inputs: merged, updatedAt: args.now, updatedByName: staff.name });
    else await ctx.db.insert("takeoffs", { businessId: p.businessId, opportunityId: p._id, inputs: merged, updatedAt: args.now, updatedByName: staff.name });
    await recalc(ctx, p._id, merged);
  },
});

export const addLine = mutation({
  args: { id: v.id("opportunities"), materialId: v.id("materials") },
  handler: async (ctx, args) => {
    const { p } = await projectOf(ctx, args.id, "edit");
    const m = await ctx.db.get(args.materialId);
    if (m === null || m.businessId !== p.businessId) throw new ConvexError("That material no longer exists.");
    const lines = await linesOf(ctx, p._id);
    if (lines.some((l) => l.materialId === m._id)) throw new ConvexError("That material is already on this takeoff.");
    const r = lineQuantity({ formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding, inputs: inputsOf(await takeoffOf(ctx, p._id)) });
    return ctx.db.insert("takeoffLines", {
      businessId: p.businessId, opportunityId: p._id, position: lines.length, ...materialSnapshot(m, await suppliersMap(ctx, p.businessId)), notes: "",
      ...(r.ok ? { calcQty: r.qty } : { calcError: r.error }),
    });
  },
});

/** Adds every material of a kit to the takeoff, worked out from the measurements. A material already on the takeoff is skipped (the same material is
 *  in several kits), and one deleted from the list since the kit was made is counted as missing. */
export const addKit = mutation({
  args: { id: v.id("opportunities"), kitId: v.id("materialKits") },
  handler: async (ctx, args) => {
    const { p } = await projectOf(ctx, args.id, "edit");
    const kit = await ctx.db.get(args.kitId);
    if (kit === null || kit.businessId !== p.businessId) throw new ConvexError("That kit no longer exists.");
    const lines = await linesOf(ctx, p._id);
    const have = new Set(lines.map((l) => l.materialId));
    const inputs = inputsOf(await takeoffOf(ctx, p._id));
    const known = await suppliersMap(ctx, p.businessId);
    let added = 0;
    let skipped = 0;
    let missing = 0;
    let position = lines.length;
    for (const materialId of kit.materialIds) {
      const m = await ctx.db.get(materialId);
      if (m === null || m.businessId !== p.businessId) { missing += 1; continue; }
      if (have.has(m._id)) { skipped += 1; continue; }
      const r = lineQuantity({ formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding, inputs });
      await ctx.db.insert("takeoffLines", { businessId: p.businessId, opportunityId: p._id, position: position++, ...materialSnapshot(m, known), notes: "", ...(r.ok ? { calcQty: r.qty } : { calcError: r.error }) });
      have.add(m._id);
      added += 1;
    }
    return { added, skipped, missing };
  },
});

export const updateLine = mutation({
  args: {
    lineId: v.id("takeoffLines"),
    /** `null` clears the person's own quantity, so the worked-out one is used again. */
    qtyOverride: v.union(v.number(), v.null()), supplier: v.string(), leadTimeDays: v.union(v.number(), v.null()),
    /** A supplier from the list; `null`: the typed name; left out: the line's link stays while the name does (D-139). */
    supplierId: v.optional(v.union(v.id("suppliers"), v.null())),
    unitCostCents: v.union(v.number(), v.null()), notes: v.string(),
    /** Drops the line's own amounts, so it follows the job's measurements again (D-137). */
    useJobMeasurements: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const l = await ctx.db.get(args.lineId);
    if (l === null) throw new ConvexError("That line no longer exists.");
    const { staff } = await projectOf(ctx, l.opportunityId, "edit");
    if (args.qtyOverride !== null && (!Number.isFinite(args.qtyOverride) || args.qtyOverride < 0 || args.qtyOverride > 10_000_000)) throw new ConvexError("Check the quantity.");
    if (args.leadTimeDays !== null && (!Number.isInteger(args.leadTimeDays) || args.leadTimeDays < 0 || args.leadTimeDays > 365)) throw new ConvexError("The lead time is between 0 and 365 days.");
    if (args.unitCostCents !== null && (!Number.isInteger(args.unitCostCents) || args.unitCostCents < 0)) throw new ConvexError("Check the cost.");
    const costs = allows(staff.levels.prices, "view");
    let reset = {};
    if (args.useJobMeasurements && l.measures) {
      const r = lineQuantity({ formula: l.formula, wastagePercent: l.wastagePercent, rounding: l.rounding, inputs: inputsOf(await takeoffOf(ctx, l.opportunityId)) });
      reset = { measures: undefined, ...(r.ok ? { calcQty: r.qty, calcError: undefined } : { calcQty: undefined, calcError: r.error }) };
    }
    const picked = await pickSupplier(ctx, l.businessId, l, args);
    // Someone who cannot see prices cannot type one, so a change of supplier brings that supplier's price with it (D-139).
    let price: { unitCostCents?: number } = costs ? { unitCostCents: args.unitCostCents ?? undefined } : {};
    const moved = picked.supplierId !== l.supplierId || (!picked.supplierId && nameKeyOf(picked.supplier) !== nameKeyOf(l.supplier));
    if (!costs && moved) {
      const m = l.materialId ? await ctx.db.get(l.materialId) : null;
      if (m) price = { unitCostCents: picked.supplierId ? termsFor(m, await suppliersMap(ctx, l.businessId), picked.supplierId).costCents : m.costCents };
    }
    await ctx.db.patch(l._id, {
      qtyOverride: args.qtyOverride ?? undefined, ...picked, leadTimeDays: args.leadTimeDays ?? undefined,
      ...price, notes: args.notes.trim().slice(0, 1000), ...reset,
    });
  },
});

/** Reads the material again (its formula, supplier, cost and lead time) and works the line out from its measurements. The person's own quantity is cleared. */
export const refreshLine = mutation({
  args: { lineId: v.id("takeoffLines") },
  handler: async (ctx, args) => {
    const l = await ctx.db.get(args.lineId);
    if (l === null) throw new ConvexError("That line no longer exists.");
    const { p } = await projectOf(ctx, l.opportunityId, "edit");
    const m = l.materialId ? await ctx.db.get(l.materialId) : null;
    if (m === null) throw new ConvexError("This material is no longer in the list, so there is nothing to refresh from.");
    const r = lineQuantity({ formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding, inputs: { ...inputsOf(await takeoffOf(ctx, p._id)), ...(l.measures ?? {}) } });
    await ctx.db.patch(l._id, { ...materialSnapshot(m, await suppliersMap(ctx, p.businessId)), qtyOverride: undefined, ...(r.ok ? { calcQty: r.qty, calcError: undefined } : { calcQty: undefined, calcError: r.error }) });
  },
});

/** Adds a kit to the job, or changes it when it is already there for the same quote line (D-154). The quote line gives the measurement
 *  matching its unit; `numbers` are the ones typed for the rest. */
export const setKit = mutation({
  args: { id: v.id("opportunities"), kitId: v.id("materialKits"), quoteLineId: v.optional(v.id("quoteLineItems")), numbers: v.record(v.string(), v.number()), now: v.number() },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    const kit = await ctx.db.get(args.kitId);
    if (kit === null || kit.businessId !== p.businessId) throw new ConvexError("That kit no longer exists.");
    const line = args.quoteLineId ? (await approvedQuoteLines(ctx, p._id)).lines.find((l) => l.id === args.quoteLineId) : undefined;
    if (args.quoteLineId && !line) throw new ConvexError("That line is not on the approved quote. Reload the page.");
    const entry = kitEntry(kit, await kitUses(ctx, kit), line, args.numbers);
    await putKits(ctx, p, staff.name, args.now, [{ entry, kit }]);
  },
});

type KitEntry = NonNullable<Doc<"takeoffs">["kits"]>[number];

/** A kit as it is stored on the job: sized by the quote line's quantity where its unit fits, and by the typed numbers for the rest. */
function kitEntry(kit: Doc<"materialKits">, uses: string[], line: SoldLine | undefined, typed: Record<string, number>): KitEntry {
  const key = line ? quoteInput(line.unit, uses) : null;
  const numbers: Record<string, number> = {};
  for (const [k, value] of Object.entries(typed)) {
    if (!uses.includes(k) || k === key) continue;
    if (!Number.isFinite(value) || value < 0 || value > 10_000_000) throw new ConvexError(`Check the ${k}.`);
    if (value > 0) numbers[k] = Math.round(value * 1000) / 1000;
  }
  const fromQuote = line && key ? { key, value: line.quantity } : undefined;
  if (uses.length > 0 && !(fromQuote && fromQuote.value > 0) && Object.keys(numbers).length === 0) throw new ConvexError("Enter at least one number this kit needs.");
  return { kitId: kit._id, ...(line ? { quoteLineId: line.id, service: line.name } : {}), ...(fromQuote ? { fromQuote } : {}), numbers };
}

/** Puts kits on the job (the same kit for the same line is changed, not doubled) and works the lines out once. A kit put on a quote line is
 *  recorded as offered, so the line's default kits never bring it back once it is removed. */
async function putKits(ctx: MutationCtx, p: Doc<"opportunities">, byName: string, now: number, add: { entry: KitEntry; kit: Doc<"materialKits"> }[]) {
  const t = await takeoffOf(ctx, p._id);
  const kits = [...(t?.kits ?? [])];
  let excluded = t?.excluded ?? [];
  const offered = [...(t?.offered ?? [])];
  for (const { entry, kit } of add) {
    const at = kits.findIndex((k) => k.kitId === kit._id && k.quoteLineId === entry.quoteLineId);
    if (at >= 0) kits[at] = entry;
    else kits.push(entry);
    excluded = excluded.filter((id) => !kit.materialIds.includes(id));
    if (entry.quoteLineId && !offered.some((o) => o.quoteLineId === entry.quoteLineId && o.kitId === kit._id)) offered.push({ quoteLineId: entry.quoteLineId, kitId: kit._id });
  }
  if (kits.length > 40) throw new ConvexError("A job can have up to 40 kits.");
  const stamp = { kits, excluded, offered: offered.slice(-200), updatedAt: now, updatedByName: byName };
  const id = t ? t._id : await ctx.db.insert("takeoffs", { businessId: p.businessId, opportunityId: p._id, inputs: {}, ...stamp });
  if (t) await ctx.db.patch(t._id, stamp);
  await syncKitLines(ctx, p, (await ctx.db.get(id))!);
}

/** Adds the default kits the approved quote fully sizes (client feedback, 2026-12-29), once per quote line: the Takeoff tab calls it when `get`
 *  reports some pending. Kits that need numbers the quote lacks are left as suggestions. */
export const applyDefaultKits = mutation({
  args: { id: v.id("opportunities"), now: v.number() },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    const t = await takeoffOf(ctx, p._id);
    const plan = (await defaultKitPlan(ctx, p, t, (await approvedQuoteLines(ctx, p._id)).lines)).filter((d) => d.auto);
    const room = Math.max(0, 40 - (t?.kits?.length ?? 0));
    const add = plan.slice(0, room).map((d) => ({ entry: kitEntry(d.kit, d.uses, d.line, {}), kit: d.kit }));
    if (add.length) await putKits(ctx, p, staff.name, args.now, add);
    return { added: add.length };
  },
});

/** "Not needed" on a suggested default kit: it is not offered for that line again. */
export const dismissDefaultKit = mutation({
  args: { id: v.id("opportunities"), kitId: v.id("materialKits"), quoteLineId: v.id("quoteLineItems"), now: v.number() },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    const t = await takeoffOf(ctx, p._id);
    const offered = [...(t?.offered ?? []).filter((o) => !(o.quoteLineId === args.quoteLineId && o.kitId === args.kitId)), { quoteLineId: args.quoteLineId, kitId: args.kitId }].slice(-200);
    if (t) await ctx.db.patch(t._id, { offered, updatedAt: args.now, updatedByName: staff.name });
    else await ctx.db.insert("takeoffs", { businessId: p.businessId, opportunityId: p._id, inputs: {}, offered, updatedAt: args.now, updatedByName: staff.name });
  },
});

/** Takes a kit off the job, with the materials no other kit on it needs. */
export const removeKit = mutation({
  args: { id: v.id("opportunities"), kitId: v.id("materialKits"), quoteLineId: v.optional(v.id("quoteLineItems")), now: v.number() },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    const t = await takeoffOf(ctx, p._id);
    if (!t) return;
    const kits = (t.kits ?? []).filter((k) => !(k.kitId === args.kitId && k.quoteLineId === args.quoteLineId));
    await ctx.db.patch(t._id, { kits, updatedAt: args.now, updatedByName: staff.name });
    await syncKitLines(ctx, p, (await ctx.db.get(t._id))!);
  },
});

export const removeLine = mutation({
  args: { lineId: v.id("takeoffLines") },
  handler: async (ctx, args) => {
    const l = await ctx.db.get(args.lineId);
    if (l === null) return;
    await projectOf(ctx, l.opportunityId, "edit");
    // A kit's material removed by hand stays away until the kit is added again.
    const t = l.fromKits && l.materialId ? await takeoffOf(ctx, l.opportunityId) : null;
    if (t) await ctx.db.patch(t._id, { excluded: [...new Set([...(t.excluded ?? []), l.materialId!])] });
    await ctx.db.delete(l._id);
  },
});
