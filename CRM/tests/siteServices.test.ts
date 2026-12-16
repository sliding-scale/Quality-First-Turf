/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { answerService, checkSiteAnswers, fromForm, siteAnswersFor, withSiteAnswers, type SiteAnswer } from "../../convex/crm/lib/siteServices";
import type { VisitAreaInput } from "../../convex/crm/lib/visitData";
import { buildDiscovery, emptyDiscovery, selectionKey, type DiscoveryState } from "../../convex/shared/discovery";
import { seeded } from "./pipelineSeed";

/* Add a service on the Visit tab goes through the customer form's Services and Questions pages (D-181): what the answers become on the
   worksheet, how they stand in for the form's when the quote is worked out, and how the visit keeps them. */

const contact = { firstName: "Site", lastName: "Visit", phone: "2135550100", email: "v@example.com", street1: "Main St", city: "Los Angeles", state: "California", zip: "90001" };
const built = (over: Partial<DiscoveryState>) => {
  const b = buildDiscovery({ ...emptyDiscovery(), ...contact, ...over });
  if (b.payload === null) throw new Error(b.error ?? "no payload");
  return b.payload;
};

describe("what the form's answers become on the worksheet", () => {
  it("makes one location per place in the yard for a service with no installation types", () => {
    const out = fromForm(built({ services: ["Pavers"], where: { Pavers: ["Front yard", "Back yard"] } }), ["Pavers"], "p");
    expect(out.areas.map((a) => [a.service, a.label, a.sections?.length])).toEqual([["Pavers", "Front yard", 1], ["Pavers", "Back yard", 1]]);
    expect(out.answers).toEqual([{ service: "Pavers", question: "Pavers location", value: "Front yard" }, { service: "Pavers", question: "Pavers location", value: "Back yard" }]);
    expect(new Set(out.areas.map((a) => a.id)).size).toBe(2);
  });

  it("carries the grass yards with their sizes, the product and the add-ons", () => {
    const key = selectionKey("Artificial Grass", "Deluxe");
    const payload = built({
      services: ["Artificial Grass"], grassWork: "Installation", installTypes: { "Artificial Grass": ["Deluxe"] }, product: { [key]: "Pasadena" },
      areas: { [key]: [{ id: "a1", place: "Back yard", other: "", sections: [{ length: "20", width: "10", size: "200" }] }] },
      addOns: { "Artificial Grass": ["Additional Pet Deodorizer"] }, addOnQuantity: { "Artificial Grass::Additional Pet Deodorizer": "2" },
    });
    const out = fromForm(payload, ["Artificial Grass"], "g");
    expect(out.areas).toHaveLength(1);
    expect(out.areas[0]).toMatchObject({ service: "Artificial Grass", installType: "Deluxe", product: "Pasadena", label: "Back yard" });
    expect(out.areas[0].sections![0]).toMatchObject({ length: 20, width: 10, size: null });
    expect(out.addOns).toEqual([{ question: "Artificial Grass add-on", name: "Additional Pet Deodorizer", quantity: 2 }]);
    // Add-ons live in the worksheet's own list, not in the answers.
    expect(out.answers.some((a) => a.question.includes("add-on"))).toBe(false);
    expect(out.answers).toContainEqual({ service: "Artificial Grass", question: "Deluxe product", value: "Pasadena" });
  });

  it("gives each Underground type the length and the soil, and lighting its quantity", () => {
    const payload = built({
      services: ["Underground", "Low Voltage Lighting"], installTypes: { Underground: ['3" Drains', '1" Mainline'], "Low Voltage Lighting": ["Corona Path Lights"] },
      soil: "Rocky or clay soil", linearFeet: "40", lightingQuantity: { [selectionKey("Low Voltage Lighting", "Corona Path Lights")]: "6" },
      where: { Underground: ["Back yard"], "Low Voltage Lighting": ["Front yard"] },
    });
    const out = fromForm(payload, ["Underground", "Low Voltage Lighting"], "u");
    const under = out.areas.filter((a) => a.service === "Underground");
    expect(under.map((a) => [a.installType, a.product, a.sections![0].size, a.label])).toEqual([['3" Drains', "Rocky or clay soil", 40, "Back yard"], ['1" Mainline', "Rocky or clay soil", 40, "Back yard"]]);
    expect(out.areas.find((a) => a.service === "Low Voltage Lighting")).toMatchObject({ installType: "Corona Path Lights", quantity: 6, label: "Front yard" });
    expect(out.answers).toContainEqual({ service: "Underground", question: "Underground soil", value: "Rocky or clay soil" });
  });

  it("leaves a location with no place name blank instead of naming it after the type or service (D-227)", () => {
    const key = selectionKey("Artificial Grass", "Budget Friendly");
    const payload = built({
      services: ["Artificial Grass"], grassWork: "Installation", installTypes: { "Artificial Grass": ["Budget Friendly"] }, product: { [key]: "Players Choice" },
      areas: { [key]: [{ id: "a1", place: "", other: "", sections: [{ length: "", width: "", size: "300" }] }] },
    });
    const out = fromForm(payload, ["Artificial Grass"], "b");
    expect(out.areas.map((a) => [a.installType, a.label])).toEqual([["Budget Friendly", ""]]);
  });

  it("keeps a real place name and blanks a type or service used as one (D-227)", async () => {
    const { placeName } = await import("../../convex/crm/lib/siteServices");
    expect(placeName("Budget Friendly", "Artificial Grass", "Budget Friendly")).toBe("");
    expect(placeName("Budget Friendly job", "Artificial Grass", "Budget Friendly")).toBe("");
    expect(placeName("pavers", "Pavers", "")).toBe("");
    expect(placeName("Front yard", "Artificial Grass", "Budget Friendly")).toBe("Front yard");
  });

  it("leaves the contact and project answers out", () => {
    const out = fromForm(built({ services: ["SOD"], where: { SOD: ["Side yard"] } }), ["SOD"], "s");
    expect(out.answers.map((a) => a.question)).toEqual(["SOD location"]);
  });
});

