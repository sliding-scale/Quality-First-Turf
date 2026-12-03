import { describe, expect, it } from "vitest";
import { censusPointUrl, censusUrl, fromOsmMap, osmFeatures, osmMapUrl, overpassBody, parcelUrl, parseCensus, parseCounty, parseLots, pickBuilding, pickParcel } from "../../convex/crm/lib/sitePlanSources";

const sq = (lat: number, lng: number, d = 0.0001) => ({
  type: "way",
  geometry: [{ lat, lon: lng }, { lat, lon: lng + d }, { lat: lat + d, lon: lng + d }, { lat: lat + d, lon: lng }, { lat, lon: lng }],
});

describe("site plan sources", () => {
  it("builds the Census address lookup", () => {
    const u = censusUrl("1 Main St, Irvine, CA 92618");
    expect(u).toContain("onelineaddress?address=1%20Main%20St%2C%20Irvine");
    expect(u).toContain("format=json");
  });
  it("reads the first Census match, and null for none or junk", () => {
    expect(parseCensus({ result: { addressMatches: [{ coordinates: { x: -118.25, y: 34.05 } }] } })).toEqual({ lat: 34.05, lng: -118.25 });
    expect(parseCensus({ result: { addressMatches: [] } })).toBeNull();
    expect(parseCensus("oops")).toBeNull();
    expect(parseCensus(null)).toBeNull();
  });
  it("picks the building holding the point, without its closing point", () => {
    const got = pickBuilding({ elements: [sq(34.001, -118.001), sq(34.0, -118.0)] }, { lat: 34.00005, lng: -117.99995 });
    expect(got).toHaveLength(4);
    expect(got![0]).toEqual({ lat: 34.0, lng: -118.0 });
  });
  it("falls back to the nearest building, and ignores non-ways", () => {
    const got = pickBuilding({ elements: [{ type: "node", lat: 34, lon: -118 }, sq(34.01, -118.0), sq(34.001, -118.0)] }, { lat: 34.0, lng: -118.0 });
    expect(got![0]).toEqual({ lat: 34.001, lng: -118.0 });
    expect(pickBuilding({ elements: [] }, { lat: 34, lng: -118 })).toBeNull();
    expect(pickBuilding("junk", { lat: 34, lng: -118 })).toBeNull();
  });
});

describe("the OpenStreetMap map fallback", () => {
  it("asks for a small box round the point", () => {
    expect(osmMapUrl({ lat: 34, lng: -118 })).toBe("https://api.openstreetmap.org/api/0.6/map.json?bbox=-118.000600,33.999500,-117.999400,34.000500");
  });
  it("turns building ways and their nodes into outlines, ignoring roads", () => {
    const nodes = [[1, 34, -118], [2, 34, -117.999], [3, 34.001, -117.999]].map(([id, lat, lon]) => ({ type: "node", id, lat, lon }));
    const got = pickBuilding(fromOsmMap({ elements: [...nodes, { type: "way", nodes: [1, 2, 3, 1], tags: { highway: "residential" } }, { type: "way", nodes: [3, 2, 1, 3], tags: { building: "yes" } }] }), { lat: 34, lng: -118 });
    expect(got).toEqual([{ lat: 34.001, lng: -117.999 }, { lat: 34, lng: -117.999 }, { lat: 34, lng: -118 }]);
    expect(fromOsmMap("junk")).toEqual({ elements: [] });
  });
});

describe("county parcels", () => {
  it("reads the county from either Census answer", () => {
    expect(parseCounty({ result: { addressMatches: [{ coordinates: { x: 1, y: 2 }, geographies: { Counties: [{ GEOID: "06065" }] } }] } })).toBe("06065");
    expect(parseCounty({ result: { geographies: { Counties: [{ GEOID: "06059" }] } } })).toBe("06059");
    expect(parseCounty("junk")).toBeNull();
  });
  it("asks the Census for the county with the address, and for a point", () => {
    expect(censusUrl("1 Main St")).toContain("/geographies/onelineaddress?");
    expect(censusUrl("1 Main St")).toContain("layers=Counties");
    expect(censusPointUrl({ lat: 34, lng: -118 })).toContain("geographies/coordinates?x=-118&y=34");
  });
  it("knows the four counties and nothing else", () => {
    for (const geoid of ["06037", "06059", "06065", "06071"]) expect(parcelUrl(geoid, { lat: 34, lng: -118 })).toMatch(/^https:\/\/.+\/query\?.*outFields=[A-Za-z]*&.*f=json/);
    expect(parcelUrl("06073", { lat: 34, lng: -118 })).toBeNull();
  });
  it("picks the parcel holding the point, else the nearest", () => {
    const ring = (x: number, y: number) => [[x, y], [x + 0.001, y], [x + 0.001, y + 0.001], [x, y + 0.001], [x, y]];
    const json = { features: [{ geometry: { rings: [ring(-118.01, 34)] } }, { geometry: { rings: [ring(-118, 34)] } }] };
    expect(pickParcel(json, { lat: 34.0005, lng: -117.9995 })![0]).toEqual({ lat: 34, lng: -118 });
    expect(pickParcel({ features: [] }, { lat: 34, lng: -118 })).toBeNull();
    expect(pickParcel({ error: { code: 499 } }, { lat: 34, lng: -118 })).toBeNull();
  });
});

describe("the neighbourhood (phase 1, corrected)", () => {
  it("asks each county for its lots round the point, with only the parcel number", () => {
    const la = parcelUrl("06037", { lat: 34, lng: -118 }, 0.0014)!;
    expect(la).toContain("geometry=-118.001400,33.998600,-117.998600,34.001400");
    expect(la).toContain("outFields=APN&");
    expect(parcelUrl("06071", { lat: 34, lng: -118 })).toContain("outFields=ParcelNumber&");
    expect(parcelUrl("06059", { lat: 34, lng: -118 })).toContain("outFields=&");
  });
  it("reads every lot with its parcel number", () => {
    const ring = [[-118, 34], [-117.999, 34], [-117.999, 34.001], [-118, 34]];
    expect(parseLots({ features: [{ attributes: { APN: "5555-001-002" }, geometry: { rings: [ring] } }, { attributes: {}, geometry: {} }] }, "06037")).toEqual([
      { apn: "5555-001-002", points: [{ lat: 34, lng: -118 }, { lat: 34, lng: -117.999 }, { lat: 34.001, lng: -117.999 }] },
    ]);
    expect(parseLots("junk", "06037")).toEqual([]);
  });
  it("splits OpenStreetMap ways into buildings and named streets", () => {
    const g = (pts: number[][]) => pts.map(([lat, lon]) => ({ lat, lon }));
    const got = osmFeatures({ elements: [
      { type: "way", tags: { building: "house" }, geometry: g([[34, -118], [34, -117.999], [34.001, -117.999], [34, -118]]) },
      { type: "way", tags: { highway: "residential", name: "W 6th St S" }, geometry: g([[34, -118.002], [34.002, -118.002]]) },
      { type: "way", tags: { highway: "service" }, geometry: g([[34, -118.003], [34.002, -118.003]]) },
    ] });
    expect(got.buildings).toHaveLength(1);
    expect(got.streets).toEqual([{ name: "W 6th St S", points: [{ lat: 34, lng: -118.002 }, { lat: 34.002, lng: -118.002 }] }]);
  });
  it("asks Overpass for buildings and named streets together", () => {
    const body = decodeURIComponent(overpassBody({ lat: 34, lng: -118 }, 150));
    expect(body).toContain("way[building](around:150,34,-118)");
    expect(body).toContain("way[highway][name](around:150,34,-118)");
  });
});
