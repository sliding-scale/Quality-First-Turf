import { describe, expect, it } from "vitest";
import { nudgeStep, rotateSnap, snapPoint, type Target } from "../lib/site-plan-snap";

const lot: Target = {
  corners: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }],
  edges: [[{ x: 0, y: 0 }, { x: 40, y: 0 }], [{ x: 40, y: 0 }, { x: 40, y: 30 }], [{ x: 40, y: 30 }, { x: 0, y: 30 }], [{ x: 0, y: 30 }, { x: 0, y: 0 }]],
  centres: [],
};
const o = { tolerance: 0.5, grid: 1, on: true };

describe("snapPoint", () => {
  it("corner beats a closer grid point", () => {
    const r = snapPoint({ x: 0.2, y: 0.1 }, lot, { ...o, grid: 0.25 });
    expect(r.at).toEqual({ x: 0, y: 0 });
  });
  it("edge snap within tolerance", () => {
    const r = snapPoint({ x: 20.3, y: 0.2 }, lot, { ...o, grid: 10 });
    expect(r.at.y).toBeCloseTo(0, 6);
    expect(r.at.x).toBeCloseTo(20.3, 6);
  });
  it("grid when away from corners and edges", () => {
    expect(snapPoint({ x: 3.4, y: 3.6 }, lot, o).at).toEqual({ x: 3, y: 4 });
  });
  it("off returns the point unchanged", () => {
    const p = { x: 0.2, y: 3.3 };
    const r = snapPoint(p, lot, { ...o, on: false });
    expect(r.at).toEqual(p);
    expect(r.guide).toBeNull();
  });
  it("aligns with a centre and gives a guide", () => {
    const t: Target = { corners: [], edges: [], centres: [{ x: 10, y: 50 }] };
    const r = snapPoint({ x: 10.3, y: 20.4 }, t, { ...o, grid: 1 });
    expect(r.at.x).toBeCloseTo(10, 6);
    expect(r.guide).not.toBeNull();
    expect(r.guide!.from.x).toBeCloseTo(10, 6);
    expect(r.guide!.to.x).toBeCloseTo(10, 6);
  });
  it("a corner is not pulled off by a nearby centre", () => {
    const t: Target = { ...lot, centres: [{ x: 0.4, y: 20 }] };
    const r = snapPoint({ x: 0.2, y: 0.1 }, t, o);
    expect(r.at).toEqual({ x: 0, y: 0 });
    expect(r.guide).toBeNull();
  });
  it("a vertical edge keeps its x against a nearby centre", () => {
    const t: Target = { ...lot, centres: [{ x: 40.4, y: 25 }] };
    const r = snapPoint({ x: 39.9, y: 15.2 }, t, { ...o, grid: 10 });
    expect(r.at.x).toBeCloseTo(40, 6);
    expect(r.guide).toBeNull();
  });
  it("no guide when nothing aligns", () => {
    const t: Target = { corners: [], edges: [], centres: [{ x: 10, y: 50 }] };
    expect(snapPoint({ x: 14, y: 20 }, t, o).guide).toBeNull();
  });
});

describe("nudgeStep", () => {
  it("1, 5, 1/12", () => {
    expect(nudgeStep({ shift: false, alt: false })).toBe(1);
    expect(nudgeStep({ shift: true, alt: false })).toBe(5);
    expect(nudgeStep({ shift: false, alt: true })).toBeCloseTo(1 / 12, 10);
  });
});

describe("rotateSnap", () => {
  it("15 degree steps", () => {
    expect(rotateSnap(52, false)).toBe(45);
    expect(rotateSnap(52, true)).toBe(52);
    expect(rotateSnap(-10, false)).toBe(345);
    expect(rotateSnap(359, false)).toBe(0);
  });
});
