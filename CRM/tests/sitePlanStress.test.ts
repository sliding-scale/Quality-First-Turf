/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { fromFeet, type Ft } from "../../convex/crm/lib/sitePlanFeet";
import { seeded } from "./pipelineSeed";

/* Stress test (user, 2026-12-15): a full plan, 26 areas (the most a plan takes) in 4 places and 2,000 items (the most a plan takes), saved
   through sitePlan.save and read back through sitePlan.sheet. Every count on every page is checked against counts worked out here, from
   where the items were put, without the app's own geometry. */

const P = { lat: 36.19, lng: -115.2 };
const ll = (x: number, y: number) => fromFeet({ x, y }, P);
const PLACES = ["Front Yard", "Back Yard", "Side Yard", "Patio"];
const SERVICES = ["Artificial Grass", "Pavers", "Decorative Rock", "SOD"];
const KINDS = [
  { name: "Lilyturf", kind: "shrub", symbol: "round" },
  { name: "Olive tree", kind: "tree", symbol: "olive" },
  { name: "Pygmy palm", kind: "palm", symbol: "starPalm" },
  { name: "Path light", kind: "path light", symbol: "pathLight" },
  { name: "Boulder", kind: "feature", symbol: "boulder" },
] as const;
const group = (kind: string) => (kind === "path light" ? "lights" : kind === "tree" || kind === "palm" ? "trees" : kind === "feature" ? "features" : "shrubs");

type Box = { id: string; x: number; y: number; w: number; h: number; place: string; service: string; rotate?: number };

/** A w × h rectangle at (x, y), turned `deg` degrees about its centre. */
function corners(b: Box): Ft[] {
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const r = ((b.rotate ?? 0) * Math.PI) / 180;
  return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => {
    const dx = x - c.x, dy = y - c.y;
    return { x: c.x + dx * Math.cos(r) - dy * Math.sin(r), y: c.y + dx * Math.sin(r) + dy * Math.cos(r) };
  });
}

/** A point at fractions (u, v) across the box, turned with it: strictly inside for 0 < u, v < 1. */
function inside(b: Box, u: number, v: number): Ft {
  const [a, bb, , d] = corners(b);
  return { x: a.x + (bb.x - a.x) * u + (d.x - a.x) * v, y: a.y + (bb.y - a.y) * u + (d.y - a.y) * v };
}

