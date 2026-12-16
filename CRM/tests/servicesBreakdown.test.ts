import { describe, expect, it } from "vitest";
import { buildDiscovery, emptyDiscovery, installTypes, projectToForm, serviceLabel, type DiscoveryState } from "../../convex/shared/discovery";
import {
  emptyFixture,
  emptyLighting,
  emptyNaturalGrass,
  emptyUnderground,
  naturalGrassSizeFor,
  serviceAnswersFromDraft,
  transformerFor,
} from "../../convex/shared/serviceQuestions";
import { fromForm } from "../../convex/crm/lib/siteServices";
import { planVisitQuote } from "../../convex/crm/lib/visitPlan";

/* The services breakdown, part 2 (D-240): Natural Grass, Underground and Low Voltage Lighting as the customer answers them, and the
   priced items the visit gets from those answers. */

function base(services: string[], patch: Partial<DiscoveryState> = {}): DiscoveryState {
  return {
    ...emptyDiscovery(),
    firstName: "Test", lastName: "Breakdown", phone: "(555) 123-4567", email: "t@example.com",
    street1: "12 Main St", city: "Portland", state: "Oregon", zip: "97201",
    services,
    ...patch,
  };
}

const value = (answers: { question: string; value: string }[], question: string) => answers.filter((a) => a.question === question).map((a) => a.value);

const underground = {
  ...emptyUnderground(),
  works: ["Drainage System", '1" Mainline'],
  drainWork: "Installing New Drains",
  hardware: ["Catch basin"],
  drainSize: '4" Drains',
  runs: {
    "Drainage System": { soil: "Clay Soil", surfaces: ["Gravel", "Concrete"], length: "I have an estimate", estimate: "40" },
    '1" Mainline': { soil: "Standard Soil", surfaces: [], length: "25–50 LF", estimate: "" },
  },
};

const lighting = {
  ...emptyLighting(),
  picks: ["Low Voltage Lighting"],
  fixtures: ["Path Lights", "Step & Brick Lights"],
  fixture: {
    "Path Lights": { ...emptyFixture(), count: "10", placement: "Front walk", finish: "Black", light: "Soft white" },
    "Step & Brick Lights": { ...emptyFixture(), options: ["Surface Mount Walls & Steps"], count: "5", finish: "Bronze", light: "Colored", color: "Blue", brand: "Other brand", brandName: "Kichler" },
  },
  transformerPlace: "By the pool pump",
  power: "New outlet needed",
  channels: "More than 1 channel",
  channelCount: "3",
  distance: "I have an estimate",
  distanceEstimate: "30",
  concrete: "Yes",
};

