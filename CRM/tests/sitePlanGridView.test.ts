import { describe, expect, it } from "vitest";
import {
  MAX_SCALE,
  MIN_SCALE,
  feetLabel,
  fitView,
  fromGridFrame,
  ftToScreen,
  gridSteps,
  lerpView,
  panBy,
  parseView,
  scaleBar,
  scaleBarFeet,
  screenToFt,
  squareToLot,
  toGridFrame,
  zoomAt,
  type View,
} from "../lib/site-plan-view";

const W = 800;
const H = 600;
const close = (a: { x: number; y: number }, b: { x: number; y: number }, d = 6) => {
  expect(a.x).toBeCloseTo(b.x, d);
  expect(a.y).toBeCloseTo(b.y, d);
};

describe("fitView", () => {
  const lot = [{ x: -50, y: -30 }, { x: 50, y: -30 }, { x: 50, y: 30 }, { x: -50, y: 30 }];
  it("centres the lot, north up", () => {
    const v = fitView(lot, W, H);
    expect(v.cx).toBeCloseTo(0);
    expect(v.cy).toBeCloseTo(0);
    expect(v.angle).toBe(0);
  });
  it("fits the whole lot inside the canvas with a margin", () => {
    const v = fitView(lot, W, H);
    for (const p of lot) {
      const s = ftToScreen(v, W, H, p);
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(W);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(H);
    }
    // The lot's width (the tighter side here) takes most of the canvas.
    expect(100 * v.scale).toBeGreaterThan(W * 0.7);
  });
  it("fits a turned view around the turned lot", () => {
    const v = fitView(lot, W, H, 30);
    expect(v.angle).toBe(30);
    for (const p of lot) {
      const s = ftToScreen(v, W, H, p);
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(W);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(H);
    }
  });
  it("with nothing drawn or one point, shows ground around it, never NaN", () => {
    for (const pts of [[], [{ x: 5, y: 7 }]]) {
      const v = fitView(pts, W, H);
      expect(Number.isFinite(v.scale)).toBe(true);
      expect(v.scale).toBeGreaterThanOrEqual(MIN_SCALE);
      expect(v.scale).toBeLessThanOrEqual(MAX_SCALE);
    }
    expect(fitView([{ x: 5, y: 7 }], W, H)).toMatchObject({ cx: 5, cy: 7 });
  });
  it("a zero-sized canvas still gives a finite view", () => {
    const v = fitView(lot, 0, 0);
    expect(Number.isFinite(v.scale) && Number.isFinite(v.cx)).toBe(true);
  });
});

describe("screenToFt and ftToScreen", () => {
  it("round trip with the view turned 30°", () => {
    const v: View = { cx: 12, cy: -40, scale: 7.5, angle: 30 };
    for (const p of [{ x: 0, y: 0 }, { x: 100, y: -3 }, { x: -17.25, y: 44.5 }]) close(screenToFt(v, W, H, ftToScreen(v, W, H, p).x, ftToScreen(v, W, H, p).y), p);
  });
  it("the view's centre is the canvas centre", () => {
    const v: View = { cx: 12, cy: -40, scale: 7.5, angle: 30 };
    close(ftToScreen(v, W, H, { x: 12, y: -40 }), { x: W / 2, y: H / 2 });
  });
  it("turns clockwise: at 90° east points down the screen", () => {
    const v: View = { cx: 0, cy: 0, scale: 10, angle: 90 };
    close(ftToScreen(v, W, H, { x: 1, y: 0 }), { x: W / 2, y: H / 2 + 10 });
  });
});

describe("zoomAt", () => {
  it("keeps the point under the pointer still", () => {
    const v: View = { cx: 3, cy: 4, scale: 6, angle: 30 };
    const under = screenToFt(v, W, H, 610, 95);
    const z = zoomAt(v, W, H, 610, 95, 2.5);
    expect(z.scale).toBeCloseTo(15);
    close(screenToFt(z, W, H, 610, 95), under);
  });
  it("clamps the scale to 0.5 to 120 px per ft", () => {
    const v: View = { cx: 0, cy: 0, scale: 100, angle: 0 };
    expect(zoomAt(v, W, H, 400, 300, 10).scale).toBe(120);
    expect(zoomAt({ ...v, scale: 1 }, W, H, 400, 300, 0.01).scale).toBe(0.5);
    expect(MIN_SCALE).toBe(0.5);
    expect(MAX_SCALE).toBe(120);
  });
  it("at the limit, nothing moves", () => {
    const v: View = { cx: 3, cy: 4, scale: 120, angle: 15 };
    const z = zoomAt(v, W, H, 100, 100, 2);
    expect(z.cx).toBeCloseTo(3);
    expect(z.cy).toBeCloseTo(4);
  });
});

