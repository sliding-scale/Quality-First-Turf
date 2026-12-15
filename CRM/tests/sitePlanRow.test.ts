import { describe, expect, it } from "vitest";
import { MAX_SPACING, cleanSpacing, edgeRow, nearestSide, parseSpacing, rowPoints } from "../lib/site-plan-row";

const close = (pts: { x: number; y: number }[] | null, want: [number, number][]) => {
  expect(pts).not.toBeNull();
  expect(pts!.length).toBe(want.length);
  pts!.forEach((p, i) => {
    expect(p.x).toBeCloseTo(want[i][0], 6);
    expect(p.y).toBeCloseTo(want[i][1], 6);
  });
};

describe("rowPoints (D-229)", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };

  it("puts the first and last half a spacing in from each end: 10 ft at 2.5 ft is 4", () => {
    close(rowPoints(a, b, 2.5, false), [[1.25, 0], [3.75, 0], [6.25, 0], [8.75, 0]]);
  });

  it("with Plant at both ends puts them on the ends: 10 ft at 2.5 ft is 5", () => {
    close(rowPoints(a, b, 2.5, true), [[0, 0], [2.5, 0], [5, 0], [7.5, 0], [10, 0]]);
  });

  it("centres the row when the length is not a whole number of spacings", () => {
    // 11 ft at 2.5: 4 plants 2.5 apart, 1.75 in from each end.
    close(rowPoints(a, { x: 11, y: 0 }, 2.5, false), [[1.75, 0], [4.25, 0], [6.75, 0], [9.25, 0]]);
  });

  it("with both ends on a length that is not a whole number of spacings, spreads them evenly and never closer than asked", () => {
    const pts = rowPoints(a, { x: 11, y: 0 }, 2.5, true)!;
    expect(pts.length).toBe(5);
    expect(pts[0].x).toBeCloseTo(0);
    expect(pts[4].x).toBeCloseTo(11);
    expect(pts[1].x - pts[0].x).toBeGreaterThanOrEqual(2.5);
  });

  it("places one in the middle of a line shorter than one spacing, both ways", () => {
    close(rowPoints(a, { x: 2, y: 0 }, 2.5, false), [[1, 0]]);
    close(rowPoints(a, { x: 2, y: 0 }, 2.5, true), [[1, 0]]);
  });

  it("follows a diagonal line", () => {
    // 3-4-5: 10 ft long at 2.5 ft.
    const pts = rowPoints({ x: 1, y: 2 }, { x: 7, y: 10 }, 2.5, false);
    close(pts, [[1.75, 3], [3.25, 5], [4.75, 7], [6.25, 9]]);
  });

  it("places one at the point for a zero-length line", () => {
    close(rowPoints({ x: 3, y: 4 }, { x: 3, y: 4 }, 2.5, false), [[3, 4]]);
    close(rowPoints({ x: 3, y: 4 }, { x: 3, y: 4 }, 2.5, true), [[3, 4]]);
  });

  it("refuses a spacing of zero, below zero or not a number", () => {
    expect(rowPoints(a, b, 0, false)).toBeNull();
    expect(rowPoints(a, b, -1, true)).toBeNull();
    expect(rowPoints(a, b, Number.NaN, false)).toBeNull();
  });

  it("stops at the limit it is given", () => {
    expect(rowPoints(a, { x: 1000, y: 0 }, 0.1, false, 50)!.length).toBe(50);
  });

  it("is not fooled by floating point: 0.3 ft at 0.1 ft is 3", () => {
    expect(rowPoints(a, { x: 0.3, y: 0 }, 0.1, false)!.length).toBe(3);
  });
});

describe("edgeRow: a side of an area, moved inward (D-229)", () => {
  // A 10 x 6 rectangle; x east, y south.
  const cw = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }];
  const ccw = [...cw].reverse();

  it("moves the top side down into the area", () => {
    const r = edgeRow(cw, 0, 1);
    close([r.a, r.b], [[0, 1], [10, 1]]);
  });

  it("works the same for a polygon drawn the other way round", () => {
    // ccw side 2 runs (10,0) -> (0,0): the top side again.
    const r = edgeRow(ccw, 2, 1);
    close([r.a, r.b], [[10, 1], [0, 1]]);
  });

  it("moves the right side left, and the closing side right", () => {
    close(Object.values(edgeRow(cw, 1, 0.5)), [[9.5, 0], [9.5, 6]]);
    close(Object.values(edgeRow(cw, 3, 0.5)), [[0.5, 6], [0.5, 0]]);
    close(Object.values(edgeRow(ccw, 3, 0.5)), [[0.5, 0], [0.5, 6]]);
  });

  it("with no inset is the side itself", () => {
    close(Object.values(edgeRow(cw, 0, 0)), [[0, 0], [10, 0]]);
  });
});

describe("nearestSide", () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const far = [{ x: 100, y: 100 }, { x: 110, y: 100 }, { x: 110, y: 110 }];

  it("finds the side within the tolerance, closest first", () => {
    expect(nearestSide([far, sq], { x: 5, y: 0.4 }, 1)).toEqual({ poly: 1, index: 0 });
    expect(nearestSide([sq], { x: 9.8, y: 5 }, 1)).toEqual({ poly: 0, index: 1 });
    expect(nearestSide([sq], { x: 0.3, y: 5 }, 1)).toEqual({ poly: 0, index: 3 });
  });

  it("finds nothing away from every side", () => {
    expect(nearestSide([sq], { x: 5, y: 5 }, 1)).toBeNull();
  });
});

describe("spacing field", () => {
  it("filters what is typed to a decimal number", () => {
    expect(cleanSpacing("2.5")).toBe("2.5");
    expect(cleanSpacing("2a.5.1")).toBe("2.51");
    expect(cleanSpacing("-3")).toBe("3");
    expect(cleanSpacing("123456")).toBe("12345");
  });

  it("reads a spacing above 0 and up to the maximum", () => {
    expect(parseSpacing("2.5")).toBe(2.5);
    expect(parseSpacing(".5")).toBe(0.5);
    expect(parseSpacing(String(MAX_SPACING))).toBe(MAX_SPACING);
    expect(parseSpacing("0")).toBeNull();
    expect(parseSpacing("")).toBeNull();
    expect(parseSpacing(".")).toBeNull();
    expect(parseSpacing(String(MAX_SPACING + 1))).toBeNull();
  });
});

describe("insideLot: a row's plants past the lot line are left out", () => {
  const lot = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }];
  it("keeps points inside or on the line and drops those outside", async () => {
    const { insideLot } = await import("../lib/site-plan-bounds");
    const pts = rowPoints({ x: 10, y: 5 }, { x: 30, y: 5 }, 2.5, false)!;
    expect(pts.filter((p) => insideLot(p, lot)).length).toBe(4);
    expect(insideLot({ x: 20, y: 5 }, lot)).toBe(true);
    expect(insideLot({ x: 50, y: 5 }, [])).toBe(true);
  });
});
