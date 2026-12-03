import { describe, expect, it } from "vitest";
import { areaSqFt, fromWorldPx, lengthFt, letter, worldPx } from "../../convex/crm/lib/sitePlanGeo";

const LA = { lat: 34.05, lng: -118.25 };
/** A point `dx` feet east and `dy` feet north of LA. */
const ft = (dx: number, dy: number) => ({
  lat: LA.lat + dy / 3.28084 / 110574,
  lng: LA.lng + dx / 3.28084 / (111320 * Math.cos((LA.lat * Math.PI) / 180)),
});
const rect = [ft(0, 0), ft(20, 0), ft(20, 16), ft(0, 16)];

describe("site plan geometry", () => {
  it("makes a 20 × 16 ft rectangle 320 sq ft", () => expect(areaSqFt(rect)).toBe(320));
  it("does not care which way round the corners go", () => expect(areaSqFt([...rect].reverse())).toBe(320));
  it("never goes negative on a bow-tie, and is 0 under three corners", () => {
    expect(areaSqFt([ft(0, 0), ft(10, 10), ft(10, 0), ft(0, 10)])).toBeGreaterThanOrEqual(0);
    expect(areaSqFt([ft(0, 0), ft(0, 0)])).toBe(0);
    expect(areaSqFt([])).toBe(0);
  });
  it("measures an open line and a closed ring", () => {
    expect(Math.round(lengthFt([ft(0, 0), ft(30, 0)], false))).toBe(30);
    expect(Math.round(lengthFt(rect, true))).toBe(72);
    expect(Math.round(lengthFt(rect, false))).toBe(56);
  });
  it("round-trips world pixels", () => {
    const back = fromWorldPx(worldPx(LA, 20), 20);
    expect(Math.abs(back.lat - LA.lat)).toBeLessThan(1e-7);
    expect(Math.abs(back.lng - LA.lng)).toBeLessThan(1e-7);
  });
  it("letters the areas", () => {
    expect(letter(0)).toBe("A");
    expect(letter(25)).toBe("Z");
  });
});
