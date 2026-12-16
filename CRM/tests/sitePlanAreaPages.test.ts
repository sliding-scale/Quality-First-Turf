import { describe, expect, it } from "vitest";
import { areaSqFt } from "../../convex/crm/lib/sitePlanGeo";
import { planSections } from "../../convex/crm/lib/sitePlanLink";
import { areaPages, inArea, LIGHTING_TITLE, OVERVIEW_TITLE, pageAreas, pickSheetPictures, planPages } from "../../convex/crm/lib/sitePlanSheet";

/* A sheet page for every plan area (D-233): which areas get one, the square feet (measured, else drawn), the items inside the outline, the
   chosen AI picture with the newest as the fallback, and where the pages go. */

const at = { lat: 33.68, lng: -117.82 };
/** A square about 72 ft a side (0.0002° of latitude), centred `dx` degrees east of `at`. */
const sq = (dx = 0) => [
  { lat: at.lat - 0.0001, lng: at.lng + dx - 0.0001 }, { lat: at.lat - 0.0001, lng: at.lng + dx + 0.0001 },
  { lat: at.lat + 0.0001, lng: at.lng + dx + 0.0001 }, { lat: at.lat + 0.0001, lng: at.lng + dx - 0.0001 },
];
type Assets = Parameters<typeof areaPages>[3];
const asset = (kind: string): Assets[string] => ({ name: kind, botanical: "", size: "", kind: kind as never, symbol: "round", color: "green", spread: 3, pending: false });
const assets: Assets = { s: asset("shrub"), t: asset("tree"), l: asset("path light"), f: asset("feature") };
const item = (id: string, assetId: string, p = at) => ({ id, assetId, at: p, rotation: 0 });
const extra = { letters: { a1: "A", a2: "B" }, labels: { a1: "Front Yard A", a2: "Front Yard B" }, pictures: {} };

describe("inArea", () => {
  it("is true inside the outline and false outside it", () => {
    expect(inArea(at, sq())).toBe(true);
    expect(inArea({ lat: at.lat, lng: at.lng + 0.01 }, sq())).toBe(false);
    expect(inArea({ lat: at.lat + 0.00005, lng: at.lng + 0.00005 }, sq())).toBe(true);
  });
  it("is false for an outline of fewer than three corners", () => {
    expect(inArea(at, sq().slice(0, 2))).toBe(false);
  });
  it("follows a concave outline", () => {
    // An L: the notch at the top right is outside.
    const L = [
      { lat: at.lat - 0.0002, lng: at.lng - 0.0002 }, { lat: at.lat - 0.0002, lng: at.lng + 0.0002 }, { lat: at.lat, lng: at.lng + 0.0002 },
      { lat: at.lat, lng: at.lng }, { lat: at.lat + 0.0002, lng: at.lng }, { lat: at.lat + 0.0002, lng: at.lng - 0.0002 },
    ];
    expect(inArea({ lat: at.lat + 0.0001, lng: at.lng + 0.0001 }, L)).toBe(false);
    expect(inArea({ lat: at.lat - 0.0001, lng: at.lng + 0.0001 }, L)).toBe(true);
  });
});

describe("which areas get a page", () => {
  it("closed areas with a service, in drawing order; drafts with no service, open lines and other shapes get none", () => {
    const shapes = [
      { id: "a1", kind: "area", service: "SOD", location: "Front Yard", points: sq(), closed: true },
      { id: "a2", kind: "area", service: "", location: "Front Yard", points: sq(), closed: true },
      { id: "a3", kind: "area", service: undefined, points: sq(), closed: true },
      { id: "d", kind: "driveway", points: sq(), closed: true },
      { id: "a4", kind: "area", service: "Decorative Rock", points: sq(), closed: true },
      { id: "a5", kind: "area", service: "SOD", points: sq().slice(0, 2), closed: true },
    ];
    expect(pageAreas(shapes).map((s) => s.id)).toEqual(["a1", "a4"]);
  });
});

