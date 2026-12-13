/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { isLight, STARTER_ASSETS, SYMBOL_COLOR_KEYS } from "../../convex/crm/lib/sitePlanAssetStarter";
import { NOW, seeded } from "./pipelineSeed";

/* The site plan item list (Settings > Site plan items): starters added once, staff read, Settings edits, in-use items cannot be deleted. */

const NAMES = [
  "Cordyline", "Lilyturf", "Photinia", "Pygmy date palm", "Eugenia", "Podocarpus", "Creeping fig", "Fruitless olive tree",
  "Medjool palm", "Pineapple palm", "Path light", "Bullet light", "Transformer 500 W", "Pending selection",
];

const row = (over: Record<string, unknown> = {}) => ({
  name: "Boxwood", botanical: "Buxus", size: "5 gal", kind: "shrub" as const, symbol: "round" as const, color: "green", spread: 2, active: true, ...over,
});

async function world() {
  const w = await seeded();
  const list = (who = w.sales) => who.query(api.crm.sitePlanAssets.list, { businessId: w.qft });
  const ensure = (who = w.sales) => who.mutation(api.crm.sitePlanAssets.ensureStarter, { businessId: w.qft, now: NOW });
  const save = (over: Record<string, unknown> = {}, who = w.admin) => who.mutation(api.crm.sitePlanAssets.save, { businessId: w.qft, ...row(over) } as never);
  return { ...w, list, ensure, save };
}

