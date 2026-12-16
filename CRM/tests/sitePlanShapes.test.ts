import { describe, expect, it } from "vitest";
import { areaSqFtOf, areaLabel, dragShape, CIRCLE_SIDES } from "./sitePlanShapesHelpers";

/* Shapes drawn by dragging from one corner to the opposite one (D-239). */

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("dragging a shape", () => {
  it("a rectangle takes both corners, its sides and area", () => {
    const r = dragShape("rectangle", { x: 0, y: 0 }, { x: 10, y: 6 }, 0);
    expect(r.points).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }]);
    expect([r.width, r.height, r.area]).toEqual([10, 6, 60]);
    close(areaSqFtOf(r.points), 60);
  });
  it("a square keeps its sides equal, the longer drag winning, in the direction dragged", () => {
    const r = dragShape("square", { x: 5, y: 5 }, { x: 1, y: 7 }, 0);
    expect([r.width, r.height, r.area]).toEqual([4, 4, 16]);
    expect(r.points).toEqual([{ x: 5, y: 5 }, { x: 1, y: 5 }, { x: 1, y: 9 }, { x: 5, y: 9 }]);
  });
  it("a circle fills the square between the corners", () => {
    const r = dragShape("circle", { x: 0, y: 0 }, { x: 8, y: 3 }, 0);
    expect(r.points).toHaveLength(CIRCLE_SIDES);
    expect(r.width).toBe(8);
    for (const p of r.points) close(Math.hypot(p.x - 4, p.y - 4), 4);
    close(r.area, Math.PI * 16);
  });
  it("is straight on a turned screen, keeping its size", () => {
    const angle = 30;
    const t = (angle * Math.PI) / 180;
    const fromScreen = (x: number, y: number) => ({ x: x * Math.cos(-t) - y * Math.sin(-t), y: x * Math.sin(-t) + y * Math.cos(-t) });
    const r = dragShape("rectangle", fromScreen(0, 0), fromScreen(10, 6), angle);
    close(r.width, 10);
    close(r.height, 6);
    close(areaSqFtOf(r.points), 60);
    const screen = r.points.map((p) => ({ x: p.x * Math.cos(t) - p.y * Math.sin(t), y: p.x * Math.sin(t) + p.y * Math.cos(t) }));
    close(screen[0].y, screen[1].y);
  });
  it("labels its area", () => {
    expect(areaLabel(16)).toBe("16 sq ft");
    expect(areaLabel(1234.4)).toBe("1,234 sq ft");
    expect(areaLabel(3.14159)).toBe("3.1 sq ft");
  });
});
