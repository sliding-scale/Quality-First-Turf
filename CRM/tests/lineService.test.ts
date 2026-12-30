/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { presetForLine, serviceForLine } from "../../convex/crm/lib/lineService";
import { moveActive, rankSuggestions } from "../lib/line-suggest";
import { approveAVisit, seeded } from "./pipelineSeed";

/* Sal's feedback of 2026-12-29 (D-259, item 1): a line's Name box suggests the price list as you type, and a picked product or service asks
   that service's questions. */

describe("which service a price-list item is", () => {
  it.each([
    ["10.01 RP - AG Standard Install - Cali's Finest", "Artificial Grass"],
    ["RP- AG Glue Down Over Concrete Install - Malibu [700 - 999 SF]", "Artificial Grass"],
    ["86.05 RP - AG Turf Strip Install - Olive", "Artificial Grass"],
    ["RP - AG Turf Repair [299 SF & UNDER]", "Artificial Grass"],
    ["Artificial Grass Installation", "Artificial Grass"],
    ["93.01 RP - PGA Putting Green Installation - Pro", "Putting Green"],
    ["90.01 RP - Entertaintment Putting Green Installation", "Putting Green"],
    ["98.01 RP - Underground - 3\" Drain Installed In Standard Soil", "Underground"],
    ["99.03 Low Voltage Lighting - Run Line Under Concrete", "Low Voltage Lighting"],
    ["RP - Concrete / Rock Demo & Regrade [1000 - 1499 SF]", "Demo"],
    ["RP - Additional 2\" of Concrete Demo [300 - 699 SF]", "Demo"],
    ["RP - DEMO AND REGRADE [2000 + SF]", "Demo"],
    ["Paver patio", "Pavers"],
    ["Retaining wall, block", "Retaining Walls"],
    ["Planter Wall", "Planter Walls"],
    ["Fire pit kit", "Fire Pits"],
    ["Outdoor BBQ island", "Bar & Bbq"],
    ["Decomposed granite path", "Decomposite Granite"],
    ["Decorative rock", "Decorative Rock"],
    ["Sprinkler repair", "Irrigation"],
    ["Natural grass sod install", "SOD"],
    ["Patio cover, alumawood", "Patio Covers"],
    ["Concrete slab", "Concrete"],
    ["Planting: shrubs", "Planting"],
  ])("%s is %s", (name, service) => {
    expect(serviceForLine(name)).toBe(service);
  });

  it("gives no service for add-ons and for names that name none", () => {
    expect(serviceForLine("97.06 RP - Add Ons - 3 Oz. Weed Cloth Installed")).toBeNull();
    expect(serviceForLine("97.11 RP - Add Ons - Aluminium Golf Cup / Flag Set Installed")).toBeNull();
    expect(serviceForLine("Travel fee")).toBeNull();
    expect(serviceForLine("")).toBeNull();
    // "bag" holds "ag", "Dragon" holds "DG": only whole capital abbreviations count.
    expect(serviceForLine("Sand bag")).toBeNull();
    expect(serviceForLine("Dragon statue")).toBeNull();
  });
});

describe("what the questions start with", () => {
  it("picks the turf work and installation type the name gives", () => {
    expect(presetForLine("10.01 RP - AG Standard Install - Cali's Finest", "Artificial Grass")).toEqual({ grassWork: "Installation", installTypes: ["Standard"], product: "Cali's Finest" });
    // The turf in the name is picked too, the longest name first (D-259).
    expect(presetForLine("16.02 RP - AG Standard Install - Pasadena [300 - 699 SF]", "Artificial Grass").product).toBe("Pasadena");
    expect(presetForLine("RP- AG Glue Down Over Concrete Install - Malibu", "Artificial Grass")).toEqual({ grassWork: "Installation", installTypes: ["Glue Down Over Concrete"], product: "Malibu" });
    expect(presetForLine("RP - AG Turf Replacement [1000 - 1499 SF]", "Artificial Grass")).toEqual({ grassWork: "Replacement", installTypes: ["Artificial Grass Replacement"] });
    expect(presetForLine("RP - AG Turf Repair [299 SF & UNDER]", "Artificial Grass")).toEqual({ grassWork: "Repair", installTypes: ["Artificial Grass Repair"] });
    // "Premium" is not one of the form's turf packages, so the person picks it.
    expect(presetForLine("RP - AG Premium Install - Olive", "Artificial Grass")).toEqual({ grassWork: "Installation", installTypes: [] });
  });

  it("picks the type for demolition and putting greens, and nothing for the rest", () => {
    expect(presetForLine("RP - DEMO AND REGRADE [2000 + SF]", "Demo")).toEqual({ installTypes: ["Demolition & Regrade"] });
    expect(presetForLine("RP - Concrete / Rock Demo & Regrade", "Demo")).toEqual({ installTypes: ["Demolition & Regrade"] });
    expect(presetForLine("RP - DEMO [700 - 999 SF]", "Demo")).toEqual({ installTypes: ["Demolition"] });
    expect(presetForLine("93.01 RP - PGA Putting Green Installation", "Putting Green")).toEqual({ installTypes: ["PGA Putting Green"] });
    expect(presetForLine("90.01 RP - Entertaintment Putting Green Installation", "Putting Green")).toEqual({ installTypes: ["Entertainment Putting Green"] });
    expect(presetForLine("Paver patio", "Pavers")).toEqual({});
  });
});

