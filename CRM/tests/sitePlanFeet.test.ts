import { describe, expect, it } from "vitest";
import { fromFeet, itemPlace, planOrigin, pointInPolygon, referenceCorner, toFeet } from "../../convex/crm/lib/sitePlanFeet";

const O = { lat: 33.98, lng: -117.73 };

describe("feet conversion", () => {
  it("round trip within 0.01 ft", () => {
    const back = toFeet(fromFeet({ x: 120.5, y: -80.25 }, O), O);
    expect(back.x).toBeCloseTo(120.5, 2);
    expect(back.y).toBeCloseTo(-80.25, 2);
  });

  it("one degree of latitude", () => {
    expect(toFeet({ lat: O.lat - 0.001, lng: O.lng }, O).y).toBeCloseTo(364.567, 2);
  });

  it("planOrigin uses the lot centroid, else the centre", () => {
    const parcel = { points: [{ lat: 1, lng: 1 }, { lat: 1, lng: 3 }, { lat: 3, lng: 3 }, { lat: 3, lng: 1 }] };
    expect(planOrigin({ parcel, center: O })).toEqual({ lat: 2, lng: 2 });
    expect(planOrigin({ parcel: null, center: O })).toEqual(O);
    expect(planOrigin({ center: O })).toEqual(O);
  });
});

describe("referenceCorner", () => {
  it("without a lot is the origin", () => {
    expect(referenceCorner(null, O)).toEqual({ x: 0, y: 0 });
    expect(referenceCorner([], O)).toEqual({ x: 0, y: 0 });
  });

  it("is the corner with the smallest x + y", () => {
    const c = fromFeet({ x: 0, y: 0 }, O);
    const pts = [fromFeet({ x: 50, y: 50 }, O), fromFeet({ x: -50, y: 50 }, O), fromFeet({ x: -50, y: -50 }, O), fromFeet({ x: 50, y: -50 }, O)];
    void c;
    const r = referenceCorner(pts, O);
    expect(r.x).toBeCloseTo(-50, 2);
    expect(r.y).toBeCloseTo(-50, 2);
  });
});

describe("pointInPolygon", () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  it("inside and outside", () => {
    expect(pointInPolygon({ x: 5, y: 5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, sq)).toBe(false);
  });
  it("concave notch", () => {
    const u = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 7, y: 10 }, { x: 7, y: 4 }, { x: 3, y: 4 }, { x: 3, y: 10 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 5, y: 7 }, u)).toBe(false);
    expect(pointInPolygon({ x: 5, y: 2 }, u)).toBe(true);
    expect(pointInPolygon({ x: 1, y: 7 }, u)).toBe(true);
  });
});

describe("itemPlace overlapping areas", () => {
  const sq = (x0: number, x1: number) => [fromFeet({ x: x0, y: 0 }, O), fromFeet({ x: x1, y: 0 }, O), fromFeet({ x: x1, y: 20 }, O), fromFeet({ x: x0, y: 20 }, O)];
  const areas = [
    { id: "a", location: "Front Yard", points: sq(0, 20), closed: true },
    { id: "b", location: "Back Yard", points: sq(10, 40), closed: true },
  ];
  it("first area in order wins", () => {
    expect(itemPlace({ at: fromFeet({ x: 15, y: 10 }, O) }, areas)).toBe("Front Yard");
  });
  it("falls back to item.place, else null", () => {
    expect(itemPlace({ at: fromFeet({ x: 100, y: 10 }, O), place: "Back Yard" }, areas)).toBe("Back Yard");
    expect(itemPlace({ at: fromFeet({ x: 100, y: 10 }, O) }, areas)).toBeNull();
  });
  it("trims and collapses spaces", () => {
    const a = [{ id: "a", location: "Front  Yard ", points: sq(0, 20), closed: true }];
    expect(itemPlace({ at: fromFeet({ x: 5, y: 10 }, O) }, a)).toBe("Front Yard");
  });
  it("skips open areas and areas without a location", () => {
    const a = [
      { id: "o", location: "Open", points: sq(0, 20), closed: false },
      { id: "n", points: sq(0, 20), closed: true },
    ];
    expect(itemPlace({ at: fromFeet({ x: 5, y: 10 }, O), place: "P" }, a)).toBe("P");
  });
});
