import { describe, expect, it } from "vitest";
import { toFeet } from "../../convex/crm/lib/sitePlanFeet";
import {
  MAX_ITEMS,
  clearPlan,
  deleteSelection,
  duplicate,
  idsInBox,
  itemPosition,
  moveCorner,
  moveSelection,
  pasteCopies,
  placeItems,
  rotateItems,
  selectionPoints,
  withKnownItems,
  setItemPlace,
  setItemPosition,
  setItemRotation,
  snapInGrid,
  snapTargets,
  type EditDoc,
} from "../lib/site-plan-edit";
import { clampToLot, limitMove } from "../lib/site-plan-bounds";

/* The grid editor's pure edits (D-220): what each tool and key does to the plan, in feet around the plan's origin. */

const O = { lat: 33.98, lng: -117.73 };
const ll = (x: number, y: number) => {
  // Feet to lat/lng around O, by the same rule as sitePlanFeet.
  const lat = O.lat - y / 364567.2;
  const lng = O.lng + x / (364567.2 * Math.cos((O.lat * Math.PI) / 180));
  return { lat, lng };
};
const ft = (p: { lat: number; lng: number }) => toFeet(p, O);
let n = 0;
const newId = () => `n${++n}`;

const area = { id: "a1", kind: "area" as const, service: "artificial_grass", location: "Front Yard", points: [ll(0, 0), ll(10, 0), ll(10, 10), ll(0, 10)], closed: true };
const drive = { id: "d1", kind: "driveway" as const, points: [ll(20, 0), ll(30, 0), ll(30, 10)], closed: true };
const doc0: EditDoc = {
  shapes: [area, drive],
  house: { points: [ll(-20, -20), ll(-10, -20), ll(-10, -10)], source: "osm" },
  items: [
    { id: "i1", assetId: "x", at: ll(5, 5), rotation: 0 },
    { id: "i2", assetId: "x", at: ll(40, 40), rotation: 350, place: "Back Yard" },
  ],
};

describe("placeItems", () => {
  it("adds one item per point with new ids", () => {
    const d = placeItems(doc0, "y", [ll(1, 1), ll(2, 2)], newId);
    expect(d.items).toHaveLength(4);
    const added = d.items.slice(2);
    expect(added.map((i) => i.assetId)).toEqual(["y", "y"]);
    expect(new Set(added.map((i) => i.id)).size).toBe(2);
    expect(added.some((i) => doc0.items.some((j) => j.id === i.id))).toBe(false);
    expect(added[0].rotation).toBe(0);
    expect(doc0.items).toHaveLength(2);
  });
  it("uses random ids by default and never goes past the limit", () => {
    const d = placeItems(doc0, "y", [ll(1, 1)]);
    expect(d.items[2].id).toMatch(/[0-9a-f-]{36}/);
    const full: EditDoc = { ...doc0, items: Array.from({ length: MAX_ITEMS - 1 }, (_, i) => ({ id: `f${i}`, assetId: "x", at: ll(i, 0), rotation: 0 })) };
    expect(placeItems(full, "y", [ll(1, 1), ll(2, 2), ll(3, 3)], newId).items).toHaveLength(MAX_ITEMS);
  });
});

describe("moveSelection", () => {
  it("moves an item and an area's corners exactly 1 ft east", () => {
    const d = moveSelection(doc0, ["i1", "a1"], { x: 1, y: 0 }, O);
    const i1 = ft(d.items[0].at);
    expect(i1.x).toBeCloseTo(6, 6);
    expect(i1.y).toBeCloseTo(5, 6);
    d.shapes[0].points.forEach((p, k) => {
      const was = ft(area.points[k]);
      expect(ft(p).x - was.x).toBeCloseTo(1, 6);
      expect(ft(p).y - was.y).toBeCloseTo(0, 6);
    });
    // What was not selected stays.
    expect(d.items[1]).toBe(doc0.items[1]);
    expect(d.shapes[1]).toBe(drive);
    expect(d.house).toBe(doc0.house);
  });
  it("moving the house makes it a drawn house", () => {
    const d = moveSelection(doc0, ["house"], { x: 0, y: 2 }, O);
    expect(d.house?.source).toBe("drawn");
    expect(ft(d.house!.points[0]).y).toBeCloseTo(-18, 6);
  });
});