describe("site plan items", () => {
  it("the starter rows use palette keys and known kinds", () => {
    expect(STARTER_ASSETS.map((a) => a.name)).toEqual(NAMES);
    for (const a of STARTER_ASSETS) expect(SYMBOL_COLOR_KEYS as readonly string[]).toContain(a.color);
    expect(isLight("path light") && isLight("bullet light") && isLight("well light") && isLight("transformer")).toBe(true);
    expect(isLight("shrub") || isLight("feature")).toBe(false);
  });

  it("starter list is added once", async () => {
    const w = await world();
    await w.ensure();
    const first = await w.list();
    expect(first.map((r) => r.name)).toEqual(NAMES);
    expect(first.every((r) => r.active && r.photoUrl === null)).toBe(true);
    await w.ensure();
    expect((await w.list()).length).toBe(14);
    for (const r of first) await w.admin.mutation(api.crm.sitePlanAssets.remove, { id: r._id });
    await w.ensure();
    expect(await w.list()).toEqual([]);
  });

  it("list is open to staff of the business, closed to another business", async () => {
    const w = await world();
    await w.ensure();
    expect((await w.list(w.installer)).length).toBe(14);
    await expect(w.list(w.outsider)).rejects.toThrow();
    await expect(w.outsider.mutation(api.crm.sitePlanAssets.ensureStarter, { businessId: w.qft, now: NOW })).rejects.toThrow();
  });

  it("save needs settings edit", async () => {
    const w = await world();
    await expect(w.save({}, w.sales)).rejects.toThrow();
    const id = await w.save();
    expect(id).toBeTruthy();
    const rows = await w.list();
    expect(rows.find((r) => r.name === "Boxwood")?.spread).toBe(2);
  });

  it("save checks name, size, spread and the row limit", async () => {
    const w = await world();
    await expect(w.save({ name: "  " })).rejects.toThrow();
    await expect(w.save({ name: "x".repeat(81) })).rejects.toThrow();
    await expect(w.save({ size: "x".repeat(41) })).rejects.toThrow();
    await expect(w.save({ spread: 0.4 })).rejects.toThrow();
    await expect(w.save({ spread: 60.5 })).rejects.toThrow();
    await expect(w.save({ spread: Number.NaN })).rejects.toThrow();
    await expect(w.save({ color: "chartreuse" })).rejects.toThrow();
    await w.save({ name: "x".repeat(80), size: "x".repeat(40), spread: 0.5 });
    await w.save({ name: "Big", spread: 60 });
    await w.base.run(async (ctx) => {
      for (let i = 0; i < 198; i++) await ctx.db.insert("sitePlanAssets", { businessId: w.qft, name: `F${i}`, size: "", kind: "shrub", symbol: "round", color: "green", spread: 2, active: true, position: 10 + i, updatedAt: 1, updatedByName: "x" });
    });
    await expect(w.save({ name: "One too many" })).rejects.toThrow(/200/);
  });

  it("save edits an existing row and keeps its position", async () => {
    const w = await world();
    const a = await w.save({ name: "A" });
    const b = await w.save({ name: "B" });
    await w.save({ id: a, name: "A2", active: false });
    const rows = await w.list();
    expect(rows.map((r) => r.name)).toEqual(["A2", "B"]);
    expect(rows[0]._id).toBe(a);
    expect(rows[1]._id).toBe(b);
  });

  describe("photo", () => {
    const store = (w: Awaited<ReturnType<typeof world>>, type = "image/png", bytes = 100) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)], { type })));
    const exists = (w: Awaited<ReturnType<typeof world>>, id: never) => w.base.run(async (ctx) => (await ctx.db.system.get(id)) !== null);

    it("an edit without photoId keeps the photo", async () => {
      const w = await world();
      const photo = await store(w);
      const id = await w.save({ photoId: photo });
      await w.save({ id, name: "Renamed" });
      const r = (await w.list())[0];
      expect(r.photoId).toBe(photo);
      expect(r.photoUrl).not.toBeNull();
      expect(await exists(w, photo as never)).toBe(true);
    });

    it("removePhoto clears it and deletes the file", async () => {
      const w = await world();
      const photo = await store(w);
      const id = await w.save({ photoId: photo });
      await w.save({ id, removePhoto: true });
      expect((await w.list())[0].photoId).toBeUndefined();
      expect(await exists(w, photo as never)).toBe(false);
    });

    it("replacing deletes the old file", async () => {
      const w = await world();
      const a = await store(w);
      const b = await store(w);
      const id = await w.save({ photoId: a });
      await w.save({ id, photoId: b });
      expect((await w.list())[0].photoId).toBe(b);
      expect(await exists(w, a as never)).toBe(false);
      expect(await exists(w, b as never)).toBe(true);
    });

    it("refuses a non-image, a big file and a file another row uses", async () => {
      const w = await world();
      await expect(w.save({ photoId: await store(w, "application/pdf") })).rejects.toThrow(/image/i);
      await expect(w.save({ photoId: await store(w, "image/png", 10 * 1024 * 1024 + 1) })).rejects.toThrow(/10 MB/);
      const photo = await store(w);
      await w.save({ name: "A", photoId: photo });
      await expect(w.save({ name: "B", photoId: photo })).rejects.toThrow(/already/i);
      expect((await w.list()).length).toBe(1);
    });
  });

  it("an inactive item still lists with active: false", async () => {
    const w = await world();
    await w.save({ name: "Gone", active: false });
    expect((await w.list()).find((r) => r.name === "Gone")?.active).toBe(false);
  });

  it("remove deletes an unused item", async () => {
    const w = await world();
    const id = await w.save({ name: "Unused" });
    await w.admin.mutation(api.crm.sitePlanAssets.remove, { id });
    expect(await w.list()).toEqual([]);
  });
  it("save checks the botanical name's length", async () => {
    const w = await world();
    await expect(w.save({ botanical: "x".repeat(121) })).rejects.toThrow(/120/);
    await w.save({ botanical: "x".repeat(120) });
  });

  /* Which plans use an item: a small index (sitePlanAssetUses) that sitePlan.save keeps, so remove need not read every plan. */
  describe("use index", () => {
    const P = { lat: 33.68, lng: -117.82 };
    const item = (id: string, assetId: unknown) => ({ id, assetId, at: P, rotation: 0 });
    /** A located plan on a new project of the business. */
    const planOn = (w: Awaited<ReturnType<typeof world>>, businessId = w.qft, items?: unknown[]) => w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      const client = (await ctx.db.query("clients").collect()).find((c) => c.businessId === businessId)!;
      const opp = await ctx.db.insert("opportunities", { businessId, clientId: client._id, code: "TST-X", title: "T", pipeline: "Sales", stage: "Onsite Consultation", requestedAt: NOW, owner: "Unassigned", searchText: "T" });
      const plan = await ctx.db.insert("sitePlans", { businessId, opportunityId: opp, address: "x", center: P, zoom: 20, locatedBy: "manual", shapes: [], updatedAt: 1, updatedBy: by, ...(items ? { items: items as never } : {}) });
      return { opp, plan };
    });
    const saveItems = (w: Awaited<ReturnType<typeof world>>, opp: unknown, items: unknown[]) => w.sales.mutation(api.crm.sitePlan.save, { id: opp as never, shapes: [], house: null, zoom: 20, items: items as never });
    const uses = (w: Awaited<ReturnType<typeof world>>) => w.base.run(async (ctx) => (await ctx.db.query("sitePlanAssetUses").collect()).map((u) => ({ assetId: u.assetId, planId: u.planId, businessId: u.businessId })));
    const remove = (w: Awaited<ReturnType<typeof world>>, id: unknown) => w.admin.mutation(api.crm.sitePlanAssets.remove, { id: id as never });

    it("save writes one row per distinct item used", async () => {
      const w = await world();
      const a = await w.save({ name: "A" });
      const b = await w.save({ name: "B" });
      const { opp, plan } = await planOn(w);
      await saveItems(w, opp, [item("i1", a), item("i2", a), item("i3", b)]);
      const rows = await uses(w);
      expect(rows.map((r) => r.assetId).sort()).toEqual([a, b].sort());
      expect(rows.every((r) => r.planId === plan && r.businessId === w.qft)).toBe(true);
    });

    it("a re-save replaces the plan's rows; a save without items leaves them", async () => {
      const w = await world();
      const a = await w.save({ name: "A" });
      const b = await w.save({ name: "B" });
      const { opp } = await planOn(w);
      await saveItems(w, opp, [item("i1", a)]);
      await saveItems(w, opp, [item("i2", b)]);
      expect((await uses(w)).map((r) => r.assetId)).toEqual([b]);
      await w.sales.mutation(api.crm.sitePlan.save, { id: opp, shapes: [], house: null, zoom: 20 });
      expect((await uses(w)).map((r) => r.assetId)).toEqual([b]);
      await saveItems(w, opp, []);
      expect(await uses(w)).toEqual([]);
    });

    it("remove refuses an item in use with the count from the index", async () => {
      const w = await world();
      const id = await w.save({ name: "Used" });
      const one = await planOn(w);
      const two = await planOn(w);
      await planOn(w);
      await saveItems(w, one.opp, [item("i1", id)]);
      await saveItems(w, two.opp, [item("i1", id), item("i2", id)]);
      await expect(remove(w, id)).rejects.toThrow("Used on 2 site plans. Make it inactive instead.");
      await expect(w.sales.mutation(api.crm.sitePlanAssets.remove, { id })).rejects.toThrow();
      expect((await w.list()).some((r) => r._id === id)).toBe(true);
      await saveItems(w, two.opp, []);
      await expect(remove(w, id)).rejects.toThrow("Used on 1 site plan. Make it inactive instead.");
    });

    it("remove deletes an item no plan uses", async () => {
      const w = await world();
      const id = await w.save({ name: "Unused" });
      const { opp } = await planOn(w);
      await saveItems(w, opp, [item("i1", id)]);
      await saveItems(w, opp, []);
      await remove(w, id);
      expect(await w.list()).toEqual([]);
    });

    it("another business's plan using the same id is not counted", async () => {
      const w = await world();
      const id = await w.save({ name: "Shared id" });
      await planOn(w, w.other, [item("i", id)]);
      await w.base.mutation(internal.crm.sitePlanAssets.backfillAssetUses, {});
      await remove(w, id);
      expect(await w.list()).toEqual([]);
    });

    it("backfill builds rows from plans saved before the index, and can run again", async () => {
      const w = await world();
      const a = await w.save({ name: "A" });
      const b = await w.save({ name: "B" });
      const one = await planOn(w, w.qft, [item("i1", a), item("i2", a)]);
      const two = await planOn(w, w.qft, [item("i1", a), item("i2", b)]);
      await planOn(w);
      expect(await uses(w)).toEqual([]);
      const first = await w.base.mutation(internal.crm.sitePlanAssets.backfillAssetUses, {});
      expect(first).toMatchObject({ isDone: true });
      await w.base.mutation(internal.crm.sitePlanAssets.backfillAssetUses, {});
      const rows = (await uses(w)).map((r) => `${r.planId}:${r.assetId}`).sort();
      expect(rows).toEqual([`${one.plan}:${a}`, `${two.plan}:${a}`, `${two.plan}:${b}`].sort());
      await expect(remove(w, a)).rejects.toThrow("Used on 2 site plans.");
    });

    it("backfill goes page by page", async () => {
      const w = await world();
      const a = await w.save({ name: "A" });
      for (let i = 0; i < 3; i++) await planOn(w, w.qft, [item("i1", a)]);
      const first = await w.base.mutation(internal.crm.sitePlanAssets.backfillAssetUses, { batch: 2, schedule: false });
      expect(first).toMatchObject({ isDone: false, plans: 2 });
      const second = await w.base.mutation(internal.crm.sitePlanAssets.backfillAssetUses, { batch: 2, cursor: first.continueCursor, schedule: false });
      expect(second).toMatchObject({ isDone: true, plans: 1 });
      expect(await uses(w)).toHaveLength(3);
    });
  });
});
