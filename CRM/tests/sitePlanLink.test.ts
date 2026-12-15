import { describe, expect, it } from "vitest";
import { areaLabels, locationRenames, planDefaults, onWorksheet, planChoices, planLetters, renamePlan, withPlanAreas, worksheetLetters, type PlanArea } from "../../convex/crm/lib/sitePlanLink";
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
  it("D-232: an area drawn for a visit's area (Draw this area) becomes that area, not a new one", () => {
    const typed = { id: "s1", name: "", length: 12, width: 10, size: 120, photoIds: [photo] };
    const got = withPlanAreas([loc({ sections: [typed, { ...typed, id: "s2" }] })], [plan("x", { visitPlace: "L1~s2" })]);
    expect(got[0].sections).toEqual([typed, { ...typed, id: "s2", planShapeId: "x" }]);
    expect(worksheetLetters(got)).toEqual({ x: "B" });
    // Kept on the next pass, and not claimed twice.
    expect(withPlanAreas(got, [plan("x", { visitPlace: "L1~s2" })])).toEqual(got);
  });
  it("D-232: a claim only counts in that location, on an area no plan area has, else the area is added as before", () => {
    const linked = { id: "s1", name: "", length: null, width: null, size: 5, photoIds: [], planShapeId: "other" };
    const other = plan("other");
    const got = withPlanAreas([loc({ sections: [linked] })], [other, plan("x", { visitPlace: "L1~s1" })]);
    expect(got[0].sections!.map((s) => [s.id, s.planShapeId])).toEqual([["s1", "other"], ["x", "x"]]);
    const elsewhere = withPlanAreas([loc({ sections: [{ ...linked, planShapeId: undefined }] })], [plan("x", { visitPlace: "L9~s1" })]);
    expect(elsewhere[0].sections!.map((s) => [s.id, s.planShapeId])).toEqual([["s1", undefined], ["x", "x"]]);
  });
  it("D-234: an area moved to another location takes its photos and size with it, leaving nothing behind", () => {
    const shot = { id: "A", name: "", length: null, width: null, size: 120, photoIds: [photo], planShapeId: "A" };
    const other = { id: "s0", name: "", length: null, width: null, size: 500, photoIds: [] };
    const got = withPlanAreas([loc({ label: "Budget Friendly", sections: [other, shot] })], [plan("A", { location: "Front Yard" })]);
    expect(got[0].sections).toEqual([other]);
    expect(got[1]).toMatchObject({ label: "Front Yard", sections: [shot] });
    // Stable on the next pass.
    expect(withPlanAreas(got, [plan("A", { location: "Front Yard" })])).toEqual(got);
  });
  it("D-234: letters stay put as more areas are drawn in a location", () => {
    let areas = [loc({ sections: [] })];
    const drawn: PlanArea[] = [];
    const seen: Record<string, string>[] = [];
    for (const id of ["p1", "p2", "p3"]) {
      drawn.push(plan(id));
      areas = withPlanAreas(areas, drawn);
      seen.push(worksheetLetters(areas));
    }
    expect(seen).toEqual([{ p1: "A" }, { p1: "A", p2: "B" }, { p1: "A", p2: "B", p3: "C" }]);
  });
  it("ignores areas without a service and location, and services counted rather than measured", () => {
    expect(withPlanAreas([], [plan("A", { service: "" }), plan("B", { location: "" }), plan("C", { service: "Low Voltage Lighting" })])).toEqual([]);
  });
});