describe("area pages", () => {
  const areas = [
    { id: "a1", kind: "area", service: "Artificial Grass", location: "Front Yard", points: sq(), closed: true },
    { id: "a2", kind: "area", service: "Decorative Rock", location: "Front Yard", points: sq(0.01), closed: true },
  ];

  it("one page per area with its letter, location, service and measured size", () => {
    const pages = areaPages(areas, { a1: 500 }, [], assets, extra);
    expect(pages.map((p) => [p.title, p.kind, p.areaIds])).toEqual([["FRONT YARD A", "area", ["a1"]], ["FRONT YARD B", "area", ["a2"]]]);
    expect(pages[0].area).toEqual({ id: "a1", letter: "A", location: "Front Yard", service: "Artificial Grass", size: 500, drawn: false, picture: null });
    expect(pages[0].groundcover).toEqual([]);
  });

  it("an area not measured yet shows the size drawn on the plan, marked drawn", () => {
    const [, b] = areaPages(areas, { a1: 500 }, [], assets, extra);
    expect(b.area).toMatchObject({ size: areaSqFt(sq(0.01)), drawn: true });
    // About 72 ft by 61 ft at this latitude.
    expect(b.area!.size).toBeGreaterThan(4000);
    expect(b.area!.size).toBeLessThan(4800);
  });

  it("an area with no location and no label is titled by its letter", () => {
    const [p] = areaPages([{ id: "x", kind: "area", service: "SOD", points: sq(), closed: true }], {}, [], assets, { letters: { x: "C" }, labels: {}, pictures: {} });
    expect(p.title).toBe("AREA C");
    expect(p.area).toMatchObject({ letter: "C", location: "", service: "Natural Grass" });
  });

  it("counts the items inside the area only, in the same schedules", () => {
    const items = [item("1", "s"), item("2", "t"), item("3", "l"), item("4", "f"), item("5", "s", { lat: at.lat, lng: at.lng + 0.01 }), item("6", "gone")];
    const [a, b] = areaPages(areas, {}, items, assets, extra);
    expect(a.itemIds).toEqual(["1", "2", "3", "4"]);
    expect(a.counts).toEqual({ shrubs: [{ assetId: "s", qty: 1 }], trees: [{ assetId: "t", qty: 1 }], lights: [{ assetId: "l", qty: 1 }], features: [{ assetId: "f", qty: 1 }] });
    expect(b.itemIds).toEqual(["5"]);
    expect(b.counts.shrubs).toEqual([{ assetId: "s", qty: 1 }]);
  });

  it("carries the area's picture", () => {
    const [a, b] = areaPages(areas, {}, [], assets, { ...extra, pictures: { a2: { url: "https://x/p.png", grassName: "Pasadena" } } });
    expect(a.area!.picture).toBeNull();
    expect(b.area!.picture).toEqual({ url: "https://x/p.png", grassName: "Pasadena" });
  });
});

describe("page order", () => {
  it("overview, places, lighting, then the area pages", () => {
    const areas = [
      { id: "a1", kind: "area", service: "SOD", location: "Front Yard", points: sq(), closed: true },
      { id: "a2", kind: "area", service: "SOD", location: "Back Yard", points: sq(0.01), closed: true },
      { id: "a3", kind: "area", location: "Back Yard", points: sq(0.02), closed: true },
    ];
    const pages = planPages(areas, {}, [item("1", "l")], assets, { letters: { a1: "A", a2: "A", a3: "B" }, labels: { a1: "Front Yard", a2: "Back Yard", a3: "Area B" }, pictures: {} });
    expect(pages.map((p) => [p.kind, p.title])).toEqual([
      ["overview", OVERVIEW_TITLE], ["place", "FRONT YARD"], ["place", "BACK YARD"], ["lighting", LIGHTING_TITLE], ["area", "FRONT YARD"], ["area", "BACK YARD"],
    ]);
  });
});

describe("the AI picture an area page shows", () => {
  const pic = (id: string, createdAt: number, shape: string | null) => ({ _id: id, createdAt, shape });
  const shapeOf = (p: { shape: string | null }) => p.shape;

  it("with none chosen, the newest picture of each area", () => {
    const out = pickSheetPictures([pic("p1", 1, "a1"), pic("p2", 3, "a1"), pic("p3", 2, "a2"), pic("p4", 9, null)], shapeOf, []);
    expect(out).toEqual({ a1: { picture: pic("p2", 3, "a1"), chosen: false }, a2: { picture: pic("p3", 2, "a2"), chosen: false } });
  });

  it("the chosen one, when it is still a picture of that area", () => {
    const out = pickSheetPictures([pic("p1", 1, "a1"), pic("p2", 3, "a1")], shapeOf, [{ planShapeId: "a1", pictureId: "p1" }]);
    expect(out.a1).toEqual({ picture: pic("p1", 1, "a1"), chosen: true });
  });

  it("falls back to the newest when the chosen picture was deleted or belongs to another area", () => {
    expect(pickSheetPictures([pic("p2", 3, "a1")], shapeOf, [{ planShapeId: "a1", pictureId: "p1" }]).a1).toEqual({ picture: pic("p2", 3, "a1"), chosen: false });
    expect(pickSheetPictures([pic("p2", 3, "a1"), pic("p3", 1, "a2")], shapeOf, [{ planShapeId: "a1", pictureId: "p3" }]).a1).toEqual({ picture: pic("p2", 3, "a1"), chosen: false });
  });
});

describe("planSections", () => {
  const plan = [{ id: "a1", name: "", service: "SOD", location: "Front Yard" }];
  const area = (label: string, planShapeId?: string) => ({
    id: "loc1", label, service: "SOD", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [],
    sections: [{ id: "s1", name: "", length: null, width: null, size: null, photoIds: [], ...(planShapeId ? { planShapeId } : {}) }, { id: "s2", name: "", length: null, width: null, size: null, photoIds: [] }],
  });

  it("each worksheet area linked to a plan area that is still at its service and location", () => {
    expect(planSections([area("Front Yard", "a1")], plan)).toEqual([{ areaId: "loc1", sectionId: "s1", planShapeId: "a1" }]);
  });
  it("leaves out a link to a plan area that moved to another location or is gone", () => {
    expect(planSections([area("Back Yard", "a1")], plan)).toEqual([]);
    expect(planSections([area("Front Yard", "a9")], plan)).toEqual([]);
  });
});