describe("the answers beside the customer form's", () => {
  const form = [
    { question: "Customer type", value: "Homeowner" },
    { question: "Artificial Grass install type", value: "Standard" },
    { question: "Standard product", value: "La Jolla Lush" },
    { question: "SOD location", value: "Front yard" },
  ];
  const site: SiteAnswer[] = [{ service: "Artificial Grass", question: "Artificial Grass install type", value: "Deluxe" }, { service: "Artificial Grass", question: "Deluxe product", value: "Pasadena" }];

  it("finds each answer's service, grass ones by their type", () => {
    expect(answerService("Deluxe product", ["Artificial Grass"])).toBe("Artificial Grass");
    expect(answerService("Underground soil", ["Underground", "SOD"])).toBe("Underground");
    expect(answerService("Customer type", ["Underground"])).toBe("");
  });

  it("replaces only the services answered on site", () => {
    expect(withSiteAnswers(form, site)).toEqual([form[0], form[3], ...site.map(({ question, value }) => ({ question, value }))]);
    expect(withSiteAnswers(form, [])).toBe(form);
  });

  it("drops the answers of a service taken off the visit, and refuses what cannot be an answer", () => {
    expect(siteAnswersFor(site, [{ service: "SOD" }])).toEqual([]);
    expect(siteAnswersFor(site, [{ service: "Artificial Grass" }])).toEqual(site);
    expect(checkSiteAnswers(site)).toBeNull();
    expect(checkSiteAnswers([{ service: "Nope", question: "Nope x", value: "y" }])).toMatch(/does not exist/);
    expect(checkSiteAnswers([{ service: "SOD", question: "Customer type", value: "y" }])).toMatch(/could not be read/);
  });
});

describe("the visit keeps them", () => {
  const NOW = 1_900_000_000_000;
  const pavers = (id: string): VisitAreaInput => ({ id, label: "Front yard", service: "Pavers", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [] });
  const answer: SiteAnswer = { service: "Pavers", question: "Pavers location", value: "Front yard" };

  async function world() {
    const w = await seeded();
    const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
    const event = await w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "consultation", title: "consultation", start: NOW, end: NOW + 3_600_000, assigneeIds: [sam], opportunityId: w.project, now: 1 });
    return { ...w, event: event as Id<"calendarEvents"> };
  }

  it("saves them with the visit, shows them on the tab and in its save, and drops them with their service", async () => {
    const w = await world();
    const before = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!;
    const areas: VisitAreaInput[] = [
      ...before.visits[0].areas.map((a) => ({ id: a.id, label: a.label || "Yard", service: a.service, installType: a.installType, product: a.product, length: a.length, width: a.width, quantity: a.quantity, notes: a.notes, photoIds: [] })),
      pavers("p1"),
    ];
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas, siteAnswers: [answer], now: NOW });
    const tab = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!;
    expect(tab.visits[0].siteAnswers).toEqual([answer]);
    const row = await w.base.run((ctx) => ctx.db.query("opportunityVisits").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).first());
    expect(row?.siteAnswers).toEqual([answer]);
    const saves = await w.base.run((ctx) => ctx.db.query("visitSheetSaves").collect());
    expect(saves.at(-1)?.siteAnswers).toEqual([answer]);

    // Left out, the visit keeps them; with Pavers taken off, they go.
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas, now: NOW + 1 });
    expect((await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0].siteAnswers).toEqual([answer]);
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas: areas.filter((a) => a.service !== "Pavers"), now: NOW + 2 });
    expect((await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0].siteAnswers).toEqual([]);
  });

  it("refuses an answer that is not a form answer for its service", async () => {
    const w = await world();
    await expect(w.sales.mutation(api.crm.opportunityVisit.saveSheet, {
      id: w.project, eventId: w.event, areas: [pavers("p1")], siteAnswers: [{ service: "Pavers", question: "Customer type", value: "x" }], now: NOW,
    })).rejects.toThrow(/could not be read/);
  });
});