describe("D-234: a location renamed on the Visit tab", () => {
  it("is a rename by id and service, not to a blank name or away from a name still in use", () => {
    const before = [loc({ id: "L1", label: "Budget Friendly" }), loc({ id: "L2", label: "Side" })];
    expect([...locationRenames(before, [loc({ id: "L1", label: " Front  Yard " }), loc({ id: "L2", label: "Side" })])]).toEqual([[`${grass}|budget friendly`, "Front Yard"]]);
    expect(locationRenames(before, [loc({ id: "L1", label: "" })]).size).toBe(0);
    expect(locationRenames(before, [loc({ id: "L1", label: "Side" }), loc({ id: "L2", label: "Budget Friendly" })]).size).toBe(0);
    expect(locationRenames(before, [loc({ id: "L1", label: "Budget Friendly", service: "Pavers" })]).size).toBe(0);
  });
  it("keeps its plan areas, which move with the name", () => {
    const before = [loc({ id: "L1", label: "Budget Friendly", sections: [{ id: "A", name: "", length: null, width: null, size: null, photoIds: [photo], planShapeId: "A" }] })];
    const after = [{ ...before[0], label: "Front Yard" }];
    const planned = renamePlan([plan("A", { location: "Budget Friendly" }), plan("B", { location: "Back" })], locationRenames(before, after));
    expect(planned.map((p) => p.location)).toEqual(["Front Yard", "Back"]);
    const got = withPlanAreas(after, planned);
    expect(got[0].sections!.map((s) => s.planShapeId)).toEqual(["A"]);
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

describe("D-234: a location the plan made, with the name of one of the visit's own", () => {
  it("folds into the visit's own one, so the worksheet never shows it twice", () => {
    const own = loc({ id: "L1", label: "Front Yard", sections: [{ id: "s0", name: "", length: null, width: null, size: 500, photoIds: [] }] });
    const made = loc({ id: "plan-p1", label: "Front Yard", sections: [{ id: "p1", name: "", length: null, width: null, size: null, photoIds: [photo], planShapeId: "p1" }] });
    const got = withPlanAreas([made, own], [plan("p1"), plan("p2")]);
    expect(got.map((a) => a.id)).toEqual(["L1"]);
    expect(got[0].sections!.map((s) => s.id)).toEqual(["s0", "p1", "p2"]);
    expect(worksheetLetters(got)).toEqual({ p1: "B", p2: "C" });
  });
});

describe("D-234: what a new area starts with", () => {
  it("takes the only service, and its only place name", () => {
    expect(planDefaults({ services: null, locations: [] })).toEqual({});
    expect(planDefaults({ services: [grass, "Pavers"], locations: [] })).toEqual({});
    expect(planDefaults({ services: [grass], locations: [] })).toEqual({ service: grass });
    expect(planDefaults({ services: [grass], locations: [{ service: grass, label: "Front Yard" }, { service: "Pavers", label: "Patio" }] })).toEqual({ service: grass, location: "Front Yard" });
    expect(planDefaults({ services: [grass], locations: [{ service: grass, label: "Front Yard" }, { service: grass, label: "Back Yard" }] })).toEqual({ service: grass });
  });
});

describe("D-234: an empty area of the location", () => {
  it("is taken by a plan area drawn or moved there, instead of staying behind as missing", () => {
    const blank = { id: "s1", name: "", length: null, width: null, size: null, photoIds: [] };
    const got = withPlanAreas([loc({ sections: [blank] })], [plan("p1")]);
    expect(got[0].sections).toEqual([{ ...blank, planShapeId: "p1" }]);
    expect(worksheetLetters(got)).toEqual({ p1: "A" });
    const moved = { id: "p2", name: "", length: null, width: null, size: 90, photoIds: [photo], planShapeId: "p2" };
    const two = withPlanAreas([loc({ id: "L0", label: "Front Yard", sections: [moved] }), loc({ id: "L2", label: "Back Yard", sections: [blank] })], [plan("p2", { location: "Back Yard" })]);
    expect(two[1].sections).toEqual([moved]);
    expect(two[0].sections).toEqual([]);
  });
  it("is left alone when something was typed in it", () => {
    const measured = { id: "s1", name: "", length: null, width: null, size: 40, photoIds: [] };
    const got = withPlanAreas([loc({ sections: [measured] })], [plan("p1")]);
    expect(got[0].sections!.map((s) => s.id)).toEqual(["s1", "p1"]);
  });
});
