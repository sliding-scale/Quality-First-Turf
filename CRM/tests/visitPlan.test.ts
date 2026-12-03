import { describe, expect, it } from "vitest";
import { planVisitQuote } from "../../convex/crm/lib/visitPlan";
import { sectionSize } from "../../convex/crm/lib/visitData";

/* The quote reads the services the visit has, not only the customer form's (D-172): one added on site is priced from its locations. */

const form = (over = {}) => ({
  services: ["Artificial Grass"], products: [] as string[], measurements: [],
  answers: [{ question: "Customer type", value: "Homeowner" }, { question: "Artificial Grass install type", value: "Artificial Grass Repair" }], ...over,
});
const loc = (over: Record<string, unknown>) => ({ label: "Front", length: null, width: null, quantity: 100, notes: "", photoIds: [], ...over });
const grass = loc({ service: "Artificial Grass", installType: "Artificial Grass Repair" });
const quantities = (r: { lines: { quantity: number }[] }) => r.lines.map((l) => l.quantity);

describe("the quote for a visit", () => {
  it("prices a service added on site that has no follow-up questions, whatever its location is called", () => {
    const r = planVisitQuote(form(), [grass, loc({ label: "Back patio", service: "Pavers", installType: "", quantity: 200 }), loc({ label: "Side", service: "Pavers", installType: "", quantity: 50 })]);
    expect(r.missing).toBeNull();
    expect(quantities(r)).toEqual([100, 250]);
  });

  it("takes the installation types from the visit's locations", () => {
    const r = planVisitQuote(form(), [grass, loc({ service: "Demo", installType: "Demolition", quantity: 300 })]);
    expect(r.missing).toBeNull();
    expect(quantities(r).sort()).toEqual([100, 300]);
  });

  it("uses a type changed on site instead of the form's, without counting the area twice", () => {
    const r = planVisitQuote(form({ answers: [{ question: "Customer type", value: "Homeowner" }, { question: "Demo install type", value: "Demolition" }], services: ["Demo"] }),
      [loc({ service: "Demo", installType: "Demolition & Regrade", quantity: 300 })]);
    expect(r.missing).toBeNull();
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].name).toMatch(/Regrade/i);
  });

  it("prices each Underground type by its own length, with the soil picked on the location", () => {
    const r = planVisitQuote(form({ services: [], answers: [{ question: "Customer type", value: "Homeowner" }] }), [
      loc({ service: "Underground", installType: '3" Drains', product: "Standard soil", quantity: 50 }),
      loc({ service: "Underground", installType: '4" Drains', product: "Standard soil", quantity: 30 }),
    ]);
    expect(r.missing).toBeNull();
    expect(quantities(r)).toEqual([50, 30]);
  });

  it("says what is missing for Underground", () => {
    const r = planVisitQuote(form({ services: [], answers: [{ question: "Customer type", value: "Homeowner" }] }), [loc({ service: "Underground", installType: '3" Drains' })]);
    expect(r.missing).toMatch(/soil/i);
    expect(r.lines).toEqual([]);
  });

  it("takes a lighting quantity from the visit", () => {
    const r = planVisitQuote(form(), [grass, loc({ service: "Low Voltage Lighting", installType: "Corona Path Lights", quantity: 6 })]);
    expect(r.missing).toBeNull();
    expect(quantities(r).sort()).toEqual([100, 6]);
  });

  it("works out the new turf for a replacement added on site from its product", async () => {
    const { productsFor } = await import("../../convex/shared/discovery");
    const product = productsFor("Artificial Grass", "Standard")[0].name;
    const r = planVisitQuote(form({ answers: [{ question: "Customer type", value: "Homeowner" }, { question: "Artificial Grass Replacement product", value: product }] }),
      [loc({ service: "Artificial Grass", installType: "Artificial Grass Replacement", product, quantity: 400 })]);
    expect(r.missing).toBeNull();
    expect(quantities(r)).toEqual([400, 400]);
  });
});

describe("a tiny area", () => {
  it("rounds L x W to 2 decimal places", () => {
    expect(sectionSize({ length: 0.5, width: 0.5, size: null })).toBe(0.25);
    expect(sectionSize({ length: 10.4, width: 3.3, size: null })).toBe(34.32);
    expect(sectionSize({ length: 10.55, width: 3.33, size: null })).toBe(35.13);
  });

  it("never rounds a real area to 0", () => {
    expect(sectionSize({ length: 0.05, width: 0.05, size: null })).toBe(0.0025);
  });
});
