/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { kitsFromCsv, materialsFromCsv } from "../../convex/crm/lib/materialCsv";
import { seeded } from "./pipelineSeed";

/* Bulk add materials and kits from a CSV file (client feedback, 2026-12-29): a dry run first, then the import; a name already in the list is
   updated (materials) or has its lines replaced (kits); every row that cannot be used comes back with its line and reason. */

const NOW = Date.UTC(2026, 11, 29);
type World = Awaited<ReturnType<typeof seeded>>;

const material = (w: World, name: string, over: Record<string, unknown> = {}) =>
  w.office.mutation(api.crm.materials.save, { businessId: w.qft, name, sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula: "area / 100", wastagePercent: 0, rounding: "up" as const, now: NOW, ...over });
const importMaterials = (w: World, text: string, dryRun: boolean) =>
  w.office.mutation(api.crm.materials.importRows, { businessId: w.qft, rows: materialsFromCsv(text).rows, dryRun, now: NOW });
const importKits = (w: World, text: string, dryRun: boolean) =>
  w.office.mutation(api.crm.materialKits.importRows, { businessId: w.qft, kits: kitsFromCsv(text).kits, dryRun, now: NOW });
const all = (w: World) => w.office.query(api.crm.materials.all, { businessId: w.qft });

const MATERIALS = [
  "Name,Unit,Formula,Cost,Lead Time (days),In Stock,Wastage (%),Rounding,Supplier",
  "Sand,bag,area / 10,4.50,2,12,5,To the nearest unit,Acme",
  "  rock ,ton,area / 200,,,,,,",
  "Gravel,ton,area / 300,,,,,,",
].join("\n");

describe("importing materials", () => {
  it("counts new and updated in a dry run without writing, then imports and updates by name", async () => {
    const w = await seeded();
    await material(w, "Rock", { formula: "area / 50", sku: "R-1" });
    const dry = await importMaterials(w, MATERIALS, true);
    expect(dry).toEqual({ created: 2, updated: 1, errors: [] });
    expect(await all(w)).toHaveLength(1);
    const done = await importMaterials(w, MATERIALS, false);
    expect(done).toEqual({ created: 2, updated: 1, errors: [] });
    const list = await all(w);
    expect(list.map((m) => m.name).sort()).toEqual(["Gravel", "Rock", "Sand"]);
    expect(list.find((m) => m.name === "Sand")).toMatchObject({ unit: "bag", formula: "area / 10", costCents: 450, leadTimeDays: 2, inStock: 12, wastagePercent: 5, rounding: "nearest", supplier: "Acme" });
    // The row for "rock" updated the existing Rock, keeping its own name.
    expect(list.find((m) => m.name === "Rock")).toMatchObject({ formula: "area / 200", unit: "ton" });
  });

  it("reports a repeated name and a bad formula per row, and imports the rest", async () => {
    const w = await seeded();
    const rows = [
      { line: 2, name: "Sand", sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula: "area", wastagePercent: 0, rounding: "up" as const },
      { line: 3, name: "SAND", sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula: "area", wastagePercent: 0, rounding: "up" as const },
      { line: 4, name: "Bad", sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula: "area +", wastagePercent: 0, rounding: "up" as const },
    ];
    const r = await w.office.mutation(api.crm.materials.importRows, { businessId: w.qft, rows, dryRun: false, now: NOW });
    expect(r.created).toBe(1);
    expect(r.errors.map((e) => [e.line, e.name])).toEqual([[3, "SAND"], [4, "Bad"]]);
    expect(r.errors[0].message).toMatch(/twice/);
    expect(r.errors[1].message).toMatch(/Formula/);
  });

  it("leaves the amount in stock alone when the file has none, and records a count when it changes", async () => {
    const w = await seeded();
    await material(w, "Sand", { inStock: 7 });
    await importMaterials(w, "Name,Unit,Formula\nSand,bag,area / 10", false);
    expect((await all(w))[0].inStock).toBe(7);
    await importMaterials(w, "Name,Unit,Formula,In Stock\nSand,bag,area / 10,9", false);
    expect((await all(w))[0].inStock).toBe(9);
    const moves = await w.base.run((ctx) => ctx.db.query("stockMovements").collect());
    expect(moves.map((m) => [m.reason, m.after])).toEqual([["count", 7], ["count", 9]]);
  });

  it("is for people who edit materials, in batches of up to 100", async () => {
    const w = await seeded();
    const rows = materialsFromCsv(MATERIALS).rows;
    await expect(w.sales.mutation(api.crm.materials.importRows, { businessId: w.qft, rows, dryRun: true, now: NOW })).rejects.toThrow();
    const many = Array.from({ length: 101 }, (_, i) => ({ ...rows[0], line: i + 2, name: `M${i}` }));
    await expect(w.office.mutation(api.crm.materials.importRows, { businessId: w.qft, rows: many, dryRun: true, now: NOW })).rejects.toThrow(/100/);
  });
});

describe("importing kits", () => {
  it("makes one kit per name, replaces an existing kit's lines, and reports a material that is not in the business", async () => {
    const w = await seeded();
    const sand = await material(w, "Sand");
    const rock = await material(w, "Rock");
    await material(w, "Gravel");
    await w.office.mutation(api.crm.materialKits.save, { businessId: w.qft, name: "Back yard", group: "Old", description: "Old", materialIds: [sand], now: NOW });
    const text = ["Kit,Group,Description,Material", "back yard,Turf,,Rock", "Back yard,,,Gravel", "Front,Turf,By area,Sand", "Front,,,Unobtainium", "Ghost,,,Nothing"].join("\n");
    const dry = await importKits(w, text, true);
    expect(dry.created).toBe(1);
    expect(dry.updated).toBe(1);
    expect(dry.errors.map((e) => [e.line, e.name])).toEqual([[5, "Front"], [6, "Ghost"]]);
    expect(dry.errors[0].message).toMatch(/Unobtainium/);
    expect((await w.office.query(api.crm.materialKits.list, { businessId: w.qft }))).toHaveLength(1);
    await importKits(w, text, false);
    const kits = await w.office.query(api.crm.materialKits.list, { businessId: w.qft });
    expect(kits.map((k) => [k.name, k.group, k.items.map((i) => i.name)])).toEqual([["Back yard", "Turf", ["Rock", "Gravel"]], ["Front", "Turf", ["Sand"]]]);
    expect(kits[0].description).toBe("Old");
    expect(kits[0].items[0].id).toBe(rock);
  });

  it("is for people who edit kits", async () => {
    const w = await seeded();
    await material(w, "Sand");
    await expect(w.sales.mutation(api.crm.materialKits.importRows, { businessId: w.qft, kits: kitsFromCsv("Kit,Material\nA,Sand").kits, dryRun: true, now: NOW })).rejects.toThrow();
  });
});