describe("the overview's Added on site rows", () => {
  it("lists the services, then each question once with its answers", async () => {
    const { siteFields } = await import("../../convex/crm/lib/siteServices");
    expect(siteFields([])).toEqual([]);
    expect(siteFields([
      { service: "Pavers", question: "Pavers location", value: "Front yard" },
      { service: "Pavers", question: "Pavers location", value: "Back yard" },
      { service: "Demo", question: "Demo install type", value: "Demolition" },
    ])).toEqual([
      { label: "Services", value: "Demolition, Pavers" },
      { label: "Pavers location", value: "Front yard, Back yard" },
      { label: "Demolition install type", value: "Demolition" },
    ]);
  });

  it("shows them on the request beside the customer's answers", async () => {
    const w = await seeded();
    expect((await w.sales.query(api.crm.requests.get, { id: w.project, today: 1 }))?.overview.site ?? null).toBeNull();
    await w.base.run(async (ctx) => {
      const o = (await ctx.db.get(w.project))!;
      await ctx.db.insert("opportunityVisits", { businessId: o.businessId, opportunityId: o._id, notes: "", areas: [], siteAnswers: [{ service: "SOD", question: "SOD location", value: "Side yard" }], updatedAt: 5, updatedByName: "Sam Sales" });
    });
    const r = await w.sales.query(api.crm.requests.get, { id: w.project, today: 1 });
    expect(r?.overview.site).toEqual({ fields: [{ label: "Services", value: "Natural Grass" }, { label: "SOD location", value: "Side yard" }], savedAt: 5, savedByName: "Sam Sales" });
  });
});

describe("sizes asked on the Add a service pages (D-183)", () => {
  const yard = (id: string, place: "" | "Front yard" | "Back yard", sections: { length: string; width: string; size: string }[]) => ({ id, place, other: "", sections });

  it("turns each placed or sized location into a worksheet location with its areas", async () => {
    const { measuredOf } = await import("../../convex/crm/lib/siteServices");
    const out = measuredOf({ Pavers: [
      yard("a1", "Front yard", [{ length: "20", width: "10", size: "200" }, { length: "", width: "", size: "35" }]),
      yard("a2", "", [{ length: "", width: "", size: "" }]),
      yard("a3", "Back yard", [{ length: "", width: "", size: "" }]),
    ] }, ["Pavers"]);
    expect(out.Pavers).toEqual([
      { label: "Front yard", sections: [{ length: 20, width: 10, size: null }, { length: null, width: null, size: 35 }] },
      { label: "Back yard", sections: [{ length: null, width: null, size: null }] },
    ]);
  });

  it("flags half an L x W and a 0, by the planner's field", async () => {
    const { sizeProblems, sizesKey } = await import("../../convex/crm/lib/siteServices");
    const { areaSizeId } = await import("../../convex/shared/discovery");
    const bad = sizeProblems({ Pavers: [yard("a1", "Front yard", [{ length: "20", width: "", size: "" }, { length: "", width: "", size: "0" }])] }, ["Pavers"]);
    expect(bad).toEqual({
      [areaSizeId(sizesKey("Pavers"), "a1", 0)]: "Enter both length and width for Pavers, or neither.",
      [areaSizeId(sizesKey("Pavers"), "a1", 1)]: "Sizes for Pavers must be more than 0.",
    });
    expect(sizeProblems({ Pavers: [yard("a1", "Front yard", [{ length: "", width: "", size: "" }])] }, ["Pavers"])).toEqual({});
  });

  it("puts the measured locations on the worksheet with their areas A, B", () => {
    const out = fromForm(built({ services: ["Pavers"], where: { Pavers: ["Front yard"] } }), ["Pavers"], "m", {
      Pavers: [{ label: "Front yard", sections: [{ length: 20, width: 10, size: null }, { length: null, width: null, size: 35 }] }],
    });
    expect(out.areas).toHaveLength(1);
    expect(out.areas[0]).toMatchObject({ service: "Pavers", label: "Front yard" });
    expect(out.areas[0].sections!.map((s) => [s.length, s.width, s.size])).toEqual([[20, 10, null], [null, null, 35]]);
  });
});
