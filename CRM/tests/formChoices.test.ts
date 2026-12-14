/// <reference types="vite/client" />
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { linesFromForm } from "../../convex/crm/lib/formLines";
import { productsFor } from "../../convex/shared/discovery";
import { seeded } from "./pipelineSeed";

/* The installation type and turf product the customer chose show on the request and on the visit's work area (D-162, D-163). */

const grass = "Artificial Grass";
const chosen = {
  services: [grass], products: ["Players Choice"],
  answers: [
    { question: "Customer type", value: "Homeowner" },
    { question: `${grass} install type`, value: "Budget Friendly" },
    { question: "Budget Friendly product", value: "Players Choice" },
  ],
  // As the customer form saves an area nobody named or sized: no service or installation type on it.
  measurements: [{ label: "Budget Friendly", length: null, width: null, squareFeet: null, linearFeet: null, unmeasured: true, areaBand: null }],
};
const other = productsFor(grass, "Budget Friendly").map((p) => p.name).find((n) => n !== "Players Choice")!;

async function world() {
  const w = await seeded();
  await w.base.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", {
      status: "discovery saved", firstName: "Form", lastName: "Customer", phone: "", email: "", street1: "1 St", street2: "", city: "Temecula", state: "CA", zip: "92592",
      addOns: [], notes: "", jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null, shortCode: "FRM2", ...chosen,
    });
    await ctx.db.patch(w.project, { sourceProjectId: projectId });
  });
  const start = 1_900_000_000_000;
  const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
  const event = await w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "consultation", title: "c", start, end: start + 3_600_000, assigneeIds: [sam], opportunityId: w.project, now: 1 });
  const visit = async () => (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0];
  const quoted = async () => (await w.sales.query(api.crm.quotePrices.fromVisit, { opportunityId: w.project })).lines.map((l) => l.name);
  return { ...w, event, visit, quoted };
}

describe("the requested services line", () => {
  it("names the installation type and the product when the size is still to come", () => {
    expect(linesFromForm(chosen)).toEqual([
      { name: "Artificial Grass: Budget Friendly (Players Choice)", description: "Size to be confirmed at the consultation.", quantity: 1, unitPriceCents: 0 },
    ]);
  });

  it("stays the service alone when no installation type was chosen", () => {
    const [line] = linesFromForm({ ...chosen, products: [], answers: [chosen.answers[0]], measurements: [] });
    expect(line).toMatchObject({ name: "Artificial Grass", description: "Type and size to be confirmed at the consultation." });
  });

  it("renames lines saved before, and leaves edited ones alone", async () => {
    const w = await world();
    const old = { name: "Artificial Grass", description: "Type and size to be confirmed at the consultation.", quantity: 1, unitPriceCents: 0 };
    // It works through the projects in batches, scheduling the next one itself.
    const rename = async () => {
      vi.useFakeTimers();
      await w.base.mutation(internal.crm.intake.renameFormLines, {});
      await w.base.finishAllScheduledFunctions(vi.runAllTimers);
      vi.useRealTimers();
    };
    await w.base.run((ctx) => ctx.db.patch(w.project, { lines: [old] }));
    await rename();
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))!.lines![0].name).toBe("Artificial Grass: Budget Friendly (Players Choice)");

    const edited = { ...old, unitPriceCents: 500 };
    await w.base.run((ctx) => ctx.db.patch(w.project, { lines: [edited] }));
    await rename();
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))!.lines).toEqual([edited]);
  });
});

describe("the work area on the visit", () => {
  it("starts with the service, installation type and product the customer chose", async () => {
    const w = await world();
    // The customer gave this area no place, so it waits for a name instead of being called after its type (D-227).
    expect((await w.visit()).areas[0]).toMatchObject({ label: "", service: grass, installType: "Budget Friendly", product: "Players Choice" });
  });

  it("keeps a changed product and prices the quote with it", async () => {
    const w = await world();
    const [a] = (await w.visit()).areas;
    const area = { id: a.id, label: "Front yard", service: a.service, installType: a.installType, length: null, width: null, quantity: 300, notes: "", photoIds: [], product: other };
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas: [area], complete: false, now: 5 });
    expect((await w.visit()).areas[0].product).toBe(other);
    const names = await w.quoted();
    expect(names.some((n) => n.includes(other))).toBe(true);
    expect(names.some((n) => n.includes("Players Choice"))).toBe(false);
  });

  it("fills the product on an area saved before there was one", async () => {
    const w = await world();
    const area = { id: "a1", label: "Back yard", service: grass, installType: "Budget Friendly", length: null, width: null, quantity: 100, notes: "", photoIds: [] };
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas: [area], complete: false, now: 5 });
    expect((await w.visit()).areas[0].product).toBe("Players Choice");
  });
});