describe("moveCorner", () => {
  it("moves one corner of a shape or the house", () => {
    const d = moveCorner(doc0, "a1", 2, ll(12, 12));
    expect(ft(d.shapes[0].points[2]).x).toBeCloseTo(12, 6);
    expect(d.shapes[0].points[0]).toBe(area.points[0]);
    const h = moveCorner(doc0, "house", 0, ll(-25, -25));
    expect(h.house?.source).toBe("drawn");
  });
});

describe("rotation", () => {
  it("rotateItems turns by a step and wraps to [0, 360)", () => {
    const d = rotateItems(doc0, ["i1", "i2"], 15);
    expect(d.items[0].rotation).toBe(15);
    expect(d.items[1].rotation).toBe(5);
    expect(rotateItems(doc0, ["i1"], -15).items[0].rotation).toBe(345);
    expect(rotateItems(doc0, ["i1"], 720).items[0].rotation).toBe(0);
  });
  it("setItemRotation sets a typed angle, wrapped", () => {
    expect(setItemRotation(doc0, ["i1"], 370).items[0].rotation).toBe(10);
    expect(setItemRotation(doc0, ["i1"], -90).items[0].rotation).toBe(270);
    expect(setItemRotation(doc0, ["i1"], Number.NaN).items[0].rotation).toBe(0);
  });
});

describe("deleteSelection", () => {
  it("removes items, shapes and the house", () => {
    const d = deleteSelection(doc0, ["i2", "d1", "house"]);
    expect(d.items.map((i) => i.id)).toEqual(["i1"]);
    expect(d.shapes.map((s) => s.id)).toEqual(["a1"]);
    expect(d.house).toBeNull();
  });
});

describe("duplicate and paste", () => {
  it("duplicate offsets 1 ft and returns the new ids", () => {
    const r = duplicate(doc0, ["i1", "a1"], { x: 1, y: 1 }, O, newId);
    expect(r.ids).toHaveLength(2);
    expect(r.doc.items).toHaveLength(3);
    expect(r.doc.shapes).toHaveLength(3);
    const copy = r.doc.items.find((i) => i.id === r.ids.find((id) => r.doc.items.some((j) => j.id === id)))!;
    expect(ft(copy.at).x).toBeCloseTo(6, 6);
    expect(ft(copy.at).y).toBeCloseTo(6, 6);
    expect(copy.assetId).toBe("x");
    const shape = r.doc.shapes.find((s) => r.ids.includes(s.id))!;
    expect(shape.kind).toBe("area");
    expect(ft(shape.points[0]).x).toBeCloseTo(1, 6);
    expect(shape.location).toBe("Front Yard");
  });
  it("defaults to 1 ft and never copies the house", () => {
    const r = duplicate(doc0, ["house", "i2"], undefined, O, newId);
    expect(r.ids).toHaveLength(1);
    expect(ft(r.doc.items[2].at).x).toBeCloseTo(41, 6);
    expect(r.doc.items[2].place).toBe("Back Yard");
  });
  it("stops at 26 areas", () => {
    const many: EditDoc = { ...doc0, shapes: Array.from({ length: 26 }, (_, i) => ({ ...area, id: `a${i}` })) };
    const r = duplicate(many, ["a0"], { x: 1, y: 1 }, O, newId);
    expect(r.ids).toEqual([]);
    expect(r.doc.shapes).toHaveLength(26);
  });
  it("paste puts copies of a clipboard in with an offset", () => {
    const r = pasteCopies(doc0, { items: [doc0.items[0]], shapes: [] }, { x: 1, y: 1 }, O, newId);
    expect(r.doc.items).toHaveLength(3);
    expect(ft(r.doc.items[2].at).x).toBeCloseTo(6, 6);
    expect(r.ids).toEqual([r.doc.items[2].id]);
  });
});

describe("setItemPlace", () => {
  it("sets and clears an item's own place", () => {
    expect(setItemPlace(doc0, "i1", "Side Yard").items[0].place).toBe("Side Yard");
    const cleared = setItemPlace(doc0, "i2", null).items[1];
    expect(cleared.place).toBeUndefined();
    expect("place" in cleared).toBe(false);
  });
});

