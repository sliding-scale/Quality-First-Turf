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
    if (String(url).includes("/query?")) return new Response(JSON.stringify({ features: [] }));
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
  // A plan placed by hand, as Move the pin leaves it when no outline is found.
  const place = () => w.base.run(async (ctx) => {
    const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
    await ctx.db.insert("sitePlans", { businessId: w.qft, opportunityId: id, address: "x", center: P, zoom: 20, locatedBy: "manual", shapes: [], updatedAt: 1, updatedBy: by });
  });
  const save = (shapes: ReturnType<typeof area>[] | (typeof property)[] | unknown[], who = w.sales) => who.mutation(api.crm.sitePlan.save, { id, shapes: shapes as never, house: null, zoom: 20 });
  const drawn = () => w.base.run(async (ctx) => (await ctx.db.query("activities").collect()).filter((a) => a.title === "Site plan drawn"));
  return { ...w, id, get, place, save, drawn };
}

describe("reading and saving the site plan", () => {
  it("starts empty with the project's address, and is closed to another business", async () => {
    const w = await world();
    expect(await w.get()).toEqual({
      address: "1 Main St, Irvine, CA 92618", canEdit: true, locations: [], letters: {}, plan: null, anyVisit: false, openVisit: false, placed: [], openAreas: null, approvedPlaced: [], services: null,
      shareToken: null, editor: "grid",
    });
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

describe("placed items and the editor setting", () => {
  const asset = (w: Awaited<ReturnType<typeof world>>, businessId: typeof w.qft) => w.base.run((ctx) => ctx.db.insert("sitePlanAssets", {
    businessId, name: "Oak", size: "15 gal", kind: "tree", symbol: "canopy", color: "green", spread: 6, active: true, position: 1, updatedAt: 1, updatedByName: "x",
  } as never));
  const item = (id: string, assetId: unknown, extra: object = {}) => ({ id, assetId, at: at(1, 1), rotation: 0, ...extra });
  const saveWith = (w: Awaited<ReturnType<typeof world>>, items: unknown[]) => w.sales.mutation(api.crm.sitePlan.save, { id: w.id, shapes: [] as never, house: null, zoom: 20, items: items as never });

  it("old sketch save keeps items", async () => {
    const w = await world();
    await w.place();
    const a = await asset(w, w.qft);
    await saveWith(w, [item("i1", a)]);
    await w.save([area("a", "Lawn")]);
    const plan = (await w.get())!.plan as { items: unknown[]; shapes: unknown[] };
    expect(plan.items).toEqual([item("i1", a)]);
    expect(plan.shapes).toEqual([area("a", "Lawn")]);
  });
  it("items from another business are refused", async () => {
    const w = await world();
    await w.place();
    const a = await asset(w, w.other);
    await expect(saveWith(w, [item("i1", a)])).rejects.toThrow(/item list/i);
  });
  it("refuses 2,001 items, duplicate ids and bad rotation", async () => {
    const w = await world();
    await w.place();
    const a = await asset(w, w.qft);
    await expect(saveWith(w, Array.from({ length: 2001 }, (_, i) => item(`i${i}`, a)))).rejects.toThrow(/2,000/);
    await expect(saveWith(w, [item("i1", a), item("i1", a)])).rejects.toThrow(/same id/);
    await expect(saveWith(w, [item("i1", a, { rotation: 360 })])).rejects.toThrow(/rotation/i);
    await expect(saveWith(w, [item("i1", a, { rotation: -1 })])).rejects.toThrow(/rotation/i);
    await expect(saveWith(w, [item("i1", a, { at: { lat: 51.5, lng: -0.1 } })])).rejects.toThrow(/United States/);
  });
  it("an item id can be up to 64 characters", async () => {
    const w = await world();
    await w.place();
    const a = await asset(w, w.qft);
    await expect(saveWith(w, [item("x".repeat(65), a)])).rejects.toThrow(/64/);
    await saveWith(w, [item("x".repeat(64), a)]);
  });
  it("get returns items and editor", async () => {
    const w = await world();
    await w.place();
    expect(await w.get()).toMatchObject({ editor: "grid", plan: { items: [] } });
    const a = await asset(w, w.qft);
    await saveWith(w, [item("i1", a)]);
    expect((await w.get())!.plan!.items).toHaveLength(1);
    await w.admin.mutation(api.crm.businesses.setSitePlanEditor, { businessId: w.qft, editor: "sketch" });
    expect(await w.get()).toMatchObject({ editor: "sketch" });
  });
  it("only an Admin sets the editor", async () => {
    const w = await world();
    await expect(w.sales.mutation(api.crm.businesses.setSitePlanEditor, { businessId: w.qft, editor: "sketch" })).rejects.toThrow();
  });
});

describe("locating the property", () => {
  const locate = (w: Awaited<ReturnType<typeof world>>, address?: string) => w.sales.action(api.crm.sitePlan.locate, { id: w.id, ...(address ? { address } : {}) });

  it("places the plan and draws the house", async () => {
    const w = await world();
    services(censusHit, building);
    expect(await locate(w)).toMatchObject({ ok: true, parcelError: "no_county" });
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
    expect(await locate(w)).toMatchObject({ ok: true, houseError: "unavailable" });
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
      if (String(url).includes("/query?")) return new Response(JSON.stringify({ features: [] }));
      return new Response(JSON.stringify(osmMap));
    });
    return asked;
  }
  it("takes the outline from the OpenStreetMap map instead", async () => {
    const w = await world();
    busy();
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.id })).toMatchObject({ ok: true });
    expect((await w.get())!.plan!.house).toEqual({ source: "osm", points: square });
  });
  it("draws the house at a moved pin without looking the address up again", async () => {
    const w = await world();
    const asked = busy();
    await w.place();
    await w.save([area("a")]);
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.id, center: at(1, 1) })).toMatchObject({ ok: true });
    expect(asked.some((u) => u.includes("onelineaddress"))).toBe(false);
    expect((await w.get())!.plan).toMatchObject({ center: at(1, 1), locatedBy: "manual", house: { source: "osm" }, shapes: [{ id: "a" }] });
  });
});

