/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { arcgisError, parseStreetAddress, pickSitus, situsUrl } from "../../convex/crm/lib/sitePlanSources";
import { seeded } from "./pipelineSeed";

/* Finding the right lot by its address (bug 2026-12-14): the Census geocoder interpolates along the street, so on a bend it can land on the
   neighbour's lot (20 Old Wood Rd, Pomona, landed on 8711-006-017 instead of 8711-006-016). Where a county's parcel layer carries the
   situs address, the lot is found by address first. */

describe("parseStreetAddress", () => {
  it("splits number, street name and ZIP, dropping the street type", () => {
    expect(parseStreetAddress("20 Old Wood Rd, Pomona, CA 91766")).toEqual({ number: "20", street: "OLD WOOD", zip: "91766" });
    expect(parseStreetAddress("1771 honors lane Corona, CA 92883")).toEqual({ number: "1771", street: "HONORS", zip: "92883" });
    expect(parseStreetAddress("9007 Arrow Rt, Rancho Cucamonga, CA 91730")).toEqual({ number: "9007", street: "ARROW", zip: "91730" });
    expect(parseStreetAddress("1844 N 1st Ave, Upland, CA")).toEqual({ number: "1844", street: "1ST", zip: null });
    // D-259: "Trails" and "Glen" are type words, but only once the name has begun.
    expect(parseStreetAddress("1677 Constant Trails, San Jacinto, CA 92582")).toEqual({ number: "1677", street: "CONSTANT", zip: "92582" });
    expect(parseStreetAddress("12 Glen Oaks Dr, Pomona, CA 91766")).toEqual({ number: "12", street: "GLEN OAKS", zip: "91766" });
  });
  it("gives nothing without a house number or a street", () => {
    expect(parseStreetAddress("Old Wood Rd, Pomona")).toBeNull();
    expect(parseStreetAddress("20")).toBeNull();
    expect(parseStreetAddress("")).toBeNull();
  });
});

describe("situsUrl", () => {
  it("queries Los Angeles County by house number, street and ZIP", () => {
    const url = decodeURIComponent(situsUrl("06037", { number: "20", street: "OLD WOOD", zip: "91766" })!);
    expect(url).toContain("LACounty_Parcel");
    expect(url).toContain("SitusHouseNo='20'");
    expect(url).toContain("SitusStreet LIKE '%OLD WOOD%'");
    expect(url).toContain("SitusZIP LIKE '91766%'");
    expect(url).toContain("returnGeometry=true");
  });
  it("leaves out the ZIP when the address has none, escapes quotes, and is null for a county without addresses", () => {
    const url = decodeURIComponent(situsUrl("06065", { number: "5", street: "O'NEIL", zip: null })!);
    expect(url).toContain("street_number=5 ");
    expect(url).toContain("street_name LIKE '%O''NEIL%'");
    expect(url).not.toContain("zip_code");
    expect(situsUrl("06071", { number: "1", street: "MAIN", zip: null })).toBeNull();
    expect(situsUrl("99999", { number: "1", street: "MAIN", zip: null })).toBeNull();
  });
});

describe("Riverside's house number is an integer field (D-259)", () => {
  it("is sent without quotes, so the county does not refuse the query", () => {
    const url = decodeURIComponent(situsUrl("06065", { number: "1677", street: "CONSTANT", zip: "92582" })!);
    expect(url).toContain("street_number=1677 AND street_name LIKE '%CONSTANT%' AND zip_code LIKE '92582%'");
    expect(url).not.toContain("'1677'");
  });
  it("skips the lookup for a number with a letter, which the field cannot hold", () => {
    expect(situsUrl("06065", { number: "12A", street: "MAIN", zip: null })).toBeNull();
  });
  it("reads an ArcGIS refusal as an error", () => {
    expect(arcgisError({ error: { code: 400, message: "Unable to complete operation.", details: ["Unable to perform query operation."] } })).toContain("400");
    expect(arcgisError({ features: [] })).toBeNull();
  });
});