describe("panBy", () => {
  it("moves the ground with the hand, in a turned view too", () => {
    const v: View = { cx: 0, cy: 0, scale: 4, angle: 30 };
    const before = screenToFt(v, W, H, 200, 200);
    const p = panBy(v, 35, -12);
    close(screenToFt(p, W, H, 235, 188), before);
  });
});

describe("squareToLot", () => {
  it("levels the longest side running at 30°", () => {
    const a = (30 * Math.PI) / 180;
    const along = { x: 100 * Math.cos(a), y: 100 * Math.sin(a) };
    const across = { x: -40 * Math.sin(a), y: 40 * Math.cos(a) };
    const lot = [{ x: 0, y: 0 }, along, { x: along.x + across.x, y: along.y + across.y }, across];
    const angle = squareToLot(lot);
    expect([-30, 330]).toContainEqual(Math.round(angle * 1000) / 1000);
    // And the side does come out level on screen.
    const v: View = { cx: 0, cy: 0, scale: 1, angle };
    const p = ftToScreen(v, W, H, lot[0]);
    const q = ftToScreen(v, W, H, lot[1]);
    expect(q.y - p.y).toBeCloseTo(0);
  });
  it("turns the least: a side at 170° turns by 10°, not 190°", () => {
    const a = (170 * Math.PI) / 180;
    const lot = [{ x: 0, y: 0 }, { x: 80 * Math.cos(a), y: 80 * Math.sin(a) }, { x: 0, y: 5 }];
    expect(squareToLot(lot)).toBeCloseTo(10);
  });
  it("with no lot, north up", () => {
    expect(squareToLot([])).toBe(0);
    expect(squareToLot([{ x: 1, y: 1 }])).toBe(0);
  });
});

describe("gridSteps", () => {
  it("leaves out lines closer than 6 px", () => {
    expect(gridSteps(2)).toEqual([5, 10]);
    expect(gridSteps(20)).toEqual([1, 5, 10]);
    expect(gridSteps(6)).toEqual([1, 5, 10]);
    expect(gridSteps(0.5)).toEqual([]);
    expect(gridSteps(0.6)).toEqual([10]);
  });
});

describe("the grid frame", () => {
  it("round trips, and the reference corner is its 0,0", () => {
    const corner = { x: -50, y: -30 };
    close(toGridFrame(corner, 30, corner), { x: 0, y: 0 });
    const p = { x: 12.5, y: -7 };
    close(fromGridFrame(toGridFrame(p, 30, corner), 30, corner), p);
  });
  it("is level on screen: a grid line along u is horizontal in the view", () => {
    const corner = { x: 4, y: 9 };
    const v: View = { cx: 0, cy: 0, scale: 5, angle: 30 };
    const a = ftToScreen(v, W, H, fromGridFrame({ x: 0, y: 3 }, 30, corner));
    const b = ftToScreen(v, W, H, fromGridFrame({ x: 10, y: 3 }, 30, corner));
    expect(b.y - a.y).toBeCloseTo(0);
    expect(b.x - a.x).toBeCloseTo(50);
  });
});

describe("lerpView", () => {
  it("goes from one view to the other, the short way round", () => {
    const a: View = { cx: 0, cy: 0, scale: 1, angle: 350 };
    const b: View = { cx: 10, cy: -10, scale: 4, angle: 10 };
    expect(lerpView(a, b, 0)).toEqual(a);
    expect(lerpView(a, b, 1)).toEqual(b);
    const m = lerpView(a, b, 0.5);
    expect(m.scale).toBeCloseTo(2); // halfway in zoom feels even
    expect(((m.angle % 360) + 360) % 360).toBeCloseTo(0);
  });
});

describe("scaleBarFeet", () => {
  it("picks a round length near 100 px", () => {
    expect(scaleBarFeet(10)).toBe(10);
    expect(scaleBarFeet(1)).toBe(100);
    expect(scaleBarFeet(120)).toBe(1);
    expect(scaleBarFeet(0.5)).toBe(200);
  });
});

