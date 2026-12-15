import { describe, expect, it } from "vitest";
import { missingGroups, missingPlaces, popupSpot } from "../lib/site-plan-missing";

/* D-232: the "Missing" box on the site plan grid lists the visit's locations and areas no plan area is. Lighting and a location's other
   photos are not missing (the plan cannot hold them) but stay reachable as photos only. The area pop-up sits beside its area, inside the canvas. */

type P = { key: string; areaId: string; sectionId: string | null; location: string; service: string; planShapeId: string | null };
const place = (key: string, over: Partial<P> = {}): P => {
  const [areaId, sectionId = null] = key.split("~");
  return { key, areaId, sectionId, location: "Front Yard", service: "Artificial Grass", planShapeId: null, ...over };
};

describe("missingPlaces", () => {
  it("lists the places no plan area on the plan is", () => {
    const places = [place("L1~a", { planShapeId: "p1" }), place("L1~b"), place("L2~c", { planShapeId: "gone" }), place("L3", { location: "Patio", service: "Pavers" })];
    const got = missingPlaces(places, ["p1"]);
    expect(got.missing.map((p) => p.key)).toEqual(["L1~b", "L2~c", "L3"]);
    expect(got.photosOnly).toEqual([]);
  });
  it("leaves out services the plan cannot hold and a location's other photos, which are photos only", () => {
    const places = [place("L1~a"), place("L1"), place("L4", { service: "Low Voltage Lighting", location: "Location 1" })];
    const got = missingPlaces(places, []);
    expect(got.missing.map((p) => p.key)).toEqual(["L1~a"]);
    expect(got.photosOnly.map((p) => p.key)).toEqual(["L1", "L4"]);
  });
  it("reads the old service name as the plan's", () => {
    expect(missingPlaces([place("L1", { service: "Artificial Grass Installation" })], []).missing).toHaveLength(1);
  });
  it("is empty once everything is on the plan", () => {
    expect(missingPlaces([place("L1~a", { planShapeId: "p1" })], ["p1"])).toEqual({ missing: [], photosOnly: [] });
  });
});

describe("missingGroups", () => {
  it("groups by location in order, with the service", () => {
    const got = missingGroups([place("L1~a"), place("L2", { location: "Patio", service: "Pavers" }), place("L1~b")]);
    expect(got.map((g) => [g.areaId, g.location, g.service, g.places.map((p) => p.key)])).toEqual([
      ["L1", "Front Yard", "Artificial Grass", ["L1~a", "L1~b"]],
      ["L2", "Patio", "Pavers", ["L2"]],
    ]);
  });
});

describe("popupSpot", () => {
  const frame = { w: 1000, h: 700 };
  const size = { w: 300, h: 400 };
  it("goes to the right of the area when there is room, level with its top", () => {
    expect(popupSpot({ x0: 100, y0: 120, x1: 300, y1: 260 }, frame, size)).toEqual({ left: 312, top: 120 });
  });
  it("goes to the left when the right has no room", () => {
    expect(popupSpot({ x0: 600, y0: 120, x1: 800, y1: 260 }, frame, size)).toEqual({ left: 288, top: 120 });
  });
  it("stays inside the canvas when neither side has room, or the area is low", () => {
    expect(popupSpot({ x0: 200, y0: 500, x1: 900, y1: 690 }, frame, size)).toEqual({ left: 690, top: 290 });
    expect(popupSpot({ x0: -400, y0: -50, x1: -100, y1: 20 }, frame, size)).toEqual({ left: 10, top: 10 });
  });
  it("is held to the top when the pop-up is taller than the canvas", () => {
    expect(popupSpot({ x0: 0, y0: 300, x1: 100, y1: 400 }, { w: 1000, h: 300 }, size).top).toBe(10);
  });
});
