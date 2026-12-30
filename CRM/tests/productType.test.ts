/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { productTypeOf } from "../../convex/crm/lib/catalogue";
import { groupByType } from "../lib/line-suggest";
import { seeded } from "./pipelineSeed";

type World = Awaited<ReturnType<typeof seeded>>;
const base = { description: "", kind: "service" as const, taxExempt: false, available: true, customersSelectQuantity: false, unitPriceCents: 800 };
const add = (w: World, name: string, over: Record<string, unknown> = {}) => w.office.mutation(api.crm.catalogue.save, { businessId: w.qft, ...base, name, ...over });

describe("An item's product type (D-260)", () => {
  it("is read from the client's names", () => {
    expect(productTypeOf("10.01 RP - AG Budget Friendly Install - Olive Natural [299 SF & UNDER]")).toBe("AG Budget Friendly Install");
    expect(productTypeOf("1.01 RP - DEMO [299 SF & UNDER]")).toBe("Demo");
    expect(productTypeOf("3.02 RP - DEMO AND REGRADE [300 - 699 SF]")).toBe("Demo and Regrade");
    expect(productTypeOf('2.01 RP - Additional 2" of Demo [299 SF & UNDER]')).toBe('Additional 2" of Demo');
    expect(productTypeOf("99.01 Low Voltage Lighting - Run Loose Line")).toBe("Low Voltage Lighting");
    expect(productTypeOf("97.03 RP - Add Ons - Wireless Pet Fence")).toBe("Add Ons");
  });
  it("is the one set on the item when there is one", () => {
    expect(productTypeOf("10.01 RP - AG Budget Friendly Install - Olive Natural", "  Artificial  Grass ")).toBe("Artificial Grass");
  });
  it("is Other for a name that does not say one", () => {
    expect(productTypeOf("10.01 Olive Natural install")).toBe("Other");
    expect(productTypeOf("Retaining wall")).toBe("Other");
    expect(productTypeOf("Paver patio install")).toBe("Other");
  });
});

describe("Product types on the list and in the Name box (D-260)", () => {
  async function world() {
    const w = await seeded();
    await add(w, "1.01 RP - DEMO [299 SF & UNDER]");
    await add(w, "1.02 RP - DEMO [300 - 699 SF]");
    await add(w, "10.01 RP - AG Budget Friendly Install - Olive Natural [299 SF & UNDER]");
    await add(w, "9.01 RP - AG Budget Friendly Install - Cali's Finest [299 SF & UNDER]");
    await add(w, "99.01 Low Voltage Lighting - Run Loose Line", { available: false });
    return w;
  }

  it("lists the types in the list's order with their counts, and filters by one", async () => {
    const w = await world();
    const all = await w.office.query(api.crm.catalogue.list, { businessId: w.qft, search: "", page: 1 });
    expect(all.productTypes).toEqual([{ name: "Demo", count: 2 }, { name: "AG Budget Friendly Install", count: 2 }, { name: "Low Voltage Lighting", count: 1 }]);
    const demo = await w.office.query(api.crm.catalogue.list, { businessId: w.qft, search: "", page: 1, productType: "Demo" });
    expect(demo.rows.map((r) => r.name)).toEqual(["1.01 RP - DEMO [299 SF & UNDER]", "1.02 RP - DEMO [300 - 699 SF]"]);
    expect(demo.rows[0].productType).toBe("Demo");
  });

  it("offers only available items' types to the Name box, and their items", async () => {
    const w = await world();
    expect(await w.sales.query(api.crm.lineService.productTypes, { businessId: w.qft, from: "quotes" })).toEqual([{ name: "Demo", count: 2 }, { name: "AG Budget Friendly Install", count: 2 }]);
    const ag = await w.sales.query(api.crm.lineService.suggest, { businessId: w.qft, search: "", from: "quotes", productType: "AG Budget Friendly Install" });
    expect(ag.map((r) => r.name).sort()).toEqual(["10.01 RP - AG Budget Friendly Install - Olive Natural [299 SF & UNDER]", "9.01 RP - AG Budget Friendly Install - Cali's Finest [299 SF & UNDER]"]);
    const olive = await w.sales.query(api.crm.lineService.suggest, { businessId: w.qft, search: "olive", from: "requests", productType: "Demo" });
    expect(olive).toEqual([]);
  });

  it("keeps a type set by hand, finds the item by it, and forgets it when it is what the name says", async () => {
    const w = await world();
    const id = await add(w, "Paver patio install", { productType: " Pavers " });
    expect((await w.office.query(api.crm.catalogue.get, { id }))!.productType).toBe("Pavers");
    const found = await w.office.query(api.crm.catalogue.list, { businessId: w.qft, search: "pavers", page: 1 });
    expect(found.rows.map((r) => r.name)).toEqual(["Paver patio install"]);
    // Saving without the field keeps it.
    await w.office.mutation(api.crm.catalogue.save, { id, businessId: w.qft, ...base, name: "Paver patio install" });
    expect((await w.office.query(api.crm.catalogue.get, { id }))!.productType).toBe("Pavers");
    const demo = await add(w, "1.03 RP - DEMO [700 - 999 SF]", { productType: "Demo" });
    expect((await w.office.query(api.crm.catalogue.get, { id: demo }))!.productType).toBe("");
    await expect(add(w, "Long one", { productType: "x".repeat(81) })).rejects.toThrow(/product type is longer/);
  });

  it("groups typed matches under their types, best match's type first", () => {
    const s = (name: string, productType: string) => ({ name, unit: "each", priceCents: 1, description: "", productType });
    const out = groupByType([s("a1", "A"), s("b1", "B"), s("a2", "A")]);
    expect(out.map((x) => [x.item.name, x.heading])).toEqual([["a1", "A"], ["a2", null], ["b1", "B"]]);
    expect(groupByType([s("a1", "A"), s("a2", "A")]).every((x) => x.heading === null)).toBe(true);
  });
});
