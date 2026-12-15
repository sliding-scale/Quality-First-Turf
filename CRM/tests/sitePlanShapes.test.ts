import { describe, expect, it } from "vitest";
import { areaSqFtOf, parseSize, shapeLabel, shapePoints, sizeFaults, CIRCLE_SIDES } from "./sitePlanShapesHelpers";

/* The Shape tool (D-235): a square, rectangle or circle of a typed size. */

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("the size typed", () => {
  it("takes feet with decimals, above 0 and up to the limit", () => {
    expect(parseSize("4")).toBe(4);
    expect(parseSize(" 4.5 ")).toBe(4.5);
    expect(parseSize(".5")).toBe(0.5);
    for (const bad of ["", "0", "-2", "abc", "4ft", "501"]) expect(parseSize(bad)).toBeNull();
  });
  it("flags the width only for a rectangle", () => {
    expect(sizeFaults({ kind: "square", a: "4", b: "" })).toEqual({ a: false, b: false });
    expect(sizeFaults({ kind: "rectangle", a: "4", b: "" })).toEqual({ a: false, b: true });
    expect(sizeFaults({ kind: "circle", a: "", b: "" })).toEqual({ a: true, b: false });
  });
});

describe("the shape", () => {
  it("is a 4 ft square around the tap, 16 sq ft", () => {
    const pts = shapePoints({ kind: "square", a: "4", b: "" }, { x: 10, y: 20 }, 0)!;
    expect(pts).toEqual([{ x: 8, y: 18 }, { x: 12, y: 18 }, { x: 12, y: 22 }, { x: 8, y: 22 }]);
    close(areaSqFtOf(pts), 16);
  });
  it("is a rectangle with its length across and its width up and down", () => {
    const pts = shapePoints({ kind: "rectangle", a: "10", b: "6" }, { x: 0, y: 0 }, 0)!;
    expect(Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))).toBe(10);
    expect(Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))).toBe(6);
    close(areaSqFtOf(pts), 60);
  });
  it("is a circle of that diameter, about π r²", () => {
    const pts = shapePoints({ kind: "circle", a: "8", b: "" }, { x: 0, y: 0 }, 0)!;
    expect(pts).toHaveLength(CIRCLE_SIDES);
    for (const p of pts) close(Math.hypot(p.x, p.y), 4);
    expect(Math.abs(areaSqFtOf(pts) - Math.PI * 16) / (Math.PI * 16)).toBeLessThan(0.01);
  });
  it("turns back by the canvas's angle, so it is straight on screen, keeping its size", () => {
    const pts = shapePoints({ kind: "rectangle", a: "10", b: "6" }, { x: 0, y: 0 }, 30)!;
    // On screen the canvas turns it by +30°: the first side is then level again.
    const t = (30 * Math.PI) / 180;
    const screen = pts.map((p) => ({ x: p.x * Math.cos(t) - p.y * Math.sin(t), y: p.x * Math.sin(t) + p.y * Math.cos(t) }));
    close(screen[0].y, screen[1].y);
    close(screen[1].x - screen[0].x, 10);
    close(areaSqFtOf(pts), 60);
  });
  it("is nothing with a wrong size, and has a label", () => {
    expect(shapePoints({ kind: "rectangle", a: "10", b: "0" }, { x: 0, y: 0 }, 0)).toBeNull();
    expect(shapeLabel({ kind: "square", a: "4", b: "" })).toBe("4 × 4 ft square");
    expect(shapeLabel({ kind: "rectangle", a: "10", b: "6" })).toBe("10 × 6 ft rectangle");
    expect(shapeLabel({ kind: "circle", a: "8", b: "" })).toBe("8 ft circle");
  });
});
