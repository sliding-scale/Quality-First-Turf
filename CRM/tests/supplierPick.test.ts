import { describe, expect, it } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { arrangeChoices, carriersOf } from "../../convex/crm/lib/suppliers";
import { ELSE, offOption, pickFor } from "../lib/supplier-pick";

const id = (s: string) => s as Id<"suppliers">;
const choice = (s: string, name = s) => ({ id: id(s), name });

describe("what a supplier box picks (D-139)", () => {
  const choices = [choice("a", "Alpha"), choice("b", "Bravo")];
  const first = { supplierId: id("off"), name: "Closed Yard" };

  it("picks a listed supplier, or none", () => {
    expect(pickFor("a", choices, first, "Depot")).toEqual({ supplierId: "a", name: "Alpha", choice: choices[0] });
    expect(pickFor("", choices, first, "Depot")).toEqual({ supplierId: null, name: "" });
  });
  it("brings back a typed name when Someone else is picked again", () => {
    expect(pickFor(ELSE, choices, first, "Depot")).toEqual({ supplierId: null, name: "Depot" });
    expect(pickFor(ELSE, choices, first, "")).toEqual({ supplierId: null, name: "" });
  });
  it("keeps offering the switched-off supplier the record started with", () => {
    expect(offOption(first, choices)).toEqual(first);
    expect(pickFor("off", choices, first, "")).toEqual({ supplierId: "off", name: "Closed Yard" });
    expect(offOption({ supplierId: id("a"), name: "Alpha" }, choices)).toBeNull();
    expect(offOption({ supplierId: null, name: "Depot" }, choices)).toBeNull();
  });
});

describe("which suppliers carry an order's materials", () => {
  it("finds those on every list, those on any, and the first list's order", () => {
    expect(carriersOf([["a", "b"], ["b", "c"]])).toEqual({ all: ["b"], listed: ["a", "b", "c"], first: ["a", "b"] });
    expect(carriersOf([])).toEqual({ all: [], listed: [], first: [] });
    expect(carriersOf([["a"], []])).toEqual({ all: [], listed: ["a"], first: ["a"] });
  });
  it("puts carriers of everything first, then the first list's order, then other carriers, then the rest by name", () => {
    const all = [choice("z", "Zulu"), choice("c", "Charlie"), choice("d", "Delta"), choice("a", "Alpha"), choice("b", "Bravo")];
    const got = arrangeChoices(all, carriersOf([["a", "b"], ["b", "c"]]));
    expect(got.map((s) => [s.id, s.carriesAll, s.listed])).toEqual([["b", true, true], ["a", false, true], ["c", false, true], ["d", false, false], ["z", false, false]]);
  });
});
