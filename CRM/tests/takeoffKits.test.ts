/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { quoteInput, unitOfQuoteLine } from "../../convex/crm/lib/takeoffKits";
import { seeded } from "./pipelineSeed";
import { signedQuote } from "./quoteSeed";

/* The takeoff built from kits (user, 2026-11-30): each kit is sized by a line of the approved quote, with the numbers the quote lacks typed. */

const NOW = Date.UTC(2026, 10, 30);
type World = Awaited<ReturnType<typeof seeded>>;

describe("what a quote line measures", () => {
  it("reads the unit from the price list, or from the name", () => {
    expect(unitOfQuoteLine("RP - AG Budget Friendly Install - Players Choice [700-999]")).toBe("SF");
    expect(unitOfQuoteLine("10.01 RP - AG Standard Install - Malibu [300 - 699 SF]")).toBe("SF");
    expect(unitOfQuoteLine("Bender board per linear ft")).toBe("LF");
    expect(unitOfQuoteLine("Haul away")).toBeNull();
  });
  it("fills the kit's measurement that matches the unit, and nothing the kit does not use", () => {
    expect(quoteInput("SF", ["area", "perimeter"])).toBe("area");
    expect(quoteInput("LF", ["length", "perimeter"])).toBe("length");
    expect(quoteInput("LF", ["area", "perimeter"])).toBe("perimeter");
    expect(quoteInput("EA", ["quantity"])).toBe("quantity");
    expect(quoteInput("SF", ["length"])).toBeNull();
    expect(quoteInput(null, ["area"])).toBeNull();
  });
});

const material = (w: World, name: string, formula: string) =>
  w.admin.mutation(api.crm.materials.save, { businessId: w.qft, name, sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula, wastagePercent: 0, rounding: "up", now: NOW });
const kit = (w: World, name: string, materialIds: Id<"materials">[]) => w.admin.mutation(api.crm.materialKits.save, { businessId: w.qft, name, group: "", description: "", materialIds, now: NOW });
const item = (name: string, quantity: number) => ({ kind: "item" as const, name, description: "", quantity, unitPriceCents: 100, optional: false, selected: true });

async function sold() {
  const w = await seeded();
  const turf = await material(w, "Turf", "area / 100");
  const edge = await material(w, "Edging", "perimeter / 10");
  const turfKit = await kit(w, "Turf kit", [turf, edge]);
  const sandKit = await kit(w, "Sand kit", [turf]);
  await signedQuote(w, { lines: [item("AG Install front [300 - 699 SF]", 500), item("AG Install back [300 - 699 SF]", 400)] });
  await w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW });
  const get = async () => (await w.office.query(api.crm.takeoff.get, { id: w.project }))!;
  const [front, back] = (await get()).quote!.lines.map((l) => l.id);
  const set = (kitId: Id<"materialKits">, quoteLineId: Id<"quoteLineItems"> | undefined, numbers: Record<string, number> = {}) =>
    w.office.mutation(api.crm.takeoff.setKit, { id: w.project, kitId, ...(quoteLineId ? { quoteLineId } : {}), numbers, now: NOW });
  const lines = async () => (await get()).lines.map((l) => [l.name, l.qty]);
  return { ...w, turf, edge, turfKit, sandKit, front, back, get, set, lines };
}

describe("adding a kit", () => {
  it("starts empty when the sale is won, and lists the quote's lines with their units", async () => {
    const w = await sold();
    const t = await w.get();
    expect(t.lines).toEqual([]);
    expect(t.quote).toMatchObject({ number: 1 });
    expect(t.quote!.lines.map((l) => [l.name, l.quantity, l.unit])).toEqual([["AG Install front [300 - 699 SF]", 500, "SF"], ["AG Install back [300 - 699 SF]", 400, "SF"]]);
  });

  it("takes the size from the quote line and the rest from what is typed", async () => {
    const w = await sold();
    await w.set(w.turfKit, w.front, { perimeter: 90, area: 7 });
    expect(await w.lines()).toEqual([["Turf", 5], ["Edging", 9]]);
    expect((await w.get()).kits).toMatchObject([{ name: "Turf kit", service: "AG Install front [300 - 699 SF]", fromQuote: { key: "area", value: 500 }, numbers: { perimeter: 90 } }]);
  });

  it("adds up a material two lines need, changes a kit added again, and takes materials away with their kit", async () => {
    const w = await sold();
    await w.set(w.turfKit, w.front, { perimeter: 90 });
    await w.set(w.sandKit, w.back);
    expect(await w.lines()).toEqual([["Turf", 9], ["Edging", 9]]);
    await w.set(w.turfKit, w.front, { perimeter: 120 });
    expect(await w.lines()).toEqual([["Turf", 9], ["Edging", 12]]);
    await w.office.mutation(api.crm.takeoff.removeKit, { id: w.project, kitId: w.turfKit, quoteLineId: w.front, now: NOW });
    expect(await w.lines()).toEqual([["Turf", 4]]);
  });

  it("keeps a person's own quantity, and keeps a removed material away until its kit is added again", async () => {
    const w = await sold();
    await w.set(w.turfKit, w.front, { perimeter: 90 });
    const [turf, edge] = (await w.get()).lines;
    await w.office.mutation(api.crm.takeoff.updateLine, { lineId: turf.id as Id<"takeoffLines">, qtyOverride: 8, supplier: "", leadTimeDays: null, unitCostCents: null, notes: "" });
    await w.office.mutation(api.crm.takeoff.removeLine, { lineId: edge.id as Id<"takeoffLines"> });
    await w.set(w.sandKit, w.back);
    expect(await w.lines()).toEqual([["Turf", 8]]);
    await w.set(w.turfKit, w.front, { perimeter: 90 });
    expect(await w.lines()).toEqual([["Turf", 8], ["Edging", 9]]);
  });

  it("works without a quote line when the numbers are typed, and refuses a kit with no number at all", async () => {
    const w = await sold();
    await expect(w.set(w.turfKit, undefined)).rejects.toThrow(/at least one/);
    await w.set(w.turfKit, undefined, { area: 200, perimeter: 50 });
    expect(await w.lines()).toEqual([["Turf", 2], ["Edging", 5]]);
  });

  it("refuses a line of another quote and someone who may only look", async () => {
    const w = await sold();
    const other = await signedQuote(w, { lines: [item("Old", 1)] });
    const stale = await w.base.run(async (ctx) => {
      await ctx.db.patch(other, { createdAt: 1 });
      return (await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", other)).first())!._id;
    });
    await expect(w.set(w.turfKit, stale, { area: 1 })).rejects.toThrow(/approved quote/);
    await expect(w.sales.mutation(api.crm.takeoff.setKit, { id: w.project, kitId: w.turfKit, numbers: { area: 1 }, now: NOW })).rejects.toThrow();
  });
});
