import { describe, expect, it } from "vitest";
import { freehandOutline, type Pt } from "../lib/freehand";

/** A square traced with many points on each side, ending back at the start, as a hand would. */
function tracedSquare(step = 1): Pt[] {
  const out: Pt[] = [];
  for (let x = 0; x < 100; x += step) out.push({ x, y: 0 });
  for (let y = 0; y < 100; y += step) out.push({ x: 100, y });
  for (let x = 100; x > 0; x -= step) out.push({ x, y: 100 });
  for (let y = 100; y >= 0; y -= step) out.push({ x: 0, y });
  return out;
}

describe("freehandOutline", () => {
  it("thins a traced square to its four corners", () => {
    const out = freehandOutline(tracedSquare(), 2);
    expect(out).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]);
  });

  it("keeps a wobbly path within the corner limit", () => {
    const path = Array.from({ length: 2000 }, (_, i) => {
      const a = (i / 2000) * Math.PI * 2;
      const r = 100 + (i % 2 ? 6 : -6);
      return { x: Math.cos(a) * r, y: Math.sin(a) * r };
    });
    const out = freehandOutline(path, 0.5, 50);
    expect(out.length).toBeGreaterThanOrEqual(3);
    expect(out.length).toBeLessThanOrEqual(50);
  });

  it("gives nothing for a tap, a line or a scribble smaller than the minimum", () => {
    expect(freehandOutline([{ x: 0, y: 0 }, { x: 1, y: 1 }], 2)).toEqual([]);
    expect(freehandOutline([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }], 2)).toEqual([]);
    expect(freehandOutline([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }], 0.5, 200, 10)).toEqual([]);
  });
});
