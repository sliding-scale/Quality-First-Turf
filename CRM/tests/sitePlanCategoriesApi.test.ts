/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { groupByCategory } from "../../convex/crm/lib/sitePlanCategories";
import { seeded } from "./pipelineSeed";

/* Site plan item categories May edits herself (D-262): starting six saved once, add, rename, reorder, delete only when empty, and an
   item's own category. */

const row = (over: Record<string, unknown> = {}) => ({
  name: "Boxwood", botanical: "", size: "5 gal", kind: "shrub" as const, symbol: "round" as const, color: "green", spread: 2, active: true, ...over,
});

async function world() {
  const w = await seeded();
  const cats = (who = w.sales) => who.query(api.crm.sitePlanCategories.list, { businessId: w.qft });
  const items = () => w.sales.query(api.crm.sitePlanAssets.list, { businessId: w.qft });
  const save = (over: Record<string, unknown> = {}) => w.admin.mutation(api.crm.sitePlanAssets.save, { businessId: w.qft, ...row(over) } as never);
  return { ...w, cats, items, save };
}

describe("site plan item categories (D-262)", () => {
  it("starts with none saved, and the first change saves the six starting ones", async () => {
    const w = await world();
    expect(await w.cats()).toEqual([]);
    await w.admin.mutation(api.crm.sitePlanCategories.ensure, { businessId: w.qft });
    await w.admin.mutation(api.crm.sitePlanCategories.ensure, { businessId: w.qft });
    expect((await w.cats()).map((c) => c.name)).toEqual(["Trees", "Palms", "Shrubs", "Groundcover", "Lighting", "Features"]);
  });

  it("adds, renames and reorders; refuses a duplicate name and someone without Settings", async () => {
    const w = await world();
    const pots = await w.admin.mutation(api.crm.sitePlanCategories.add, { businessId: w.qft, name: "  Pots  and planters " });
    let cats = await w.cats();
    expect(cats.map((c) => c.name)).toEqual(["Trees", "Palms", "Shrubs", "Groundcover", "Lighting", "Features", "Pots and planters"]);
    await expect(w.admin.mutation(api.crm.sitePlanCategories.add, { businessId: w.qft, name: "trees" })).rejects.toThrow(/already exists/);
    await expect(w.installer.mutation(api.crm.sitePlanCategories.add, { businessId: w.qft, name: "Rocks" })).rejects.toThrow();
    await w.admin.mutation(api.crm.sitePlanCategories.move, { businessId: w.qft, id: pots, dir: -1 });
    const trees = cats.find((c) => c.key === "trees")!;
    await w.admin.mutation(api.crm.sitePlanCategories.rename, { businessId: w.qft, id: trees._id, name: "Shade trees" });
    cats = await w.cats();
    expect(cats.map((c) => c.name)).toEqual(["Shade trees", "Palms", "Shrubs", "Groundcover", "Lighting", "Pots and planters", "Features"]);
  });

  it("puts an item in its own category, keeps a category with items, and deletes an empty one", async () => {
    const w = await world();
    const pots = await w.admin.mutation(api.crm.sitePlanCategories.add, { businessId: w.qft, name: "Pots" });
    await w.save({ name: "Urn", kind: "feature", categoryId: pots });
    await w.save({ name: "Boxwood" });
    const cats = await w.cats();
    const groups = groupByCategory(await w.items(), cats);
    expect(groups.map((g) => [g.name, g.items.map((i) => i.name)])).toEqual([["Shrubs", ["Boxwood"]], ["Pots", ["Urn"]]]);
    await expect(w.admin.mutation(api.crm.sitePlanCategories.remove, { businessId: w.qft, id: pots })).rejects.toThrow(/lists 1 item/);
    const shrubs = cats.find((c) => c.key === "shrubs")!;
    await expect(w.admin.mutation(api.crm.sitePlanCategories.remove, { businessId: w.qft, id: shrubs._id })).rejects.toThrow(/lists 1 item/);
    const palms = cats.find((c) => c.key === "palms")!;
    await w.admin.mutation(api.crm.sitePlanCategories.remove, { businessId: w.qft, id: palms._id });
    expect((await w.cats()).map((c) => c.name)).not.toContain("Palms");
  });
});