describe("pickSitus", () => {
  const ring = (x: number, y: number) => [[x, y], [x + 0.0001, y], [x + 0.0001, y + 0.0001], [x, y + 0.0001], [x, y]];
  it("takes the one matching lot", () => {
    const lot = pickSitus({ features: [{ geometry: { rings: [ring(-117.7751, 34.0338)] } }] }, { lat: 34.0342, lng: -117.775 });
    expect(lot).toHaveLength(4);
    expect(lot![0]).toEqual({ lat: 34.0338, lng: -117.7751 });
  });
  it("takes the matching lot nearest the geocoded point when several match, and nothing when none do", () => {
    const near = pickSitus({ features: [{ geometry: { rings: [ring(-117.8, 34.1)] } }, { geometry: { rings: [ring(-117.7751, 34.0338)] } }] }, { lat: 34.0342, lng: -117.775 });
    expect(near?.[0]).toEqual({ lat: 34.0338, lng: -117.7751 });
    expect(pickSitus({ features: [] }, { lat: 0, lng: 0 })).toBeNull();
    expect(pickSitus({ error: { code: 400 } }, { lat: 0, lng: 0 })).toBeNull();
  });
});

describe("locate finds the lot by its address", () => {
  afterEach(() => vi.unstubAllGlobals());
  // The Census point sits on the street bend, 30 m from the real lot; the county knows the address.
  const censusOff = { result: { addressMatches: [{ coordinates: { x: -117.774997, y: 34.034173 }, geographies: { Counties: [{ GEOID: "06037" }] } }] } };
  const own = [[-117.77510, 34.03380], [-117.77495, 34.03380], [-117.77495, 34.03394], [-117.77510, 34.03394], [-117.77510, 34.03380]];
  const neighbour = [[-117.77505, 34.03410], [-117.77490, 34.03410], [-117.77490, 34.03425], [-117.77505, 34.03425], [-117.77505, 34.03410]];

  it("centres the plan on the lot the county gives for the address, not the Census point", async () => {
    const w = await seeded();
    await w.base.run((ctx) => ctx.db.patch(w.clientId, { street1: "20 Old Wood Rd", city: "Pomona", state: "CA", zip: "91766" }));
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const u = decodeURIComponent(String(url));
      if (u.includes("census")) return new Response(JSON.stringify(censusOff));
      if (u.includes("SitusHouseNo")) return new Response(JSON.stringify({ features: [{ attributes: { APN: "8711-006-016" }, geometry: { rings: [own] } }] }));
      if (u.includes("/query?")) return new Response(JSON.stringify({ features: [
        { attributes: { APN: "8711-006-016" }, geometry: { rings: [own] } },
        { attributes: { APN: "8711-006-017" }, geometry: { rings: [neighbour] } },
      ] }));
      return new Response(JSON.stringify({ elements: [] }));
    });
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.project })).toMatchObject({ ok: true });
    const plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    expect(plan.parcel?.apn).toBe("8711-006-016");
    expect(plan.center.lat).toBeCloseTo(34.03387, 4);
  });

  it("falls back to the Census point when the county has no match", async () => {
    const w = await seeded();
    await w.base.run((ctx) => ctx.db.patch(w.clientId, { street1: "20 Old Wood Rd", city: "Pomona", state: "CA", zip: "91766" }));
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const u = decodeURIComponent(String(url));
      if (u.includes("census")) return new Response(JSON.stringify(censusOff));
      if (u.includes("SitusHouseNo")) return new Response(JSON.stringify({ features: [] }));
      if (u.includes("/query?")) return new Response(JSON.stringify({ features: [{ attributes: { APN: "8711-006-017" }, geometry: { rings: [neighbour] } }] }));
      return new Response(JSON.stringify({ elements: [] }));
    });
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.project })).toMatchObject({ ok: true });
    const plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    expect(plan.center).toEqual({ lat: 34.034173, lng: -117.774997 });
  });
});