describe("phase 1: property lines and the worksheet (D-173)", () => {
  const lot = [at(-20, -20), at(20, -20), at(20, 20), at(-20, 20)];
  const riverside = { result: { addressMatches: [{ coordinates: { x: P.lng, y: P.lat }, geographies: { Counties: [{ GEOID: "06065" }] } }] } };
  function county(parcels: unknown = { features: [{ geometry: { rings: [[...lot, lot[0]].map((p) => [p.lng, p.lat])] } }] }) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL) => {
      asked.push(String(url));
      if (String(url).includes("census")) return new Response(JSON.stringify(riverside));
      if (String(url).includes("conserveriverside")) return new Response(JSON.stringify(parcels));
      return new Response(JSON.stringify(building));
    });
    return asked;
  }

  it("draws the county's property line, asking only for the parcel number", async () => {
    const w = await world();
    const asked = county();
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.id })).toEqual({ ok: true });
    expect((await w.get())!.plan!.parcel).toEqual({ points: lot, county: "Riverside County" });
    expect(asked.find((u) => u.includes("conserveriverside"))).toContain("outFields=apn&");
  });
  it("says when the county has no lot there", async () => {
    const w = await world();
    county({ features: [] });
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.id })).toEqual({ ok: true, parcelError: "none_found" });
    expect((await w.get())!.plan!.parcel).toBeNull();
  });
  it("keeps each area's service and location, and refuses long names", async () => {
    const w = await world();
    await w.place();
    const tagged = { ...area("a", "Lawn"), service: "Artificial Grass", location: "Front Yard" };
    await w.save([tagged]);
    expect((await w.get())!.plan!.shapes).toEqual([tagged]);
    await expect(w.save([{ ...tagged, location: "x".repeat(81) }])).rejects.toThrow(/80/);
  });
  it("shows tagged areas on an open visit's worksheet, without a size", async () => {
    const w = await world();
    await w.place();
    await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").first())!._id;
      await ctx.db.insert("calendarEvents", { businessId: w.qft, type: "consultation", title: "Consultation", opportunityId: w.id, clientId: w.clientId, start: 1, end: 2, anytime: false, assigneeIds: [], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: 1, updatedAt: 1 });
    });
    await w.save([{ ...area("a", "Lawn"), service: "Pavers", location: "Patio" }]);
    const visit = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.id }))!.visits[0];
    const patio = visit.areas.find((a) => a.label === "Patio")!;
    expect(patio).toMatchObject({ service: "Pavers", sections: [{ id: "a", name: "Lawn", size: null, planShapeId: "a" }] });
  });
  it("freezes what a visit saved, and leaves an approved visit alone", async () => {
    const w = await world();
    await w.place();
    const eventId = await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      return ctx.db.insert("calendarEvents", { businessId: w.qft, type: "consultation", title: "Consultation", opportunityId: w.id, clientId: w.clientId, start: 1, end: 2, anytime: false, assigneeIds: [by], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: 1, updatedAt: 1 });
    });
    const tagged = { ...area("a", "Lawn"), service: "Pavers", location: "Patio" };
    await w.save([tagged]);
    const shown = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.id }))!.visits[0].areas;
    const input = shown.map((a) => ({ id: a.id, label: a.label, service: a.service, installType: a.installType, product: a.product, length: a.length, width: a.width, quantity: a.quantity, notes: a.notes, photoIds: [],
      sections: a.sections.map((x) => ({ id: x.id, name: x.name, length: x.length, width: x.width, size: x.id === "a" ? 120 : x.size, photoIds: [], ...(x.planShapeId ? { planShapeId: x.planShapeId } : {}) })) }));
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: input, now: 5 });
    const saved = async () => (await w.base.run((ctx) => ctx.db.query("visitSheets").collect()))[0].areas.find((a) => a.label === "Patio")!;
    expect((await saved()).sections).toEqual([{ id: "a", name: "Lawn", length: null, width: null, size: 120, photoIds: [], planShapeId: "a" }]);
    // The plan moves the area; the saved visit is untouched until it is saved again, and once approved it never shows the plan's change.
    await w.save([{ ...tagged, location: "Back Yard" }]);
    expect((await saved()).sections![0].size).toBe(120);
    await w.base.run(async (ctx) => { const sheet = (await ctx.db.query("visitSheets").collect())[0]; await ctx.db.patch(sheet._id, { approvedAt: 9 }); });
    const after = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.id }))!.visits[0].areas;
    expect(after.some((a) => a.label === "Back Yard")).toBe(false);
    expect(after.find((a) => a.label === "Patio")!.sections[0]).toMatchObject({ id: "a", size: 120 });
  });
  it("D-234: saving a worksheet that missed a plan area still stores it, and a renamed location takes its plan areas", async () => {
    const w = await world();
    await w.place();
    const eventId = await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      return ctx.db.insert("calendarEvents", { businessId: w.qft, type: "consultation", title: "Consultation", opportunityId: w.id, clientId: w.clientId, start: 1, end: 2, anytime: false, assigneeIds: [by], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: 1, updatedAt: 1 });
    });
    const empty = { id: "s0", name: "", length: null, width: null, size: 500, photoIds: [] };
    const loc = { id: "L1", label: "Budget Friendly", service: "Artificial Grass", installType: "", product: "", length: null, width: null, quantity: null, notes: "", photoIds: [], sections: [empty] };
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc], now: 5 });
    const tagged = { ...area("a", ""), service: "Artificial Grass", location: "Budget Friendly" };
    await w.save([tagged]);
    // A screen that had not caught up with the plan saves without area "a": the stored worksheet still holds it.
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc], now: 6 });
    const stored = async () => (await w.base.run((ctx) => ctx.db.query("visitSheets").collect()))[0].areas;
    expect((await stored())[0].sections!.map((s) => s.planShapeId ?? s.id)).toEqual(["s0", "a"]);
    // Renamed on the Visit tab: the plan's area follows the name and stays on the worksheet, with no copy under the old name.
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [{ ...loc, label: "Front Yard" }], now: 7 });
    expect((await w.get())!.plan!.shapes[0]).toMatchObject({ id: "a", location: "Front Yard" });
    const after = await stored();
    expect(after.map((a) => a.label)).toEqual(["Front Yard"]);
    expect(after[0].sections!.map((s) => s.planShapeId ?? s.id)).toEqual(["s0", "a"]);
    expect((await w.get())!.placed).toEqual(["a"]);
  });
  it("D-240: the entrance faces the address's street, can be moved, and put back", async () => {
    const w = await world();
    const off = (x: number, y: number) => ({ lat: P.lat - y / 364567.2, lng: P.lng + x / (364567.2 * Math.cos((P.lat * Math.PI) / 180)) });
    await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      await ctx.db.insert("sitePlans", {
        businessId: w.qft, opportunityId: w.id, address: "1 Main St, Irvine, CA 92618", center: P, zoom: 20, locatedBy: "manual", shapes: [], updatedAt: 1, updatedBy: by,
        house: { points: [off(-20, -15), off(20, -15), off(20, 15), off(-20, 15)], source: "osm" },
        streets: [{ name: "Main Street", points: [off(-200, 80), off(200, 80)] }],
      });
    });
    const e = (await w.get())!.plan!.entrance!;
    expect(e.moved).toBe(false);
    expect(e.at.lat).toBeLessThan(P.lat); // on the south wall, toward Main Street
    await w.sales.mutation(api.crm.sitePlan.save, { id: w.id, shapes: [], house: (await w.get())!.plan!.house as never, zoom: 20, entrance: { at: off(-25, 0) } });
    const moved = (await w.get())!.plan!.entrance!;
    expect(moved.moved).toBe(true);
    expect(Math.abs(moved.angle)).toBeLessThan(1); // on the west wall, pointing east into the house
    await w.sales.mutation(api.crm.sitePlan.save, { id: w.id, shapes: [], house: (await w.get())!.plan!.house as never, zoom: 20, entrance: null });
    expect((await w.get())!.plan!.entrance!.moved).toBe(false);
  });
  it("D-237: an autosave never completes the visit, and saves close together are one entry", async () => {
    const w = await world();
    const eventId = await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      return ctx.db.insert("calendarEvents", { businessId: w.qft, type: "consultation", title: "Consultation", opportunityId: w.id, clientId: w.clientId, start: 1, end: 2, anytime: false, assigneeIds: [by], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: 1, updatedAt: 1 });
    });
    const loc = (size: number) => ({ id: "L1", label: "Front Yard", service: "Artificial Grass", installType: "", product: "", length: null, width: null, quantity: null, notes: "", photoIds: [], sections: [{ id: "s0", name: "", length: null, width: null, size, photoIds: [] }] });
    const state = () => w.base.run(async (ctx) => ({
      sheet: (await ctx.db.query("visitSheets").collect())[0],
      saves: (await ctx.db.query("visitSheetSaves").collect()).filter((s) => s.eventId === eventId),
      event: (await ctx.db.get(eventId))!,
      logged: (await ctx.db.query("activities").collect()).filter((x) => x.title.startsWith("Site visit")).map((x) => x.title),
    }));
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc(100)], auto: true, now: 1_000 });
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc(120)], auto: true, now: 60_000 });
    let got = await state();
    expect(got.sheet.completedAt).toBeUndefined();
    expect(got.event.status).toBe("upcoming");
    expect(got.saves.map((x) => x.what)).toEqual(["saved"]);
    expect(got.saves[0].areas[0].sections![0].size).toBe(120);
    expect(got.logged).toEqual(["Site visit saved"]);
    // Complete visit completes it; a later autosave is a new entry, and one more than 15 minutes after is another.
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc(120)], now: 70_000 });
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc(130)], auto: true, now: 80_000 });
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.id, eventId, areas: [loc(140)], auto: true, now: 80_000 + 16 * 60_000 });
    got = await state();
    expect(got.sheet.completedAt).toBe(70_000);
    expect(got.event.status).toBe("completed");
    expect(got.saves.map((x) => x.what)).toEqual(["saved", "completed", "saved", "saved"]);
  });
  it("D-234: the plan has the open visit's worksheet, to letter a new area before its save comes back", async () => {
    const w = await world();
    await w.place();
    await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").first())!._id;
      await ctx.db.insert("calendarEvents", { businessId: w.qft, type: "consultation", title: "Consultation", opportunityId: w.id, clientId: w.clientId, start: 1, end: 2, anytime: false, assigneeIds: [], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: 1, updatedAt: 1 });
    });
    const got = (await w.get())!;
    expect(got.openAreas).toEqual([]);
    expect(got.approvedPlaced).toEqual([]);
  });
  it("brings the whole neighbourhood: every lot with its number, the other buildings and the named streets", async () => {
    const w = await world();
    const ring = (pts: { lat: number; lng: number }[]) => [...pts, pts[0]].map((p) => [p.lng, p.lat]);
    const next = lot.map((p) => ({ lat: p.lat, lng: p.lng + 0.0005 }));
    const shed = square.map((p) => ({ lat: p.lat, lng: p.lng + 0.0005 }));
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("census")) return new Response(JSON.stringify(riverside));
      if (u.includes("conserveriverside")) return new Response(JSON.stringify({ features: [{ attributes: { apn: "111" }, geometry: { rings: [ring(lot)] } }, { attributes: { apn: "222" }, geometry: { rings: [ring(next)] } }] }));
      expect(decodeURIComponent(String(init?.body))).toContain("way[highway][name]");
      return new Response(JSON.stringify({ elements: [
        { type: "way", tags: { building: "house" }, geometry: [...square, square[0]].map((p) => ({ lat: p.lat, lon: p.lng })) },
        { type: "way", tags: { building: "yes" }, geometry: [...shed, shed[0]].map((p) => ({ lat: p.lat, lon: p.lng })) },
        { type: "way", tags: { highway: "residential", name: "Main St" }, geometry: [at(-30, -25), at(30, -25)].map((p) => ({ lat: p.lat, lon: p.lng })) },
      ] }));
    });
    await w.sales.action(api.crm.sitePlan.locate, { id: w.id });
    const plan = (await w.get())!.plan!;
    expect(plan.parcel).toEqual({ points: lot, county: "Riverside County", apn: "111" });
    expect(plan.lots).toEqual([{ points: next, apn: "222" }]);
    expect(plan.house).toEqual({ source: "osm", points: square });
    expect(plan.buildings).toEqual([shed]);
    expect(plan.streets).toEqual([{ name: "Main St", points: [at(-30, -25), at(30, -25)] }]);
  });
});