describe("services breakdown", () => {
  it("sizes the transformer at 8 W a light with 40% free capacity, on the sizes the price list has", () => {
    expect(transformerFor(15)).toMatchObject({ load: 120, needed: 200, watts: 300, count: 1, priced: "300 Watt Transformer" });
    expect(transformerFor(10)).toMatchObject({ needed: 134, watts: 150 });
    expect(transformerFor(60)).toMatchObject({ load: 480, needed: 800, watts: 600, count: 2 });
    expect(transformerFor(0)).toBeNull();
  });

  it("shows SOD as Natural Grass and works out its area bracket", () => {
    expect(serviceLabel("SOD")).toBe("Natural Grass");
    expect([200, 300, 699, 700, 1500, 2400].map(naturalGrassSizeFor)).toEqual(["299 SF & under", "300 - 699 SF", "300 - 699 SF", "700 - 999 SF", "1500 - 1999 SF", "2000+ SF"]);
  });

  it("checks Natural Grass for the customer and keeps its size as a measurement", () => {
    const grass = (patch: object) => base(["SOD"], { naturalGrass: { ...emptyNaturalGrass(), ...patch } });
    expect(buildDiscovery(grass({}), { customer: true })).toMatchObject({ fieldId: "natural-grass-kind" });
    expect(buildDiscovery(grass({ kind: "SOD" }), { customer: true })).toMatchObject({ fieldId: "natural-grass-variety" });
    expect(buildDiscovery(grass({ kind: "Reseeding" }), { customer: true })).toMatchObject({ fieldId: "natural-grass-known" });
    expect(buildDiscovery(grass({ kind: "Reseeding", known: "yes" }), { customer: true })).toMatchObject({ fieldId: "natural-grass-size" });
    expect(buildDiscovery(grass({ kind: "Reseeding", known: "yes", length: "20" }), { customer: true })).toMatchObject({ fieldId: "natural-grass-length" });
    // "No" may leave the size for the site visit; on the Visit tab the size is not asked at all.
    expect(buildDiscovery(grass({ kind: "Reseeding", known: "no" }), { customer: true }).error).toBeNull();
    expect(buildDiscovery(grass({ kind: "Reseeding" }), { customer: true, onSite: true }).error).toBeNull();

    const built = buildDiscovery(grass({ kind: "SOD", variety: "Bermuda", known: "yes", length: "20", width: "24", size: "2000+ SF" }), { customer: true });
    expect(built.error).toBeNull();
    const answers = built.payload!.answers;
    expect(value(answers, "SOD type")).toEqual(["SOD"]);
    expect(value(answers, "SOD grass variety")).toEqual(["Bermuda"]);
    expect(value(answers, "SOD area size")).toEqual(["300 - 699 SF"]);
    expect(built.payload!.measurements).toContainEqual(expect.objectContaining({ label: "SOD", length: 20, width: 24, squareFeet: 480, service: "SOD" }));
    // The service keeps its stored name and gets no installation type, so its pricing is as before.
    expect(built.payload!.services).toEqual(["SOD"]);
    expect(value(answers, "SOD install type")).toEqual([]);
  });

  it("checks each underground run and gives the visit its priced items and soil", () => {
    const missing = (patch: object) => buildDiscovery(base(["Underground"], { underground: { ...underground, ...patch } }), { customer: true });
    expect(missing({ works: [] })).toMatchObject({ fieldId: "underground-work" });
    expect(missing({ drainWork: "" })).toMatchObject({ fieldId: "ug-drainage-system-work" });
    expect(missing({ drainSize: "" })).toMatchObject({ fieldId: "ug-drainage-system-size" });
    expect(missing({ runs: { ...underground.runs, '1" Mainline': { soil: "", surfaces: [], length: "", estimate: "" } } })).toMatchObject({ fieldId: "ug-1-mainline-soil" });
    expect(missing({ runs: { ...underground.runs, "Drainage System": { ...underground.runs["Drainage System"], estimate: "" } } })).toMatchObject({ fieldId: "ug-drainage-system-estimate" });

    const built = buildDiscovery(base(["Underground"], { underground }), { customer: true });
    expect(built.error).toBeNull();
    const answers = built.payload!.answers;
    expect(value(answers, "Underground service")).toEqual(["Drainage System", '1" Mainline']);
    expect(value(answers, "Underground install type")).toEqual(['4" Drains', '1" Mainline']);
    // Clay is priced as rocky or clay; the harder soil is the service's one soil for the older readers.
    expect(value(answers, "Underground soil")).toEqual(["Rocky or clay soil"]);
    expect(value(answers, "Underground Drainage System soil")).toEqual(["Clay Soil"]);
    expect(value(answers, "Underground Drainage System trench surfaces")).toEqual(["Gravel", "Concrete"]);
    expect(value(answers, "Underground Drainage System length")).toEqual(["Estimate: 40 LF"]);
    expect(value(answers, '1" Mainline length'.replace(/^/, "Underground "))).toEqual(["25–50 LF"]);
    expect(built.payload!.measurements).toContainEqual(expect.objectContaining({ label: '4" Drains', linearFeet: 40, service: "Underground", installType: '4" Drains' }));

    // A drain repair is not asked the trench surfaces; a drain size not known is quoted as the standard 3".
    const repair = buildDiscovery(base(["Underground"], { underground: { ...underground, drainWork: "Repairing Existing Drains", drainSize: "Not sure" } }), { customer: true });
    expect(value(repair.payload!.answers, "Underground Drainage System trench surfaces")).toEqual([]);
    expect(value(repair.payload!.answers, "Underground install type")).toContain('3" Drains');
  });

  it("gives each new location of the visit its own run's soil", () => {
    const built = buildDiscovery(base(["Underground"], { underground }), { customer: true, onSite: true });
    const added = fromForm(built.payload!, ["Underground"], "x");
    expect(added.areas.map((a) => [a.installType, a.product])).toEqual([['4" Drains', "Rocky or clay soil"], ['1" Mainline', "Standard soil"]]);
    expect(added.areas.find((a) => a.installType === '4" Drains')?.sections?.[0].size).toBe(40);
  });

  it("checks the lighting answers and adds the transformer, outlet, wire and conduit", () => {
    const missing = (patch: object) => buildDiscovery(base(["Low Voltage Lighting"], { lighting: { ...lighting, ...patch } }), { customer: true });
    expect(missing({ picks: [] })).toMatchObject({ fieldId: "lighting-picks" });
    expect(missing({ fixtures: [] })).toMatchObject({ fieldId: "lighting-fixtures" });
    expect(missing({ fixture: { ...lighting.fixture, "Path Lights": { ...lighting.fixture["Path Lights"], finish: "" } } })).toMatchObject({ fieldId: "light-path-lights-finish" });
    expect(missing({ fixture: { ...lighting.fixture, "Step & Brick Lights": { ...lighting.fixture["Step & Brick Lights"], options: [] } } })).toMatchObject({ fieldId: "light-step-brick-lights-options" });
    expect(missing({ fixture: { ...lighting.fixture, "Step & Brick Lights": { ...lighting.fixture["Step & Brick Lights"], color: "" } } })).toMatchObject({ fieldId: "light-step-brick-lights-color" });
    expect(missing({ power: "" })).toMatchObject({ fieldId: "lighting-power" });
    expect(missing({ concrete: "" })).toMatchObject({ fieldId: "lighting-concrete" });
    // Only a power outlet: nothing about lights is asked.
    expect(missing({ picks: ["Power Outlet"], fixtures: [], power: "", channels: "", distance: "", concrete: "" }).error).toBeNull();

    const built = buildDiscovery(base(["Low Voltage Lighting"], { lighting }), { customer: true });
    expect(built.error).toBeNull();
    const { answers, services } = built.payload!;
    expect(value(answers, "Low Voltage Lighting install type")).toEqual([
      "Corona Path Lights", "Corona Step & Brick Lights", "300 Watt Transformer", "Run Loose Lay Wire", "Install Outlet",
    ]);
    expect(value(answers, "Low Voltage Lighting quantity")).toEqual([
      "Corona Path Lights: 10", "Corona Step & Brick Lights: 5", "300 Watt Transformer: 1", "Run Loose Lay Wire: 90", "Install Outlet: 1",
    ]);
    expect(value(answers, "Low Voltage Lighting Step & Brick Lights light color")).toEqual(["Colored: Blue"]);
    expect(value(answers, "Low Voltage Lighting Step & Brick Lights brand")).toEqual(["Other: Kichler"]);
    expect(value(answers, "Low Voltage Lighting transformer")[0]).toMatch(/^300 W \(15 lights/);
    expect(value(answers, "Low Voltage Lighting power outlet")).toHaveLength(1);
    // Wire through concrete brings 2" conduit from Underground.
    expect(services).toEqual(["Underground", "Low Voltage Lighting"]);
    expect(value(answers, "Underground install type")).toEqual(['2" Conduit']);
    // Every priced item the answers give is one the visit can price.
    for (const type of value(answers, "Low Voltage Lighting install type")) expect(installTypes["Low Voltage Lighting"]).toContain(type);
  });

  it("puts the conduit added for lighting where the lights go, on the visit", () => {
    const built = buildDiscovery(base(["Low Voltage Lighting"], { lighting, where: { "Low Voltage Lighting": ["Front yard"] } }), { customer: true, onSite: true });
    const added = fromForm(built.payload!, built.payload!.services, "x");
    expect(added.areas.filter((a) => a.service === "Underground").map((a) => [a.installType, a.label])).toEqual([['2" Conduit', "Front yard"]]);
    expect(added.areas.filter((a) => a.service === "Low Voltage Lighting").map((a) => [a.installType, a.quantity])).toEqual([
      ["Corona Path Lights", 10], ["Corona Step & Brick Lights", 5], ["300 Watt Transformer", 1], ["Run Loose Lay Wire", 90], ["Install Outlet", 1],
    ]);
  });

  it("leaves the transformer to the visit while a light count is missing", () => {
    const built = buildDiscovery(base(["Low Voltage Lighting"], {
      lighting: { ...lighting, concrete: "No", power: "Existing outlet", fixture: { ...lighting.fixture, "Path Lights": { ...lighting.fixture["Path Lights"], count: "" } } },
    }), { customer: true });
    const answers = built.payload!.answers;
    expect(value(answers, "Low Voltage Lighting install type").some((t) => t.endsWith("Transformer"))).toBe(false);
    expect(value(answers, "Low Voltage Lighting transformer")).toEqual(["Sized at the site visit from the number of lights"]);
    expect(value(answers, "Low Voltage Lighting install type")).not.toContain("Install Outlet");
    expect(built.payload!.services).toEqual(["Low Voltage Lighting"]);
  });

  it("reads the answers back, so a visit and the sales form open with them", () => {
    const form = base(["SOD", "Underground", "Low Voltage Lighting"], {
      naturalGrass: { ...emptyNaturalGrass(), kind: "SOD", variety: "Tall Fescue", known: "yes", length: "20", width: "24" },
      underground,
      lighting,
    });
    const built = buildDiscovery(form, { customer: true });
    expect(built.error).toBeNull();
    const back = projectToForm({ ...built.payload!, notes: "" }).form;
    expect(back.naturalGrass).toMatchObject({ kind: "SOD", variety: "Tall Fescue", known: "yes", length: "20", width: "24", size: "300 - 699 SF" });
    expect(back.underground).toEqual(underground);
    expect(back.lighting).toMatchObject({ ...lighting, fixture: expect.any(Object) });
    expect(back.lighting.fixture["Step & Brick Lights"]).toMatchObject({ options: ["Surface Mount Walls & Steps"], color: "Blue", brand: "Other brand", brandName: "Kichler" });

    // The sales form keeps them when it saves, without asking them again.
    const sales = buildDiscovery({ ...back, soil: "Standard soil" });
    expect(sales.error).toBeNull();
    expect(value(sales.payload!.answers, "Low Voltage Lighting Path Lights placement")).toEqual(["Front walk"]);
    expect(value(sales.payload!.answers, "Underground Drainage System soil")).toEqual(["Clay Soil"]);
  });

  it("keeps a draft's answers and drops what it cannot read", () => {
    const read = serviceAnswersFromDraft({ underground: { works: ["Drainage System", "Moat"], runs: { "Drainage System": { soil: "Clay Soil", surfaces: ["Lava"] } } }, lighting: 5 });
    expect(read.underground.works).toEqual(["Drainage System"]);
    expect(read.underground.runs["Drainage System"]).toMatchObject({ soil: "Clay Soil", surfaces: [] });
    expect(read.lighting).toEqual(emptyLighting());
  });

  it("prices each run of the visit on its own soil", () => {
    const area = (installType: string, product: string, quantity: number) => ({ label: "", service: "Underground", installType, product, length: null, width: null, quantity, photoIds: [] });
    const planned = planVisitQuote(
      { services: ["Underground"], products: [], answers: [{ question: "Customer type", value: "Homeowner" }], measurements: [] },
      [area('4" Drains', "Rocky or clay soil", 40), area('1" Mainline', "Standard soil", 30)],
    );
    expect(planned.missing).toBeNull();
    expect(planned.lines.map((l) => l.name).join(" | ")).toMatch(/4" Drain.*Rocky.*\|.*Mainline.*Standard/i);
  });
});