describe("checking and choosing the lot (D-259)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const censusOff = { result: { addressMatches: [{ coordinates: { x: -117.774997, y: 34.034173 }, geographies: { Counties: [{ GEOID: "06037" }] } }] } };
  const own = [[-117.77510, 34.03380], [-117.77495, 34.03380], [-117.77495, 34.03394], [-117.77510, 34.03394], [-117.77510, 34.03380]];
  const neighbour = [[-117.77505, 34.03410], [-117.77490, 34.03410], [-117.77490, 34.03425], [-117.77505, 34.03425], [-117.77505, 34.03410]];
  // A building on each lot, as OpenStreetMap gives them.
  const way = (r: number[][]) => ({ type: "way", tags: { building: "house" }, geometry: r.map(([lon, lat]) => ({ lat, lon })) });
  const shrink = (r: number[][]) => { const cx = r.slice(0, 4).reduce((t, p) => t + p[0], 0) / 4; const cy = r.slice(0, 4).reduce((t, p) => t + p[1], 0) / 4; return r.map(([x, y]) => [cx + (x - cx) / 3, cy + (y - cy) / 3]); };

  const locateOnNeighbour = async () => {
    const w = await seeded();
    await w.base.run((ctx) => ctx.db.patch(w.clientId, { street1: "20 Old Wood Rd", city: "Pomona", state: "CA", zip: "91766" }));
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const u = decodeURIComponent(String(url));
      if (u.includes("census")) return new Response(JSON.stringify(censusOff));
      // The county refuses the address lookup, as Riverside did: the plan falls back to the point, on the neighbour's lot.
      if (u.includes("SitusHouseNo")) return new Response(JSON.stringify({ error: { code: 400, message: "Unable to complete operation." } }));
      if (u.includes("/query?")) return new Response(JSON.stringify({ features: [
        { attributes: { APN: "8711-006-016" }, geometry: { rings: [own] } },
        { attributes: { APN: "8711-006-017" }, geometry: { rings: [neighbour] } },
      ] }));
      return new Response(JSON.stringify({ elements: [way(shrink(neighbour)), way(shrink(own))] }));
    });
    expect(await w.sales.action(api.crm.sitePlan.locate, { id: w.project })).toMatchObject({ ok: true });
    return w;
  };

  it("asks for the lot to be checked when it was taken at the geocoded point, and not once confirmed", async () => {
    const w = await locateOnNeighbour();
    let plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    expect(plan.parcel?.apn).toBe("8711-006-017");
    expect(plan.checkLot).toBe(true);
    await w.sales.mutation(api.crm.sitePlan.confirmLot, { id: w.project });
    plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    expect(plan.checkLot).toBe(false);
  });

  it("makes a neighbouring lot the property, with the house standing on it, and keeps the drawing", async () => {
    const w = await locateOnNeighbour();
    let plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    const index = plan.lots.findIndex((l) => l.apn === "8711-006-016");
    expect(index).toBeGreaterThanOrEqual(0);
    // A property line drawn by hand along the wrong lot, and an area: the line goes with the lot, the area stays.
    await w.base.run(async (ctx) => {
      const row = (await ctx.db.query("sitePlans").collect())[0];
      const at = (lat: number, lng: number) => ({ lat, lng });
      await ctx.db.patch(row._id, { shapes: [
        { id: "p1", kind: "property", points: [at(34.0341, -117.7750), at(34.0342, -117.7749), at(34.0343, -117.7750)], closed: false },
        { id: "a1", kind: "area", points: [at(34.03385, -117.7750), at(34.03385, -117.7749), at(34.0339, -117.7749)], closed: true },
      ] });
    });
    await expect(w.sales.mutation(api.crm.sitePlan.chooseLot, { id: w.project, index, apn: "wrong" })).rejects.toThrow(/no longer on the plan/);
    await w.sales.mutation(api.crm.sitePlan.chooseLot, { id: w.project, index, apn: "8711-006-016" });
    plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    expect(plan.parcel?.apn).toBe("8711-006-016");
    expect(plan.lots.map((l) => l.apn)).toContain("8711-006-017");
    expect(plan.checkLot).toBe(false);
    expect(plan.center.lat).toBeCloseTo(34.03387, 4);
    expect(plan.shapes.map((x) => x.id)).toEqual(["a1"]);
    // The house is the building on the chosen lot, and the old one is a neighbour's building now.
    expect(plan.house?.points[0].lat).toBeLessThan(34.034);
    expect(plan.buildings).toHaveLength(1);
    expect(plan.buildings[0][0].lat).toBeGreaterThan(34.034);
  });

  it("is refused to someone who cannot edit the project", async () => {
    const w = await locateOnNeighbour();
    const plan = (await w.sales.query(api.crm.sitePlan.get, { id: w.project }))!.plan!;
    const index = plan.lots.findIndex((l) => l.apn === "8711-006-016");
    const outsider = w.base.withIdentity({ subject: "nobody", issuer: "https://x", email: "nobody@example.com" });
    await expect(outsider.mutation(api.crm.sitePlan.chooseLot, { id: w.project, index, apn: "8711-006-016" })).rejects.toThrow();
  });
});
