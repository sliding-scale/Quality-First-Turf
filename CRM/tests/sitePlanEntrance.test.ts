import { describe, expect, it } from "vitest";
import { addressStreet, planEntrance } from "../../convex/crm/lib/sitePlanEntrance";
import { fromFeet, toFeet } from "../../convex/crm/lib/sitePlanFeet";

/* The property's entrance on the site plan (D-240): on the lot line facing the address's street (the house wall without a lot line),
   unless someone moved it. */

const O = { lat: 34.05, lng: -117.75 };
const ll = (x: number, y: number) => fromFeet({ x, y }, O);
const ft = (p: { lat: number; lng: number }) => toFeet(p, O);
// A 40 × 30 ft house, x east, y south; Old Wood Road runs east–west 60 ft south of it, Hill Drive north–south far to the east.
const house = { points: [ll(-20, -15), ll(20, -15), ll(20, 15), ll(-20, 15)] };
const road = { name: "Old Wood Road", points: [ll(-200, 75), ll(200, 75)] };
const hill = { name: "Hill Drive", points: [ll(300, -200), ll(300, 200)] };
const plan = { center: O, address: "20 Old Wood Rd, Pomona, CA 91766", house, streets: [hill, road] };
const close = (a: number, b: number, tol = 0.05) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("the address's street", () => {
  it("is found by its name without the street type", () => {
    expect(addressStreet("20 Old Wood Rd, Pomona", [hill, road])?.name).toBe("Old Wood Road");
    expect(addressStreet("20 N Old Wood Road", [road])?.name).toBe("Old Wood Road");
    expect(addressStreet("5 Elm St", [hill, road])).toBeNull();
    expect(addressStreet("no number here", [road])).toBeNull();
  });
});

describe("the entrance", () => {
  it("is on the wall facing the street, pointing into the house", () => {
    const e = planEntrance(plan)!;
    const at = ft(e.at);
    close(at.x, 0);
    close(at.y, 15);
    close(e.angle, -90, 0.5); // north, into the house
    expect(e.moved).toBe(false);
  });
  it("faces another street when the address is on it", () => {
    const e = planEntrance({ ...plan, address: "7 Hill Dr" })!;
    const at = ft(e.at);
    close(at.x, 20);
    close(e.angle, 180, 0.5); // west, into the house
  });
  it("is where someone moved it, kept on the outline", () => {
    const e = planEntrance({ ...plan, entrance: { at: ll(-25, 3) } })!;
    const at = ft(e.at);
    close(at.x, -20);
    close(at.y, 3);
    close(e.angle, 0, 0.5); // east, into the house
    expect(e.moved).toBe(true);
  });
  it("goes on the lot line when there is one, house or not, and is none without a street or an outline", () => {
    const lot = { points: [ll(-50, -40), ll(50, -40), ll(50, 45), ll(-50, 45)] };
    for (const h of [null, house]) {
      const e = planEntrance({ ...plan, house: h, parcel: lot })!;
      close(ft(e.at).y, 45);
      close(ft(e.at).x, 0);
      close(e.angle, -90, 0.5);
    }
    expect(planEntrance({ ...plan, streets: [hill], address: "20 Old Wood Rd" })).toBeNull();
    expect(planEntrance({ ...plan, house: null })).toBeNull();
  });
});
