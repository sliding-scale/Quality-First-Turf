/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { internal } from "../../convex/_generated/api";
import { CONSTRUCTION_KITS, CONSTRUCTION_MATERIALS } from "../../convex/crm/lib/constructionStarter";
import { formulaInputs, formulaProblem } from "../../convex/crm/lib/formula";
import { emptyInputs, lineQuantity } from "../../convex/crm/lib/takeoff";
import { seeded } from "./pipelineSeed";

/* Demo materials and kits for Quality First Turf Construction (user, 2026-12-14): placeholders to test and demo the takeoff with, every name
   marked "(demo)", until the client sends their own. */

describe("construction demo starter", () => {
  it("marks every material and kit as a demo, with unique names", () => {
    for (const m of CONSTRUCTION_MATERIALS) expect(m.name, m.name).toMatch(/\(demo\)$/);
    for (const k of CONSTRUCTION_KITS) expect(k.name, k.name).toMatch(/\(demo\)$/);
    const names = CONSTRUCTION_MATERIALS.map((m) => m.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(CONSTRUCTION_KITS.map((k) => k.name)).size).toBe(CONSTRUCTION_KITS.length);
  });

  it("reads every formula, uses only known measurements, and lists only materials that exist", () => {
    const known = new Set(Object.keys(emptyInputs()));
    for (const m of CONSTRUCTION_MATERIALS) {
      expect(formulaProblem(m.formula), m.name).toBeNull();
      for (const i of formulaInputs(m.formula)) expect(known.has(i), `${m.name} uses ${i}`).toBe(true);
    }
    const names = new Set(CONSTRUCTION_MATERIALS.map((m) => m.name));
    for (const k of CONSTRUCTION_KITS) {
      expect(k.items.length, k.name).toBeGreaterThan(0);
      for (const i of k.items) expect(names.has(i), `${k.name} lists ${i}`).toBe(true);
    }
  });

  it("works out sensible amounts", () => {
    const m = CONSTRUCTION_MATERIALS.find((x) => x.name === "Concrete pavers (demo)")!;
    const r = lineQuantity({ formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding, inputs: { ...emptyInputs(), area: 400 } });
    expect(r.ok && r.qty).toBe(440);
  });

  it("loads for a business by its slug, once", async () => {
    const w = await seeded();
    const slug = await w.base.run(async (ctx) => (await ctx.db.get(w.other))!.slug);
    const first = await w.base.mutation(internal.crm.materialKits.loadStarterFor, { businessSlug: slug, set: "construction" });
    expect(first).toMatchObject({ materialsAdded: CONSTRUCTION_MATERIALS.length, kitsAdded: CONSTRUCTION_KITS.length });
    const again = await w.base.mutation(internal.crm.materialKits.loadStarterFor, { businessSlug: slug, set: "construction" });
    expect(again).toMatchObject({ materialsAdded: 0, kitsAdded: 0 });
    const kits = await w.base.run((ctx) => ctx.db.query("materialKits").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", w.other)).collect());
    expect(kits.every((k) => /\(demo\)$/.test(k.name))).toBe(true);
  });
});