describe("typed position", () => {
  it("reads and sets an item's position from the reference corner", () => {
    const corner = { x: -10, y: -10 };
    expect(itemPosition(doc0.items[0], O, corner).x).toBeCloseTo(15, 6);
    const d = setItemPosition(doc0, "i1", { x: 3.5, y: 4 + 1 / 12 }, O, corner);
    const p = ft(d.items[0].at);
    expect(p.x).toBeCloseTo(-6.5, 6);
    expect(p.y).toBeCloseTo(-6 + 1 / 12, 6);
  });
});

describe("snapping in the grid frame", () => {
  const targets = { corners: [{ x: 0, y: 0 }], edges: [], centres: [] };
  it("rounds to the grid through the reference corner", () => {
    const r = snapInGrid({ x: 3.4, y: 2.6 }, targets, { tolerance: 0.5, grid: 1, on: true, angle: 0, corner: { x: 0.5, y: 0.5 } });
    expect(r.at).toEqual({ x: 3.5, y: 2.5 });
  });
  it("follows a turned grid", () => {
    // Turned 90°: grid lines still run through the corner, so a point near (2, 3) from the corner lands on it.
    const r = snapInGrid({ x: 2.1, y: 2.9 }, { corners: [], edges: [], centres: [] }, { tolerance: 0.2, grid: 1, on: true, angle: 90, corner: { x: 0, y: 0 } });
    expect(r.at.x).toBeCloseTo(2, 6);
    expect(r.at.y).toBeCloseTo(3, 6);
  });
  it("a corner wins over the grid", () => {
    const r = snapInGrid({ x: 0.3, y: 0.2 }, targets, { tolerance: 0.5, grid: 1 / 12, on: true, angle: 30, corner: { x: 7, y: 7 } });
    expect(r.at.x).toBeCloseTo(0, 6);
    expect(r.at.y).toBeCloseTo(0, 6);
  });
  it("off leaves the point", () => {
    const p = { x: 0.3, y: 0.2 };
    expect(snapInGrid(p, targets, { tolerance: 0.5, grid: 1, on: false, angle: 0, corner: { x: 0, y: 0 } }).at).toEqual(p);
  });
  it("snapTargets leaves out what is being moved", () => {
    const t = snapTargets(doc0, [ll(-50, -50), ll(50, -50), ll(50, 50)], O, new Set(["a1", "i1"]));
    expect(t.corners.some((c) => Math.abs(c.x - 10) < 1e-6 && Math.abs(c.y - 10) < 1e-6)).toBe(false);
    expect(t.corners.some((c) => Math.abs(c.x - 50) < 1e-6 && Math.abs(c.y + 50) < 1e-6)).toBe(true);
    expect(t.centres).toHaveLength(1);
    // The lot, the house and the driveway: three closed outlines of three sides each.
    expect(t.edges.length).toBe(9);
  });
});

describe("idsInBox", () => {
  it("takes items by their centre and shapes wholly inside", () => {
    const project = (p: { lat: number; lng: number }) => ft(p);
    expect(idsInBox(doc0, { x0: -1, y0: -1, x1: 11, y1: 11 }, project).sort()).toEqual(["a1", "i1"]);
    expect(idsInBox(doc0, { x0: 11, y0: 11, x1: -1, y1: -1 }, project).sort()).toEqual(["a1", "i1"]);
    expect(idsInBox(doc0, { x0: 4, y0: 4, x1: 6, y1: 6 }, project)).toEqual(["i1"]);
  });
});

describe("withKnownItems", () => {
  const it0 = (id: string, assetId: string) => ({ id, assetId, at: { lat: 33.68, lng: -117.82 }, rotation: 0 });
  it("keeps a plan whose items are all in the list, as the same object", () => {
    const d = { shapes: [], house: null, items: [it0("i1", "a"), it0("i2", "b")] };
    const r = withKnownItems(d, new Set(["a", "b", "c"]));
    expect(r).toEqual({ doc: d, dropped: 0 });
    expect(r.doc).toBe(d);
  });
  it("drops the copies of an item no longer in the list and counts them", () => {
    const d = { shapes: [], house: null, items: [it0("i1", "a"), it0("i2", "gone"), it0("i3", "gone"), it0("i4", "b")] };
    const r = withKnownItems(d, new Set(["a", "b"]));
    expect(r.doc.items.map((i) => i.id)).toEqual(["i1", "i4"]);
    expect(r.dropped).toBe(2);
  });
});