describe("a full site plan: 26 areas and 2,000 items", () => {
  it("saves, and every page counts exactly the items it should", async () => {
    const w = await seeded();
    const id = w.project;
    const assets = await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      await ctx.db.insert("sitePlans", { businessId: w.qft, opportunityId: id, address: "x", center: P, zoom: 20, locatedBy: "manual", shapes: [], updatedAt: 1, updatedBy: by });
      const out: Id<"sitePlanAssets">[] = [];
      for (const [i, k] of KINDS.entries()) {
        out.push(await ctx.db.insert("sitePlanAssets", {
          businessId: w.qft, name: k.name, size: "", kind: k.kind, symbol: k.symbol, color: "green", spread: 3, active: true, position: i, updatedAt: 1, updatedByName: "x",
        } as never));
      }
      return out;
    });

    // 26 areas, 30 × 20 ft, 40 ft apart in a 6-wide grid; every fifth one turned 35°. Places and services cycle.
    const boxes: Box[] = Array.from({ length: 26 }, (_, i) => ({
      id: `a${i}`, x: (i % 6) * 60, y: Math.floor(i / 6) * 50, w: 30, h: 20, place: PLACES[i % 4], service: SERVICES[i % 3 === 2 ? 2 : i % 4], ...(i % 5 === 4 ? { rotate: 35 } : {}),
    }));
    // Items: area i gets (i * 7) % 60 + 10 of them on a grid inside it, kinds cycling; the rest go outside every area, far to the east.
    const items: { id: string; assetId: Id<"sitePlanAssets">; at: { lat: number; lng: number }; rotation: number }[] = [];
    const expected = new Map<string, Map<Id<"sitePlanAssets">, number>>();
    const bump = (key: string, a: Id<"sitePlanAssets">) => {
      const m = expected.get(key) ?? new Map();
      m.set(a, (m.get(a) ?? 0) + 1);
      expected.set(key, m);
    };
    for (const [i, b] of boxes.entries()) {
      const n = ((i * 7) % 60) + 10;
      for (let k = 0; k < n; k++) {
        const a = assets[(i + k) % assets.length];
        // A 10 × 10 grid of spots well inside the box (5% to 95%), so none sits on an edge.
        const spot = inside(b, 0.05 + 0.09 * (k % 10), 0.05 + 0.09 * Math.floor(k / 10));
        items.push({ id: `i${items.length}`, assetId: a, at: ll(spot.x, spot.y), rotation: (k * 17) % 360 });
        bump(b.id, a);
        bump(`place:${b.place}`, a);
        bump("all", a);
      }
    }
    while (items.length < 2000) {
      const a = assets[items.length % assets.length];
      items.push({ id: `i${items.length}`, assetId: a, at: ll(1000 + (items.length % 40) * 3, (items.length % 25) * 3), rotation: 0 });
      bump("all", a);
    }
    const shapes = boxes.map((b) => ({ id: b.id, kind: "area" as const, points: corners(b).map((q) => ll(q.x, q.y)), closed: true, service: b.service, location: b.place }));

    // The most a plan takes is accepted; one more item is refused.
    const save = (list: typeof items) => w.sales.mutation(api.crm.sitePlan.save, { id, shapes: shapes as never, house: null, zoom: 20, items: list as never });
    await expect(save([...items, { ...items[0], id: "one-too-many" }])).rejects.toThrow(/up to 2,000 items/);
    const t0 = performance.now();
    await save(items);
    const saveMs = performance.now() - t0;

    const t1 = performance.now();
    const sheet = (await w.sales.query(api.crm.sitePlan.sheet, { id }))!;
    const sheetMs = performance.now() - t1;
    const pages = sheet.pages;

    const flat = (c: (typeof pages)[number]["counts"]) => new Map([...c.shrubs, ...c.trees, ...c.lights, ...c.features].map((r) => [r.assetId, r.qty]));
    const exp = (key: string) => expected.get(key) ?? new Map();

    // Page list: overview, the 4 places, lighting, then one page per area in drawing order.
    expect(pages.map((p) => p.kind)).toEqual(["overview", "place", "place", "place", "place", "lighting", ...boxes.map(() => "area")]);
    expect(pages.slice(1, 5).map((p) => p.title)).toEqual(PLACES.map((p) => p.toUpperCase()));

    // Overview: all 2,000.
    expect(flat(pages[0].counts)).toEqual(exp("all"));
    const total = (c: (typeof pages)[number]["counts"]) => [...flat(c).values()].reduce((x, y) => x + y, 0);
    expect(total(pages[0].counts)).toBe(2000);
    // Each place: only the items inside its areas.
    for (const [j, place] of PLACES.entries()) expect(flat(pages[1 + j].counts)).toEqual(exp(`place:${place}`));
    // Lighting: every light on the plan.
    expect(pages[5].counts.lights).toEqual([{ assetId: assets[3], qty: exp("all").get(assets[3]) }]);
    // Each area: its own items, the right kind in the right schedule, and its drawn size (600 sq ft) within 1%.
    for (const [i, b] of boxes.entries()) {
      const page = pages[6 + i];
      expect(page.area!.id).toBe(b.id);
      expect(flat(page.counts)).toEqual(exp(b.id));
      for (const [key, rows] of Object.entries(page.counts)) for (const r of rows) expect(group(KINDS[assets.indexOf(r.assetId as Id<"sitePlanAssets">)].kind)).toBe(key);
      expect(page.area!.drawn).toBe(true);
      expect(Math.abs(page.area!.size - 600) / 600).toBeLessThan(0.01);
    }
    // Items inside areas add up across the area pages; those outside are on no area page.
    const inAreas = boxes.reduce((n, _, i) => n + ((i * 7) % 60) + 10, 0);
    expect(pages.slice(6).reduce((n, p) => n + total(p.counts), 0)).toBe(inAreas);

    // The stored plan document stays well under Convex's 1 MB limit.
    const bytes = await w.base.run(async (ctx) => JSON.stringify(await ctx.db.query("sitePlans").first()).length);
    console.log(`stress: ${inAreas} items in 26 areas, ${2000 - inAreas} outside; save ${saveMs.toFixed(0)} ms, sheet ${sheetMs.toFixed(0)} ms, plan ${(bytes / 1024).toFixed(0)} KB`);
    expect(bytes).toBeLessThan(600_000);
  }, 60_000);
});