describe("feetLabel", () => {
  it("writes feet and inches", () => {
    expect(feetLabel(12.25)).toBe(`12' 3"`);
    expect(feetLabel(0)).toBe(`0' 0"`);
    expect(feetLabel(11.99)).toBe(`12' 0"`);
    expect(feetLabel(-2.5)).toBe(`-2' 6"`);
  });
});

describe("parseView", () => {
  it("reads a stored view and refuses anything else", () => {
    const v: View = { cx: 1, cy: 2, scale: 3, angle: 4 };
    expect(parseView(JSON.stringify(v))).toEqual(v);
    expect(parseView(null)).toBeNull();
    expect(parseView("nope")).toBeNull();
    expect(parseView(JSON.stringify({ cx: 1, cy: 2, scale: "3", angle: 4 }))).toBeNull();
    expect(parseView(JSON.stringify({ cx: 1, cy: 2, scale: 0, angle: 4 }))).toBeNull();
    expect(parseView(JSON.stringify({ ...v, scale: 1000 }))?.scale).toBe(120);
  });
});

describe("scaleBar", () => {
  const W = 800;
  const H = 600;
  /** Where a screen x lands in the grid's frame (the grid is level with the screen). */
  const gridX = (v: View, corner: { x: number; y: number }, sx: number) => toGridFrame({ x: v.cx, y: v.cy }, v.angle, corner).x + (sx - W / 2) / v.scale;
  const gridY = (v: View, corner: { x: number; y: number }, sy: number) => toGridFrame({ x: v.cx, y: v.cy }, v.angle, corner).y + (sy - H / 2) / v.scale;
  const onLine = (g: number, step: number) => expect(Math.abs(g / step - Math.round(g / step))).toBeLessThan(1e-6);

  it("starts on a vertical grid line and is a whole number of the finest squares", () => {
    const v: View = { cx: 3.3, cy: -7.1, scale: 10, angle: 0 };
    const b = scaleBar(v, W, H, { x: 0, y: 0 });
    expect(b.step).toBe(1);
    expect(b.feet).toBe(10);
    onLine(gridX(v, { x: 0, y: 0 }, b.x0), 1);
    onLine(gridY(v, { x: 0, y: 0 }, b.y), 1);
    expect(b.x0).toBeGreaterThanOrEqual(12);
    expect(b.x0).toBeLessThan(12 + 10 + 1e-9);
    expect(b.x1 - b.x0).toBeCloseTo(100, 9);
    expect(b.ticks).toHaveLength(11);
    b.ticks.forEach((t, i) => expect(t).toBeCloseTo(b.x0 + i * 10, 9));
    expect(b.y).toBeLessThanOrEqual(H - 12);
  });
  it("follows the grid when it is squared to the lot and runs through a reference corner", () => {
    const corner = { x: 12.7, y: -4.2 };
    const v: View = { cx: 40, cy: 25, scale: 2, angle: -30 };
    const b = scaleBar(v, W, H, corner);
    expect(b.step).toBe(5);
    expect(b.feet % 5).toBe(0);
    expect(b.feet).toBe(50);
    onLine(gridX(v, corner, b.x0), 5);
    onLine(gridX(v, corner, b.x1), 5);
    onLine(gridY(v, corner, b.y), 5);
    expect(b.ticks).toHaveLength(11);
    expect(b.ticks[1] - b.ticks[0]).toBeCloseTo(10, 9);
  });
  it("fits a narrow canvas", () => {
    const v: View = { cx: 0, cy: 0, scale: 10, angle: 0 };
    const b = scaleBar(v, 90, H, { x: 0, y: 0 });
    expect(b.x1).toBeLessThanOrEqual(90);
    expect(b.feet).toBeGreaterThanOrEqual(1);
  });
  it("with no grid drawn, is a plain bar of a round length", () => {
    const v: View = { cx: 0, cy: 0, scale: 0.5, angle: 0 };
    const b = scaleBar(v, W, H, { x: 0, y: 0 });
    expect(b.step).toBe(0);
    expect(b.feet).toBe(200);
    expect(b.x1 - b.x0).toBeCloseTo(100, 9);
    expect(b.ticks).toEqual([b.x0, b.x1]);
  });
});