/* Task 10 (D-220, 2026-12-13): nothing goes outside the property lines, and Clear everything. */
const LOT = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
// An L: the top-right quarter (x 50..100, y 0..50) is not in the lot.
const ELL = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("clampToLot", () => {
  it("leaves a point inside (or on the line) as it is", () => {
    expect(clampToLot({ x: 50, y: 50 }, LOT)).toEqual({ x: 50, y: 50 });
    expect(clampToLot({ x: 100, y: 30 }, LOT)).toEqual({ x: 100, y: 30 });
  });
  it("brings a point outside to the nearest point on the lot line", () => {
    near(clampToLot({ x: 150, y: 50 }, LOT), { x: 100, y: 50 });
    near(clampToLot({ x: -10, y: -20 }, LOT), { x: 0, y: 0 });
    near(clampToLot({ x: 40, y: 130 }, LOT), { x: 40, y: 100 });
  });
  it("works in a lot that is not convex", () => {
    near(clampToLot({ x: 80, y: 45 }, ELL), { x: 80, y: 50 });
    near(clampToLot({ x: 52, y: 10 }, ELL), { x: 50, y: 10 });
  });
  it("has no limit without a lot", () => {
    expect(clampToLot({ x: 500, y: -500 }, [])).toEqual({ x: 500, y: -500 });
    expect(clampToLot({ x: 500, y: -500 }, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toEqual({ x: 500, y: -500 });
  });
});

describe("limitMove", () => {
  it("keeps a move that stays inside", () => {
    expect(limitMove([{ x: 10, y: 10 }, { x: 20, y: 20 }], { x: 5, y: -3 }, LOT)).toEqual({ x: 5, y: -3 });
  });
  it("shortens a move so the farthest point stops on the lot line, without bending the shape", () => {
    near(limitMove([{ x: 90, y: 50 }], { x: 20, y: 0 }, LOT), { x: 10, y: 0 });
    // The second point reaches the line half way: the whole move is halved.
    near(limitMove([{ x: 50, y: 50 }, { x: 90, y: 50 }], { x: 20, y: 6 }, LOT), { x: 10, y: 3 });
  });
  it("lets a point on the line slide along it or come in, but not go out", () => {
    expect(limitMove([{ x: 100, y: 50 }], { x: 0, y: 10 }, LOT)).toEqual({ x: 0, y: 10 });
    expect(limitMove([{ x: 100, y: 50 }], { x: -10, y: 0 }, LOT)).toEqual({ x: -10, y: 0 });
    near(limitMove([{ x: 100, y: 50 }], { x: 10, y: 0 }, LOT), { x: 0, y: 0 });
  });
  it("stops at the first crossing, even where the move would come back into the lot", () => {
    // From (40, 10) right across the missing quarter of the L would leave at x = 50.
    near(limitMove([{ x: 40, y: 10 }], { x: 70, y: 0 }, ELL), { x: 10, y: 0 });
  });
  it("lets something already outside come in but not go further out", () => {
    expect(limitMove([{ x: 120, y: 50 }], { x: -10, y: 0 }, LOT)).toEqual({ x: -10, y: 0 });
    near(limitMove([{ x: 120, y: 50 }], { x: 10, y: 0 }, LOT), { x: 0, y: 0 });
  });
  it("has no limit without a lot, and nothing to move is no limit", () => {
    expect(limitMove([{ x: 90, y: 50 }], { x: 500, y: 0 }, [])).toEqual({ x: 500, y: 0 });
    expect(limitMove([], { x: 500, y: 0 }, LOT)).toEqual({ x: 500, y: 0 });
  });
});

describe("selectionPoints", () => {
  it("gives every corner of the selected shapes and house and every selected item's centre, in feet", () => {
    const pts = selectionPoints(doc0, ["a1", "i1"], O);
    expect(pts).toHaveLength(5);
    near(pts[0], { x: 0, y: 0 });
    near(pts[4], { x: 5, y: 5 });
    expect(selectionPoints(doc0, ["house"], O)).toHaveLength(3);
    expect(selectionPoints(doc0, [], O)).toEqual([]);
  });
});

describe("clearPlan", () => {
  it("empties the areas, driveways, property lines and items, and keeps the house", () => {
    const c = clearPlan(doc0);
    expect(c.shapes).toEqual([]);
    expect(c.items).toEqual([]);
    expect(c.house).toBe(doc0.house);
  });
});
