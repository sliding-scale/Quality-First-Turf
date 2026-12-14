import { describe, expect, it } from "vitest";
import { areaLabels, onWorksheet, planChoices, planLetters, withPlanAreas, worksheetLetters, type PlanArea } from "../../convex/crm/lib/sitePlanLink";
import type { VisitAreaInput } from "../../convex/crm/lib/visitData";

/* Phase 1 of the site plan (D-173): plan areas join the worksheet by service and location, with no size; sizes are measured on site. */

const grass = "Artificial Grass";
const loc = (over: Partial<VisitAreaInput>): VisitAreaInput => ({ id: "L1", label: "Front Yard", service: grass, installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [], ...over });
const plan = (id: string, over: Partial<PlanArea> = {}): PlanArea => ({ id, name: "", service: grass, location: "Front Yard", ...over });
const photo = "p1" as never;

describe("withPlanAreas", () => {
  it("adds plan areas to the location of the same service and name, without a size", () => {
    const got = withPlanAreas([loc({ sections: [{ id: "s1", name: "", length: 10, width: 10, size: 100, photoIds: [] }] })], [plan("A", { name: "Lawn", location: " front yard " })]);
    expect(got).toHaveLength(1);
    expect(got[0].sections).toEqual([
      { id: "s1", name: "", length: 10, width: 10, size: 100, photoIds: [] },
      { id: "A", name: "Lawn", length: null, width: null, size: null, photoIds: [], planShapeId: "A" },
    ]);
  });
  it("makes a new location when none matches", () => {
    const got = withPlanAreas([loc({})], [plan("A", { service: "Pavers", location: "Patio" })]);
    expect(got).toHaveLength(2);
    expect(got[1]).toMatchObject({ label: "Patio", service: "Pavers", installType: "", notes: "", photoIds: [], sections: [{ id: "A", planShapeId: "A", size: null }] });
  });
  it("keeps what was measured and a name typed, and fills an empty name", () => {
    const measured = { id: "A", name: "", length: 20, width: 16, size: 320, photoIds: [photo], planShapeId: "A" };
    const got = withPlanAreas([loc({ sections: [measured] })], [plan("A", { name: "Lawn" })]);
    expect(got[0].sections).toEqual([{ ...measured, name: "Lawn" }]);
    const named = withPlanAreas([loc({ sections: [{ ...measured, name: "Mine" }] })], [plan("A", { name: "Lawn" })]);
    expect(named[0].sections![0].name).toBe("Mine");
  });
  it("replaces the customer form's single estimate", () => {
    const got = withPlanAreas([loc({ quantity: 800 })], [plan("A")]);
    expect(got[0]).toMatchObject({ quantity: null, sections: [{ id: "A" }] });
  });
  it("drops an empty area whose plan area went away, and unlinks one with photos or a size", () => {
    const empty = { id: "A", name: "", length: null, width: null, size: null, photoIds: [], planShapeId: "A" };
    const kept = { id: "B", name: "", length: null, width: null, size: 50, photoIds: [], planShapeId: "B" };
    const got = withPlanAreas([loc({ sections: [empty, kept] })], []);
    expect(got[0].sections).toEqual([{ id: "B", name: "", length: null, width: null, size: 50, photoIds: [] }]);
  });
  it("moves an empty area to its new location", () => {
    const empty = { id: "A", name: "", length: null, width: null, size: null, photoIds: [], planShapeId: "A" };
    const got = withPlanAreas([loc({ sections: [empty] })], [plan("A", { location: "Back Yard" })]);
    expect(got[0].sections).toEqual([]);
    expect(got[1]).toMatchObject({ label: "Back Yard", sections: [{ id: "A" }] });
  });
  it("ignores areas without a service and location, and services counted rather than measured", () => {
    expect(withPlanAreas([], [plan("A", { service: "" }), plan("B", { location: "" }), plan("C", { service: "Low Voltage Lighting" })])).toEqual([]);
  });
});

describe("planLetters", () => {
  it("letters by location like the worksheet, then the untagged ones", () => {
    const got = planLetters([plan("a"), plan("b", { location: "" }), plan("c", { location: "Back Yard" }), plan("d")]);
    expect(got).toEqual({ a: "A", d: "B", c: "A", b: "A" });
  });
});

describe("worksheetLetters", () => {
  it("gives a plan area the letter it has on the worksheet, after the areas already there", () => {
    const own = { id: "s1", name: "", length: 10, width: 10, size: 100, photoIds: [] };
    expect(worksheetLetters(withPlanAreas([loc({ sections: [own, { ...own, id: "s2" }] })], [plan("x")]))).toEqual({ x: "C" });
  });
});

describe("areaLabels", () => {
  const a = (id: string, service = "", location = ""): PlanArea => ({ id, name: "", service, location });
  it("calls a location's only area by the location's name, with no letter (user, 2026-12-04)", () => {
    expect(areaLabels([a("h", "Decomposite Granite", "house")])).toEqual({ h: "house" });
  });
  it("letters the areas of a location that has several, and an area joining letters already on the worksheet", () => {
    expect(areaLabels([a("1", "Artificial Grass", "Front Yard"), a("2", "Artificial Grass", "Front Yard")])).toEqual({ 1: "Front Yard A", 2: "Front Yard B" });
    expect(areaLabels([a("1", "Artificial Grass", "Front Yard")], { 1: "D" })).toEqual({ 1: "Front Yard D" });
  });
  it("calls an area with no location Area A, B", () => {
    expect(areaLabels([a("1"), a("2")])).toEqual({ 1: "Area A", 2: "Area B" });
  });
});

describe("onWorksheet", () => {
  const linked = { id: "A", name: "", length: null, width: null, size: null, photoIds: [], planShapeId: "A" };
  it("lists only the plan areas a worksheet holds, at their current service and location", () => {
    const approved = [loc({ sections: [linked] })];
    expect(onWorksheet(approved, [plan("A"), plan("B", { location: "Back Yard" })])).toEqual(["A"]);
  });
  it("leaves out an area moved after the worksheet took it", () => {
    expect(onWorksheet([loc({ sections: [linked] })], [plan("A", { location: "Back Yard" })])).toEqual([]);
  });
  it("counts every area once merged into an open worksheet", () => {
    const all = [plan("A", { location: "front yard" }), plan("B", { service: "Pavers", location: "Patio" })];
    expect(onWorksheet(withPlanAreas([loc({})], all), all).sort()).toEqual(["A", "B"]);
  });
});

describe("planChoices", () => {
  it("offers only the visit's services and their named locations, not blank or plan-made ones", () => {
    const got = planChoices([
      loc({ id: "form-0", label: "Front yard", installType: "Budget Friendly" }),
      loc({ id: "form-1", label: "Back yard", installType: "Budget Friendly" }),
      loc({ id: "form-2", label: "front yard", installType: "Deluxe product" }),
      loc({ id: "form-3", label: "  ", service: "Decomposite Granite" }),
      loc({ id: "plan-x", label: "house", service: "Decomposite Granite" }),
      loc({ id: "form-4", label: "", service: "Pavers" }),
    ]);
    expect([...got.services].sort()).toEqual(["Artificial Grass", "Decomposite Granite", "Pavers"]);
    expect(got.locations).toEqual([{ service: grass, label: "Front yard" }, { service: grass, label: "Back yard" }]);
  });

  it("offers a location whatever it is called, even after its installation type (D-227)", () => {
    const got = planChoices([loc({ id: "site-0", label: "Budget Friendly", installType: "Budget Friendly" })]);
    expect(got.locations).toEqual([{ service: grass, label: "Budget Friendly" }]);
  });
});
