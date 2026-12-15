import { describe, expect, it } from "vitest";
import { worldPx } from "../../convex/crm/lib/sitePlanGeo";
import { fitBox, lightSize, pagePoints, pxPerFoot, SCHEDULES_TITLE, SHEET_ASPECT, SHEET_ZOOM, shownPages } from "../lib/sheet-fit";

/* Each sheet page's map (D-219, D-220): the map column's shape (SHEET_ASPECT), padded, never smaller than about 40 ft across. */
describe("fitBox", () => {
  it("is null without points", () => expect(fitBox([])).toBeNull());

  it("pads a wide set and keeps the map column's shape, centred", () => {
    const b = fitBox([{ x: 0, y: 0 }, { x: 1000, y: 100 }])!;
    expect(b.w).toBeCloseTo(1160);
    expect(b.w / b.h).toBeCloseTo(SHEET_ASPECT);
    expect(b.x + b.w / 2).toBeCloseTo(500);
    expect(b.y + b.h / 2).toBeCloseTo(50);
  });

  it("widens a tall set to the page's shape", () => {
    const b = fitBox([{ x: 0, y: 0 }, { x: 100, y: 1000 }])!;
    expect(b.h).toBeCloseTo(1160);
    expect(b.w).toBeCloseTo(1160 * SHEET_ASPECT);
  });

  it("fits the box to a given aspect; the default is the printed map column's", () => {
    expect(SHEET_ASPECT).toBeCloseTo(7.0 / 7.4);
    const b = fitBox([{ x: 0, y: 0 }, { x: 1000, y: 100 }], 4 / 3)!;
    expect(b.w / b.h).toBeCloseTo(4 / 3);
    expect(b.w).toBeCloseTo(1160);
    expect(b.x + b.w / 2).toBeCloseTo(500);
    const c = fitBox([{ x: 10, y: 10 }], 2)!;
    expect(c.w).toBeGreaterThanOrEqual(400);
    expect(c.w / c.h).toBeCloseTo(2);
  });

  it("shows at least the minimum stretch around one small bed", () => {
    const b = fitBox([{ x: 10, y: 10 }])!;
    expect(b.w).toBe(400);
    expect(b.h).toBeCloseTo(400 / SHEET_ASPECT);
    expect(b.x).toBe(-190);
  });
});

/* Placed items (D-220): a page's map takes in its own items as well as its areas, and items draw at real size. */
describe("pagePoints", () => {
  const sq = (lat: number, lng: number, d = 0.0001) => [{ lat, lng }, { lat, lng: lng + d }, { lat: lat + d, lng: lng + d }, { lat: lat + d, lng }];
  const plan = {
    center: { lat: 33.8, lng: -117.8 },
    parcel: { points: sq(33.79, -117.81, 0.01) },
    house: sq(33.8, -117.8, 0.00005),
    shapes: [{ id: "a", points: sq(33.8, -117.8) }, { id: "b", points: sq(33.805, -117.805) }],
    items: [{ id: "i1", at: { lat: 33.8005, lng: -117.8005 } }, { id: "i2", at: { lat: 33.81, lng: -117.79 } }],
  };
  const px = (p: { lat: number; lng: number }) => worldPx(p, SHEET_ZOOM);
  const within = (b: { x: number; y: number; w: number; h: number }, q: { x: number; y: number }) => q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h;

  it("fits a place page to its areas and its own items", () => {
    const pts = pagePoints(plan, { areaIds: ["a"], itemIds: ["i1"] });
    const box = fitBox(pts.map(px))!;
    expect(within(box, px(plan.items[0].at))).toBe(true);
    expect(pts).toContainEqual(plan.items[0].at);
    expect(pts).not.toContainEqual(plan.items[1].at);
    expect(within(box, px(plan.shapes[1].points[0]))).toBe(false);
  });

  it("fits the whole property and every item on the first page", () => {
    const pts = pagePoints(plan, { areaIds: null, itemIds: null });
    expect(pts).toContainEqual(plan.items[1].at);
    expect(pts).toContainEqual(plan.parcel.points[0]);
    expect(pts).toContainEqual(plan.house[0]);
  });

  it("falls back to the plan's centre with nothing drawn", () => {
    expect(pagePoints({ center: plan.center, shapes: [], items: [] }, { areaIds: null, itemIds: null })).toEqual([plan.center]);
  });
});

describe("pxPerFoot", () => {
  it("is about 8.2 map pixels a foot at the equator and more further north", () => {
    expect(pxPerFoot(0)).toBeCloseTo(8.17, 1);
    expect(pxPerFoot(60)).toBeCloseTo(pxPerFoot(0) * 2, 5);
  });
});

describe("lightSize", () => {
  it("is 1 ft, or 8 screen pixels when a foot is smaller", () => {
    expect(lightSize(10, 0.25)).toBe(10);
    expect(lightSize(10, 2.5)).toBe(20);
  });
});

/* The quote's schedules get a page of their own at the end of the sheet (print fix, D-220): page 1 keeps only the short schedules. */
describe("shownPages", () => {
  it("adds a SCHEDULES page after the plan's pages when the quote has schedules", () => {
    const out = shownPages(["SITE PLAN", "FRONT YARD", "LOW VOLTAGE LIGHTING"], 2);
    expect(out.map((p) => (p.kind === "plan" ? p.page : p.title))).toEqual(["SITE PLAN", "FRONT YARD", "LOW VOLTAGE LIGHTING", SCHEDULES_TITLE]);
    expect(out.at(-1)!.kind).toBe("schedules");
    expect(SCHEDULES_TITLE).toBe("SCHEDULES");
  });

  it("counts the area pages (D-233) and keeps SCHEDULES last, so Page N of M includes them", () => {
    const out = shownPages(["SITE PLAN", "LOW VOLTAGE LIGHTING", "FRONT YARD A", "FRONT YARD B"], 1);
    expect(out).toHaveLength(5);
    expect(out.map((p) => (p.kind === "plan" ? p.page : p.title))).toEqual(["SITE PLAN", "LOW VOLTAGE LIGHTING", "FRONT YARD A", "FRONT YARD B", SCHEDULES_TITLE]);
  });

  it("adds no page without schedules", () => {
    expect(shownPages(["SITE PLAN"], 0)).toEqual([{ kind: "plan", page: "SITE PLAN" }]);
  });
});
