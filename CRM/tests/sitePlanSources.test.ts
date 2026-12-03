import { describe, expect, it } from "vitest";
import { censusUrl, fromOsmMap, osmMapUrl, parseCensus, pickBuilding } from "../../convex/crm/lib/sitePlanSources";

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
