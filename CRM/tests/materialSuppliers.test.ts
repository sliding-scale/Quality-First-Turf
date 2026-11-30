/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { NOW, seeded } from "./pipelineSeed";

/* Linking and unlinking a material's suppliers on their own, from the Stock page. */

type World = Awaited<ReturnType<typeof seeded>>;
const supplier = (w: World, name: string) =>
  w.office.mutation(api.crm.suppliers.save, { businessId: w.qft, name, contactName: "", phone: "", email: "", website: "", address: "", supplies: "", portalUrl: "", notes: "", active: true, now: NOW });
const material = (w: World, typed = "") =>
  w.admin.mutation(api.crm.materials.save, { businessId: w.qft, name: "Mulch", sku: "", category: "", unit: "cubic yard", supplier: typed, sizeDetails: "", formula: "1", wastagePercent: 0, rounding: "up", costCents: 500, inStock: 4, now: NOW });

describe("a material's suppliers, linked on their own", () => {
  it("links suppliers in order and unlinks them, leaving the rest of the material alone", async () => {
    const w = await seeded();
    const [a, b] = [await supplier(w, "Alpha"), await supplier(w, "Beta")];
    const id = await material(w);
    await w.office.mutation(api.crm.materials.setSuppliers, { id, suppliers: [{ supplierId: b }, { supplierId: a, leadTimeDays: 3 }], now: NOW });
    const got = (await w.office.query(api.crm.materials.one, { id }))!;
    expect(got.material.supplier).toBe("Beta");
    expect(got.material.suppliers.map((s) => [s.name, s.leadTimeDays])).toEqual([["Beta", null], ["Alpha", 3]]);
    expect(got.material).toMatchObject({ costCents: 500, inStock: 4, unit: "cubic yard" });
    await w.office.mutation(api.crm.materials.setSuppliers, { id, suppliers: [], now: NOW });
    expect((await w.office.query(api.crm.materials.one, { id }))!.material).toMatchObject({ supplier: "", suppliers: [] });
  });

  it("keeps a typed name until it is removed on purpose", async () => {
    const w = await seeded();
    const id = await material(w, "TurfCo");
    await w.office.mutation(api.crm.materials.setSuppliers, { id, suppliers: [], now: NOW });
    expect((await w.office.query(api.crm.materials.one, { id }))!.material.supplier).toBe("TurfCo");
    await w.office.mutation(api.crm.materials.setSuppliers, { id, suppliers: [], removeTyped: true, now: NOW });
    expect((await w.office.query(api.crm.materials.one, { id }))!.material.supplier).toBe("");
  });

  it("refuses someone who may only look, and a supplier listed twice", async () => {
    const w = await seeded();
    const a = await supplier(w, "Alpha");
    const id = await material(w);
    await expect(w.sales.mutation(api.crm.materials.setSuppliers, { id, suppliers: [{ supplierId: a }], now: NOW })).rejects.toThrow(/can view/);
    await expect(w.office.mutation(api.crm.materials.setSuppliers, { id, suppliers: [{ supplierId: a }, { supplierId: a }], now: NOW })).rejects.toThrow(/once/);
    expect((await w.sales.query(api.crm.materials.one, { id }))!.canEdit).toBe(false);
  });
});
