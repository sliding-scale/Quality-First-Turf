/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seeded } from "./pipelineSeed";
import { signedQuote } from "./quoteSeed";

/* Default kits on a product (client feedback, 2026-12-29): a product in Products & Services lists the kits it needs; on the Takeoff tab each
   approved-quote line of that product gets them once. A kit the quote cannot size stays a suggestion; one removed or dismissed never comes back. */

const NOW = Date.UTC(2026, 11, 29);
type World = Awaited<ReturnType<typeof seeded>>;
const FRONT = "AG Install front [300 - 699 SF]";

const material = (w: World, name: string, formula: string) =>
  w.admin.mutation(api.crm.materials.save, { businessId: w.qft, name, sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula, wastagePercent: 0, rounding: "up", now: NOW });
const kit = (w: World, name: string, materialIds: Id<"materials">[]) => w.admin.mutation(api.crm.materialKits.save, { businessId: w.qft, name, group: "", description: "", materialIds, now: NOW });
const product = (w: World, name: string, defaultKitIds?: Id<"materialKits">[]) =>
  w.office.mutation(api.crm.catalogue.save, { businessId: w.qft, name, description: "", kind: "service", unitPriceCents: 100, taxExempt: false, available: true, customersSelectQuantity: false, ...(defaultKitIds ? { defaultKitIds } : {}) });
const item = (name: string, quantity: number) => ({ kind: "item" as const, name, description: "", quantity, unitPriceCents: 100, optional: false, selected: true });

async function sold() {
  const w = await seeded();
  const turf = await material(w, "Turf", "area / 100");
  const edge = await material(w, "Edging", "perimeter / 10");
  const areaKit = await kit(w, "Area kit", [turf]);
  const edgeKit = await kit(w, "Edge kit", [turf, edge]);
  const productId = await product(w, FRONT, [areaKit, edgeKit]);
  await signedQuote(w, { lines: [item(FRONT, 500), item("Haul away", 1)] });
  await w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW });
  const get = async () => (await w.office.query(api.crm.takeoff.get, { id: w.project }))!;
  const front = (await get()).quote!.lines[0].id;
  const apply = () => w.office.mutation(api.crm.takeoff.applyDefaultKits, { id: w.project, now: NOW });
  return { ...w, turf, edge, areaKit, edgeKit, productId, get, front, apply };
}

describe("default kits on a product", () => {
  it("are chosen from the business's kits and read back", async () => {
    const w = await sold();
    expect((await w.office.query(api.crm.catalogue.kitOptions, { businessId: w.qft })).map((k) => k.name)).toEqual(["Area kit", "Edge kit"]);
    expect((await w.office.query(api.crm.catalogue.get, { id: w.productId }))!.defaultKitIds).toEqual([w.areaKit, w.edgeKit]);
    // Saving without the field keeps them; an empty list clears them.
    await w.office.mutation(api.crm.catalogue.save, { id: w.productId, businessId: w.qft, name: FRONT, description: "x", kind: "service", unitPriceCents: 100, taxExempt: false, available: true, customersSelectQuantity: false });
    expect((await w.office.query(api.crm.catalogue.get, { id: w.productId }))!.defaultKitIds).toEqual([w.areaKit, w.edgeKit]);
    const foreign = await w.base.run((ctx) => ctx.db.insert("materialKits", { businessId: w.other, name: "Theirs", nameKey: "theirs", group: "", description: "", materialIds: [], createdAt: 1, updatedAt: 1 }));
    await expect(product(w, "Other", [foreign])).rejects.toThrow(/no longer exists/);
  });

  it("are added to the quote line once when the quote sizes them; the others stay suggestions", async () => {
    const w = await sold();
    let t = await w.get();
    expect(t.kitDefaultsPending).toBe(1);
    expect(t.kitSuggestions).toEqual([{ quoteLineId: w.front, kitId: w.edgeKit }]);
    expect(await w.apply()).toEqual({ added: 1 });
    t = await w.get();
    expect(t.kits).toMatchObject([{ kitId: w.areaKit, quoteLineId: w.front, fromQuote: { key: "area", value: 500 } }]);
    expect(t.lines.map((l) => [l.name, l.qty])).toEqual([["Turf", 5]]);
    expect(t.kitDefaultsPending).toBe(0);
    expect(t.kitSuggestions).toEqual([{ quoteLineId: w.front, kitId: w.edgeKit }]);
    expect(await w.apply()).toEqual({ added: 0 });
  });

  it("do not come back once removed or dismissed", async () => {
    const w = await sold();
    await w.apply();
    await w.office.mutation(api.crm.takeoff.removeKit, { id: w.project, kitId: w.areaKit, quoteLineId: w.front, now: NOW });
    expect(await w.apply()).toEqual({ added: 0 });
    expect((await w.get()).kits).toEqual([]);
    await w.office.mutation(api.crm.takeoff.dismissDefaultKit, { id: w.project, kitId: w.edgeKit, quoteLineId: w.front, now: NOW });
    expect((await w.get()).kitSuggestions).toEqual([]);
  });

  it("a suggestion added with its numbers, then removed, stays away", async () => {
    const w = await sold();
    await w.office.mutation(api.crm.takeoff.setKit, { id: w.project, kitId: w.edgeKit, quoteLineId: w.front, numbers: { perimeter: 90 }, now: NOW });
    expect((await w.get()).kitSuggestions).toEqual([]);
    await w.office.mutation(api.crm.takeoff.removeKit, { id: w.project, kitId: w.edgeKit, quoteLineId: w.front, now: NOW });
    expect((await w.get()).kitSuggestions).toEqual([]);
  });

  it("are applied only by someone who edits the takeoff", async () => {
    const w = await sold();
    await expect(w.sales.mutation(api.crm.takeoff.applyDefaultKits, { id: w.project, now: NOW })).rejects.toThrow();
  });
});
