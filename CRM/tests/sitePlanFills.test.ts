import { describe, expect, it } from "vitest";
import { FILLS, fillFor } from "../lib/site-plan-fills";

/* The plan sheet's material textures (D-218): one per kind of material, none for an area with no service. */

describe("fillFor", () => {
  it("gives different textures to rock and grass, and none without a service", () => {
    expect(fillFor("Decorative Rock")).not.toBeNull();
    expect(fillFor("Artificial Grass")).not.toBeNull();
    expect(fillFor("Decorative Rock")).not.toBe(fillFor("Artificial Grass"));
    expect(fillFor(undefined)).toBeNull();
    expect(fillFor("")).toBeNull();
  });
  it("gives any other service the light hatch", () => {
    expect(fillFor("Fire Pits")).toBe("spf-hatch");
  });
  it("has unique ids", () => {
    expect(new Set(FILLS.map((f) => f.id)).size).toBe(FILLS.length);
  });
});