describe("the Name box's suggestions", () => {
  const items = [
    { name: "RP - AG Standard Install - Olive", unit: "each", priceCents: 100, description: "" },
    { name: "Standard sod", unit: "each", priceCents: 100, description: "" },
    { name: "RP - Underground - 3\" Drain", unit: "each", priceCents: 100, description: "Standard soil" },
  ];

  it("puts names that start with the text first, then names with every word, then the rest, keeping the list's order within each", () => {
    expect(rankSuggestions(items, "standard").map((i) => i.name)).toEqual(["Standard sod", "RP - AG Standard Install - Olive", "RP - Underground - 3\" Drain"]);
    expect(rankSuggestions(items, "  ").map((i) => i.name)).toEqual(items.map((i) => i.name));
  });

  it("shows nothing once the box holds exactly the one item", () => {
    expect(rankSuggestions(items, "standard sod")).toEqual([]);
  });

  it("moves the highlighted option with the arrows, wrapping, and starts from none", () => {
    expect(moveActive(-1, 3, "ArrowDown")).toBe(0);
    expect(moveActive(2, 3, "ArrowDown")).toBe(0);
    expect(moveActive(0, 3, "ArrowUp")).toBe(2);
    expect(moveActive(-1, 3, "ArrowUp")).toBe(2);
    expect(moveActive(1, 0, "ArrowDown")).toBe(-1);
    expect(moveActive(1, 3, "Home")).toBe(0);
    expect(moveActive(1, 3, "End")).toBe(2);
  });
});

describe("saving the answers", () => {
  const NOW = 1_900_000_000_000;
  const pavers = {
    services: ["Pavers"],
    areas: [{ id: "line-p0", label: "Front yard", service: "Pavers", installType: "", product: "", length: null, width: null, quantity: null, notes: "", photoIds: [] }],
    addOns: [],
    answers: [{ service: "Pavers", question: "Pavers location", value: "Front yard" }],
  };

  it("puts them on the project's visit copy when no visit is saved, where the request and the Visit tab read them", async () => {
    const w = await seeded();
    const before = await w.sales.query(api.crm.lineService.context, { opportunityId: w.project, from: "requests" });
    expect(before).toMatchObject({ onVisit: [], locked: null });
    await w.sales.mutation(api.crm.lineService.saveAnswers, { opportunityId: w.project, from: "requests", added: pavers, now: NOW });
    const row = await w.base.run((ctx) => ctx.db.query("opportunityVisits").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).first());
    expect(row?.siteAnswers).toEqual(pavers.answers);
    expect(row?.areas.map((a) => a.service)).toEqual(["Pavers"]);
    const after = await w.sales.query(api.crm.lineService.context, { opportunityId: w.project, from: "requests" });
    expect(after?.onVisit).toEqual(["Pavers"]);
    const r = await w.sales.query(api.crm.requests.get, { id: w.project, today: 1 });
    expect(r?.overview.site?.fields[0]).toEqual({ label: "Services", value: "Pavers" });
    // A service already on the visit is not added twice.
    await expect(w.sales.mutation(api.crm.lineService.saveAnswers, { opportunityId: w.project, from: "requests", added: pavers, now: NOW + 1 })).rejects.toThrow(/already on the visit/);
  });

  it("adds them to the latest saved visit, recorded as a save", async () => {
    const w = await seeded();
    const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
    const event = (await w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "consultation", title: "consultation", start: NOW, end: NOW + 3_600_000, assigneeIds: [sam], opportunityId: w.project, now: 1 })) as Id<"calendarEvents">;
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: event, areas: [{ id: "g", label: "Back yard", service: "Artificial Grass", installType: "Standard", length: null, width: null, quantity: null, notes: "", photoIds: [] }], now: NOW });
    await w.sales.mutation(api.crm.lineService.saveAnswers, { opportunityId: w.project, from: "quotes", added: pavers, now: NOW + 5 });
    const tab = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!;
    expect(tab.visits[0].areas.map((a) => a.service)).toEqual(["Artificial Grass", "Pavers"]);
    expect(tab.visits[0].siteAnswers).toEqual(pavers.answers);
    expect(tab.visits[0].saveCount).toBe(2);
  });

  it("refuses an approved visit, and says so before asking", async () => {
    const w = await seeded();
    await approveAVisit(w.base, w.project);
    const ctx = await w.sales.query(api.crm.lineService.context, { opportunityId: w.project, from: "quotes" });
    expect(ctx?.locked).toMatch(/approved/);
    await expect(w.sales.mutation(api.crm.lineService.saveAnswers, { opportunityId: w.project, from: "quotes", added: pavers, now: NOW })).rejects.toThrow(/approved/);
  });

  it("is refused to someone who may not edit requests, and to another business", async () => {
    const w = await seeded();
    await expect(w.installer.mutation(api.crm.lineService.saveAnswers, { opportunityId: w.project, from: "requests", added: pavers, now: NOW })).rejects.toThrow();
    await expect(w.outsider.mutation(api.crm.lineService.saveAnswers, { opportunityId: w.project, from: "requests", added: pavers, now: NOW })).rejects.toThrow();
  });

  it("suggests the price list to someone with requests but not quotes", async () => {
    const w = await seeded();
    const list = await w.sales.query(api.crm.lineService.suggest, { businessId: w.qft, from: "requests", search: "" });
    expect(Array.isArray(list)).toBe(true);
  });
});
