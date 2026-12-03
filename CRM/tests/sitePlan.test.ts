/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { seeded } from "./pipelineSeed";

/* The project's site plan (D-171, D-173): located from the address, drawn by hand, one per project. */

const P = { lat: 33.68, lng: -117.82 };
const at = (dx: number, dy: number) => ({ lat: P.lat + dy * 0.00001, lng: P.lng + dx * 0.00001 });
const square = [at(0, 0), at(5, 0), at(5, 5), at(0, 5)];
const area = (id: string, name?: string) => ({ id, kind: "area" as const, ...(name ? { name } : {}), points: square, closed: true });
const property = { id: "p1", kind: "property" as const, points: [at(-10, -10), at(10, -10)], closed: false };

const censusHit = { result: { addressMatches: [{ coordinates: { x: P.lng, y: P.lat } }] } };
const building = { elements: [{ type: "way", geometry: [...square, square[0]].map((p) => ({ lat: p.lat, lon: p.lng })) }] };
function services(census: unknown, overpass: unknown | "down") {
  vi.stubGlobal("fetch", async (url: string | URL) => {
    if (String(url).includes("census")) return new Response(JSON.stringify(census));
    if (overpass === "down") throw new Error("down");
    return new Response(JSON.stringify(overpass));
  });
}
afterEach(() => vi.unstubAllGlobals());

async function world() {
  const w = await seeded();
  await w.base.run((ctx) => ctx.db.patch(w.clientId, { street1: "1 Main St", city: "Irvine", state: "CA", zip: "92618" }));
  const id = w.project;
  const get = () => w.sales.query(api.crm.sitePlan.get, { id });
  const place = () => w.sales.mutation(api.crm.sitePlan.place, { id, center: P });
  const save = (shapes: ReturnType<typeof area>[] | (typeof property)[] | unknown[], who = w.sales) => who.mutation(api.crm.sitePlan.save, { id, shapes: shapes as never, house: null, zoom: 20 });
  const drawn = () => w.base.run(async (ctx) => (await ctx.db.query("activities").collect()).filter((a) => a.title === "Site plan drawn"));
  return { ...w, id, get, place, save, drawn };
}

describe("reading and saving the site plan", () => {
  it("starts empty with the project's address, and is closed to another business", async () => {
    const w = await world();
    expect(await w.get()).toEqual({ address: "1 Main St, Irvine, CA 92618", canEdit: true, plan: null });
    await expect(w.outsider.query(api.crm.sitePlan.get, { id: w.id })).rejects.toThrow();
  });
  it("needs a located property before drawing", async () => {
    const w = await world();
    await expect(w.save([area("a")])).rejects.toThrow(/locate/i);
  });
  it("saves shapes and gives them back; refuses people without edit access", async () => {
    const w = await world();
    await w.place();
    await w.save([area("a", "Lawn"), property]);
    const plan = (await w.get())!.plan!;
    expect(plan).toMatchObject({ locatedBy: "manual", zoom: 20, center: P, house: null, updatedByName: "Sam Sales" });
    expect(plan.shapes).toEqual([area("a", "Lawn"), property]);
    for (const who of [w.installer, w.outsider]) await expect(w.save([], who)).rejects.toThrow();
  });
  it("holds the limits", async () => {
    const w = await world();
    await w.place();
    await expect(w.save(Array.from({ length: 27 }, (_, i) => area(`a${i}`)))).rejects.toThrow(/26 areas/);
    await expect(w.save([{ ...area("a"), points: square.slice(0, 2) }])).rejects.toThrow(/three corners/i);
    await expect(w.save([area("a", "x".repeat(81))])).rejects.toThrow(/80/);
    await expect(w.save([{ ...area("a"), points: [{ lat: 51.5, lng: -0.1 }, at(0, 0), at(1, 1)] }])).rejects.toThrow(/United States/);
    await expect(w.save(Array.from({ length: 41 }, (_, i) => ({ ...property, id: `p${i}` })))).rejects.toThrow(/40/);
  });
  it("logs the first drawing once", async () => {
    const w = await world();
    await w.place();
    await w.save([]);
    expect(await w.drawn()).toHaveLength(0);
    await w.save([area("a")]);
    await w.save([area("a"), property]);
    expect(await w.drawn()).toHaveLength(1);
  });
});

describe("locating the property", () => {
  const locate = (w: Awaited<ReturnType<typeof world>>, address?: string) => w.sales.action(api.crm.sitePlan.locate, { id: w.id, ...(address ? { address } : {}) });

  it("places the plan and draws the house", async () => {
    const w = await world();
    services(censusHit, building);
    expect(await locate(w)).toEqual({ ok: true });
    const plan = (await w.get())!.plan!;
    expect(plan).toMatchObject({ center: P, locatedBy: "census" });
    expect(plan.house).toEqual({ source: "osm", points: square });
  });
  it("writes nothing when the address is not found", async () => {
    const w = await world();
    services({ result: { addressMatches: [] } }, building);
    expect(await locate(w)).toEqual({ ok: false, reason: "not_found" });
    expect((await w.get())!.plan).toBeNull();
  });
  it("still locates when the outline service is down", async () => {
    const w = await world();
    services(censusHit, "down");
    expect(await locate(w)).toEqual({ ok: true, houseError: "unavailable" });
    expect((await w.get())!.plan!.house).toBeNull();
  });
  it("keeps everything drawn when located again", async () => {
    const w = await world();
    services(censusHit, building);
    await locate(w);
    await w.save([area("a"), area("b")]);
    await locate(w, "3 Main St, Irvine, CA");
    expect((await w.get())!.plan!.shapes).toHaveLength(2);
  });
  it("says so with no address, and refuses another business", async () => {
    const w = await seeded();
    await w.base.run((ctx) => ctx.db.patch(w.clientId, { street1: "", city: "", state: "", zip: "" }));
    services(censusHit, building);
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.project })).toEqual({ ok: false, reason: "no_address" });
    await expect(w.outsider.action(api.crm.sitePlan.locate, { id: w.project })).rejects.toThrow();
  });
});

describe("when Overpass is busy, and when the pin is moved", () => {
  const osmMap = { elements: [...square.map((p, i) => ({ type: "node", id: i + 1, lat: p.lat, lon: p.lng })), { type: "way", nodes: [1, 2, 3, 4, 1], tags: { building: "yes" } }] };
  function busy() {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL) => {
      asked.push(String(url));
      if (String(url).includes("census")) return new Response(JSON.stringify(censusHit));
      if (String(url).includes("overpass")) return new Response("busy", { status: 502 });
      return new Response(JSON.stringify(osmMap));
    });
    return asked;
  }
  it("takes the outline from the OpenStreetMap map instead", async () => {
    const w = await world();
    busy();
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.id })).toEqual({ ok: true });
    expect((await w.get())!.plan!.house).toEqual({ source: "osm", points: square });
  });
  it("draws the house at a moved pin without looking the address up again", async () => {
    const w = await world();
    const asked = busy();
    await w.place();
    await w.save([area("a")]);
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.id, center: at(1, 1) })).toEqual({ ok: true });
    expect(asked.some((u) => u.includes("census"))).toBe(false);
    expect((await w.get())!.plan).toMatchObject({ center: at(1, 1), locatedBy: "manual", house: { source: "osm" }, shapes: [{ id: "a" }] });
  });
});
