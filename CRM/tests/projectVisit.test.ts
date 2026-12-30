/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { checkVisit, workAreasOf } from "../../convex/crm/lib/visitData";
import { seeded } from "./pipelineSeed";

type W = Awaited<ReturnType<typeof seeded>>;
const image = (w: W, bytes = 100) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }))) as Promise<Id<"_storage">>;
const area = (over: Record<string, unknown> = {}) => ({ id: "a1", label: "Front lawn", service: "Artificial Grass Installation", installType: "Standard", length: 20, width: 10, quantity: null, notes: "", photoIds: [] as Id<"_storage">[], ...over });

/** A customer-form project behind the test project, with one work area and one photo, as the forms app leaves it. */
async function withForm(w: W) {
  const photo = await image(w);
  await w.base.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", {
      status: "discovery saved", firstName: "Form", lastName: "Customer", phone: "", email: "", street1: "1 St", street2: "", city: "Temecula", state: "CA", zip: "92592",
      services: ["Artificial Grass Installation"], products: [], addOns: [], answers: [], notes: "From the form", measurements: [],
      jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null, shortCode: "FRM1",
    });
    await ctx.db.insert("workAreas", { projectId, label: "Back yard", length: 30, width: 15, quantity: null, notes: "slope", photoIds: [photo], service: "Artificial Grass Installation" });
    await ctx.db.patch(w.project, { sourceProjectId: projectId });
  });
  return photo;
}

describe("the visit rules", () => {
  it("accepts an empty visit and refuses what cannot be a work area", () => {
    expect(checkVisit({ notes: "", areas: [] })).toBeNull();
    expect(checkVisit({ notes: "x".repeat(3001), areas: [] })).toMatch(/too long/);
    expect(checkVisit({ notes: "", areas: Array.from({ length: 31 }, (_, i) => area({ id: `a${i}` })) })).toMatch(/30/);
    expect(checkVisit({ notes: "", areas: [area({ label: "  " })] })).toMatch(/name/i);
    expect(checkVisit({ notes: "", areas: [area({ length: -1 })] })).toMatch(/length/i);
    expect(checkVisit({ notes: "", areas: [area({ width: 0 })] })).toMatch(/width/i);
    expect(checkVisit({ notes: "", areas: [area({ length: 5, width: null })] })).toMatch(/both/i);
    expect(checkVisit({ notes: "", areas: [area({ length: null, width: null, quantity: 0 })] })).toMatch(/quantity/i);
    expect(checkVisit({ notes: "", areas: [area({ id: "x" }), area({ id: "x" })] })).toMatch(/twice|duplicate/i);
    expect(checkVisit({ notes: "", areas: [area({ length: null, width: null, quantity: 3 })] })).toBeNull();
  });
});

/** Books the project's consultation (or a follow-up) and returns its Schedule id, the key of that visit's sheet. */
const book = async (w: W, type: "consultation" | "visit" = "consultation", start = 1_900_000_000_000) => {
  // Sam goes on the visit, so Sam may complete it (D-164).
  const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
  return w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type, title: type, start, end: start + 3_600_000, assigneeIds: [sam], opportunityId: w.project, now: 1 });
};
const tab = async (w: W) => (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!;
const put = (w: W, who: "sales" | "office", eventId: Id<"calendarEvents">, areas: ReturnType<typeof area>[], approve?: boolean) =>
  w[who].mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId, areas, approve, now: 1000 });
/** A salesperson's save; with `approve`, the salesperson completes the visit first if need be and the office approves it (D-165). */
const save = async (w: W, eventId: Id<"calendarEvents">, areas: ReturnType<typeof area>[], over: { approve?: boolean } = {}) => {
  if (!over.approve) return put(w, "sales", eventId, areas);
  const sheet = (await w.base.run((ctx) => ctx.db.query("visitSheets").take(50))).find((s) => s.eventId === eventId);
  if (sheet?.completedAt === undefined) await put(w, "sales", eventId, areas);
  return put(w, "office", eventId, areas, true);
};
const labels = (v: { areas: { label: string }[] }) => v.areas.map((a) => a.label);
const projectAreas = async (w: W) => {
  const opp = (await w.base.run((ctx) => ctx.db.get(w.project)))!;
  return (await w.base.run((ctx) => workAreasOf(ctx, opp)))!.map((a) => a.label);
};

describe("saving a visit", () => {
  it("keeps the areas and photos, and the first save marks the visit done", async () => {
    const w = await seeded();
    const event = await book(w);
    const photo = await image(w);
    expect((await tab(w)).visits[0]).toMatchObject({ saved: false, completedAt: null, status: "upcoming" });
    await save(w, event, [area({ photoIds: [photo] })]);
    const [v] = (await tab(w)).visits;
    expect(v).toMatchObject({ saved: true, completedAt: 1000, status: "completed" });
    expect(v.areas[0].photos).toHaveLength(1);
  });

  it("gives each visit its own areas, a new one starting from the visit before it", async () => {
    const w = await seeded();
    const first = await book(w);
    await save(w, first, [area({ label: "Back yard" })]);
    const second = await book(w, "visit", 1_900_100_000_000);
    expect((await tab(w)).visits.map(labels)).toEqual([["Back yard"], ["Back yard"]]);
    await save(w, second, [area({ label: "Back yard" }), area({ id: "a2", label: "Side yard" })]);
    expect((await tab(w)).visits.map(labels)).toEqual([["Back yard"], ["Back yard", "Side yard"]]);
    expect(await projectAreas(w)).toEqual(["Back yard", "Side yard"]);
  });

  it("keeps what an earlier unsaved visit showed, and an earlier visit's quote leaves the takeoff on the latest", async () => {
    const w = await seeded();
    await withForm(w);
    const first = await book(w);
    const second = await book(w, "visit", 1_900_100_000_000);
    await save(w, second, [area({ label: "Side yard" })]);
    expect((await tab(w)).visits.map(labels)).toEqual([["Back yard"], ["Side yard"]]);
    expect(await projectAreas(w)).toEqual(["Side yard"]);
    await save(w, first, [area({ label: "Front yard" })]);
    await save(w, first, [area({ label: "Front yard" })], { approve: true });
    expect(await projectAreas(w)).toEqual(["Side yard"]);
    await save(w, second, [area({ label: "Side yard" })], { approve: true });
    expect((await tab(w)).visits[1].status).toBe("completed");
  });

  it("treats a follow-up visit as later than the consultation, whatever their dates", async () => {
    const w = await seeded();
    const consultation = await book(w, "consultation", 1_900_100_000_000);
    const followUp = await book(w, "visit", 1_900_000_000_000);
    expect((await tab(w)).visits.map((v) => v.id)).toEqual([consultation, followUp]);
    await save(w, followUp, [area({ label: "Later" })]);
    await save(w, consultation, [area({ label: "Earlier" })]);
    expect(await projectAreas(w)).toEqual(["Later"]);
  });

  it("saves the notes on their own without losing the customer form's areas", async () => {
    const w = await seeded();
    await withForm(w);
    await book(w);
    await w.sales.mutation(api.crm.opportunityVisit.saveNotes, { id: w.project, notes: "Dog in yard", now: 5 });
    const t = await tab(w);
    expect(t.notes).toBe("Dog in yard");
    expect(t.visits.map(labels)).toEqual([["Back yard"]]);
  });

  it("refuses people who may not edit, a photo that is not an image, a nameless area and a visit of another project", async () => {
    const w = await seeded();
    const event = await book(w);
    await expect(w.pm.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: event, areas: [], complete: false, now: 1 })).rejects.toThrow();
    await expect(w.outsider.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: event, areas: [], complete: false, now: 1 })).rejects.toThrow();
    await expect(w.outsider.query(api.crm.opportunityVisit.tab, { id: w.project })).rejects.toThrow();
    await expect(w.pm.query(api.crm.opportunityVisit.tab, { id: w.project })).resolves.toMatchObject({ canEdit: false });
    const notImage = await w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(10)], { type: "text/plain" })));
    await expect(save(w, event, [area({ photoIds: [notImage] })])).rejects.toThrow(/image/i);
    await expect(save(w, event, [area({ label: "" })])).rejects.toThrow(/name/i);
    const loose = await w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "event", title: "x", start: 2_000_000_000_000, end: 2_000_003_600_000, assigneeIds: [], now: 1 });
    await expect(save(w, loose, [])).rejects.toThrow(/no longer on the Schedule/);
  });

  it("is recorded in the client's activity history", async () => {
    const w = await seeded();
    await save(w, await book(w), [area()]);
    const list = await w.sales.query(api.crm.clientActivity.list, { clientId: w.clientId });
    expect(list.some((e) => e.title === "Site visit completed" && e.detail.includes("1 location"))).toBe(true);
  });
});

describe("starting from the customer form", () => {
  it("shows the form's work areas, photos included, until a visit is saved", async () => {
    const w = await seeded();
    await withForm(w);
    const event = await book(w);
    let [v] = (await tab(w)).visits;
    expect(v.saved).toBe(false);
    expect(labels(v)).toEqual(["Back yard"]);
    expect(v.areas[0].photos).toHaveLength(1);
    await save(w, event, [area({ label: "Back yard", photoIds: v.areas[0].photos.map((p) => p.id) })]);
    [v] = (await tab(w)).visits;
    expect(v.saved).toBe(true);
    expect(v.areas[0].photos).toHaveLength(1);
  });

  it("keeps a removed photo that an earlier save still shows", async () => {
    const w = await seeded();
    const formPhoto = await withForm(w);
    const own = await image(w);
    const first = await book(w);
    await save(w, first, [area({ photoIds: [own, formPhoto] })]);
    const second = await book(w, "visit", 1_900_100_000_000);
    await save(w, second, [area({ photoIds: [] })]);
    // The first visit still shows it.
    expect(await w.base.run((ctx) => ctx.storage.getUrl(own))).not.toBeNull();
    await save(w, first, [area({ photoIds: [] })]);
    // Previous saves can be looked at, photos included (D-165).
    expect(await w.base.run((ctx) => ctx.storage.getUrl(own))).not.toBeNull();
    expect(await w.base.run((ctx) => ctx.storage.getUrl(formPhoto))).not.toBeNull();
  });

  it("is what the quote and the takeoff read until a visit is saved", async () => {
    const w = await seeded();
    await withForm(w);
    expect(await projectAreas(w)).toEqual(["Back yard"]);
    await save(w, await book(w), [area({ label: "Side yard" })]);
    expect(await projectAreas(w)).toEqual(["Side yard"]);
  });
});

describe("approve and draft quote", () => {
  const quotes = (w: W) => w.base.run((ctx) => ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", w.project)).take(10));

  it("makes the draft quote at once, with the lines the visit works out", async () => {
    const w = await seeded();
    await withForm(w);
    // The planner needs to know who the customer is before it prices anything.
    await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      await ctx.db.patch(p.sourceProjectId!, { services: ["Artificial Grass"], answers: [{ question: "Customer type", value: "Homeowner" }, { question: "Artificial Grass install type", value: "Artificial Grass Repair" }] });
    });
    const event = await book(w);
    const made = await save(w, event, [area({ label: "Back yard", service: "Artificial Grass", installType: "Artificial Grass Repair" })], { approve: true });
    const [quote, ...rest] = await quotes(w);
    expect(rest).toEqual([]);
    expect(made).toMatchObject({ quoteId: quote._id, number: quote.number, existing: false });
    // The quote is the salesperson's, not the approver's.
    expect(quote).toMatchObject({ status: "Draft", title: "Test turf", clientId: w.clientId, salesperson: "Sam Sales", visitEventId: event });
    const lines = await w.base.run((ctx) => ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quote._id)).take(50));
    const planned = await w.sales.query(api.crm.quotePrices.fromVisit, { opportunityId: w.project });
    expect(planned.lines.length).toBeGreaterThan(0);
    expect(lines.map((l) => [l.name, l.quantity, l.unitPriceCents])).toEqual(planned.lines.map((l) => [l.name, l.quantity, l.priceCents ?? 0]));
    expect(quote.totalCents).toBe(planned.lines.reduce((s, l) => s + Math.round(l.quantity * (l.priceCents ?? 0)), 0));
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))!.stage).toBe("Quote Draft & Site Plan / Design");
  });

  it("makes an empty draft and says why when the visit gives no lines", async () => {
    const w = await seeded();
    const made = await save(w, await book(w), [area()], { approve: true });
    expect(made!.missing).toMatch(/Customer type/);
    expect(await quotes(w)).toHaveLength(1);
  });

  it("gives each visit a quote of its own", async () => {
    const w = await seeded();
    await withForm(w);
    const event = await book(w);
    const first = await save(w, event, [area()], { approve: true });
    const second = await book(w, "visit", 1_900_100_000_000);
    const again = await save(w, second, [area({ label: "Side yard" })], { approve: true });
    expect(again).toMatchObject({ existing: false });
    expect(again!.quoteId).not.toBe(first!.quoteId);
    expect((await quotes(w)).map((q) => [q.title, q.visitEventId])).toEqual([["Test turf", event], ["Test turf (visit)", second]]);
    expect((await tab(w)).visits.map((v) => v.quote?.number)).toEqual([first!.number, again!.number]);
  });

  it("updates the older draft when its consultation is approved, keeping typed prices and added lines", async () => {
    const w = await seeded();
    await withForm(w);
    await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      await ctx.db.patch(p.sourceProjectId!, { services: ["Artificial Grass"], answers: [{ question: "Customer type", value: "Homeowner" }, { question: "Artificial Grass install type", value: "Artificial Grass Repair" }] });
    });
    const event = await book(w);
    const areas = [area({ label: "Back yard", service: "Artificial Grass", installType: "Artificial Grass Repair" })];
    await save(w, event, areas);
    const planned = (await w.sales.query(api.crm.quotePrices.fromVisit, { opportunityId: w.project })).lines;
    // A Draft made before each visit had its own: one line from the visit with a typed price and an old quantity, and one added by hand.
    const old = await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      const quoteId = await ctx.db.insert("quotes", { businessId: p.businessId, clientId: p.clientId, opportunityId: p._id, number: 7000, title: "Old", status: "Draft", salesperson: "Sam Sales", createdAt: 1, introHeading: "", introText: "", clientMessage: "", contract: "", depositPercent: 0, totalCents: 0, searchText: "Old" });
      const line = { quoteId, kind: "item" as const, description: "", optional: false, selected: true };
      await ctx.db.insert("quoteLineItems", { ...line, position: 0, name: planned[0].name, catalogueName: planned[0].name, quantity: 1, unitPriceCents: 12345 });
      await ctx.db.insert("quoteLineItems", { ...line, position: 1, name: "By hand", quantity: 1, unitPriceCents: 500 });
      return quoteId;
    });
    expect(await save(w, event, areas, { approve: true })).toMatchObject({ quoteId: old, existing: true });
    expect(await quotes(w)).toHaveLength(1);
    const lines = await w.base.run((ctx) => ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", old)).take(50));
    expect(lines[0]).toMatchObject({ unitPriceCents: 12345, quantity: planned[0].quantity });
    expect(lines.map((l) => l.name)).toContain("By hand");
    expect(lines).toHaveLength(planned.length + 1);
    expect((await quotes(w))[0].visitEventId).toBe(event);
  });

  it("makes no quote on a plain save, and refuses someone who may not make quotes", async () => {
    const w = await seeded();
    const event = await book(w);
    expect(await save(w, event, [area()])).toBeNull();
    await w.base.run(async (ctx) => {
      const u = (await ctx.db.query("users").collect()).find((x) => x.name === "Olga Office")!;
      await ctx.db.patch(u._id, { permissions: { quotes: "view" } });
    });
    await expect(save(w, event, [area()], { approve: true })).rejects.toThrow();
    expect(await quotes(w)).toEqual([]);
  });
});

describe("approve and draft quote on a project already won", () => {
  /** A customer-form project won on an uploaded contract, before the CRM had any quote for it. */
  async function won(customerType: string | null = "Homeowner") {
    const w = await seeded();
    await withForm(w);
    await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      await ctx.db.patch(p.sourceProjectId!, { services: ["Artificial Grass"], answers: [...(customerType ? [{ question: "Customer type", value: customerType }] : []), { question: "Artificial Grass install type", value: "Artificial Grass Repair" }] });
    });
    const event = await book(w);
    await w.base.run((ctx) => ctx.db.patch(w.project, { pipeline: "Construction", stage: "Ready to Start", outcome: "won" }));
    // Sales only look at a project in Construction, so an Admin presses the button.
    /** Approves the consultation, or a follow-up booked for the purpose: each is completed already, as its salesperson would leave it. */
    let made = 0;
    const approve = async () => {
      const eventId = made++ === 0 ? event : await book(w, "visit", 1_900_000_000_000 + made * 100_000_000);
      await w.base.run(async (ctx) => {
        const p = (await ctx.db.get(w.project))!;
        await ctx.db.insert("visitSheets", { businessId: p.businessId, opportunityId: p._id, eventId, areas: [], completedAt: 1, updatedAt: 1, updatedByName: "x" });
      });
      return w.admin.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId, areas: [area({ label: "Back yard", service: "Artificial Grass", installType: "Artificial Grass Repair" })], approve: true, now: 1000 });
    };
    const quotes = () => w.base.run((ctx) => ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", w.project)).take(10));
    return { ...w, approve, quotes };
  }

  it("makes the quote approved", async () => {
    const w = await won();
    expect(await w.approve()).toMatchObject({ approved: true, existing: false });
    expect((await w.quotes()).map((q) => q.status)).toEqual(["Approved"]);
  });

  it("approves the older draft that is already there", async () => {
    const w = await won();
    const quoteId = await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      return ctx.db.insert("quotes", { businessId: p.businessId, clientId: p.clientId, opportunityId: p._id, number: 7000, title: "Old", status: "Draft", salesperson: "Sam Sales", createdAt: 1, introHeading: "", introText: "", clientMessage: "", contract: "", depositPercent: 0, totalCents: 0, searchText: "Old" });
    });
    expect(await w.approve()).toMatchObject({ approved: true, existing: true, quoteId });
    expect((await w.quotes()).map((q) => q.status)).toEqual(["Approved"]);
  });

  it("keeps a quote with a price still to type as a draft", async () => {
    const w = await won(null);
    expect(await w.approve()).toMatchObject({ approved: false });
    expect((await w.quotes()).map((q) => q.status)).toEqual(["Draft"]);
  });

  it("drafts a later quote for the client to agree once one is approved", async () => {
    const w = await won();
    await w.approve();
    expect(await w.approve()).toMatchObject({ approved: false, existing: false });
    expect((await w.quotes()).map((q) => q.status).sort()).toEqual(["Approved", "Draft"]);
  });
});

describe("renaming a visit", () => {
  it("shows the new name on the tab and the Schedule, and keeps the default until then", async () => {
    const w = await seeded();
    const consultation = await book(w);
    expect((await tab(w)).visits[0].name).toBeNull();
    await w.sales.mutation(api.crm.opportunityVisit.rename, { id: w.project, eventId: consultation, name: "  Measure up " });
    expect((await tab(w)).visits[0]).toMatchObject({ name: "Measure up", title: "Measure up: Test turf" });
  });

  it("refuses an empty name, a visit of another project and someone who may only look", async () => {
    const w = await seeded();
    const event = await book(w);
    await expect(w.sales.mutation(api.crm.opportunityVisit.rename, { id: w.project, eventId: event, name: "  " })).rejects.toThrow(/name/i);
    await expect(w.pm.mutation(api.crm.opportunityVisit.rename, { id: w.project, eventId: event, name: "x" })).rejects.toThrow();
    const loose = await w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "event", title: "x", start: 2_000_000_000_000, end: 2_000_003_600_000, assigneeIds: [], now: 1 });
    await expect(w.sales.mutation(api.crm.opportunityVisit.rename, { id: w.project, eventId: loose, name: "x" })).rejects.toThrow(/no longer on the Schedule/);
  });
});

describe("add-ons on the consultation worksheet", () => {
  const grass = "Artificial Grass";
  async function formed() {
    const w = await seeded();
    await withForm(w);
    await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      await ctx.db.patch(p.sourceProjectId!, {
        services: [grass], addOns: ["Gopher Wire"],
        answers: [
          { question: "Customer type", value: "Homeowner" }, { question: `${grass} install type`, value: "Artificial Grass Repair" },
          { question: `${grass} add-on`, value: "Gopher Wire" }, { question: `${grass} add-on quantity`, value: "Gopher Wire: 3" },
        ],
      });
    });
    const event = await book(w);
    const areas = [area({ label: "Back yard", service: grass, installType: "Artificial Grass Repair" })];
    const put = (addOns: { question: string; name: string; quantity: number }[], approve = false) =>
      w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: event, areas, addOns, complete: false, approve, now: 1000 });
    return { ...w, event, put };
  }
  const wire = async (w: W) => (await w.sales.query(api.crm.quotePrices.fromVisit, { opportunityId: w.project })).lines.filter((l) => /Gopher Wire/i.test(l.name)).map((l) => l.quantity);

  it("starts from the customer form, with its quantities", async () => {
    const w = await formed();
    expect((await tab(w)).visits[0].addOns).toEqual([{ question: `${grass} add-on`, name: "Gopher Wire", quantity: 3 }]);
  });

  it("prices the quote from the edited add-ons, and carries them to the next visit", async () => {
    const w = await formed();
    await w.put([{ question: `${grass} add-on`, name: "Gopher Wire", quantity: 600 }]);
    expect(await wire(w)).toEqual([600]);
    await book(w, "visit", 1_900_100_000_000);
    expect((await tab(w)).visits[1].addOns[0].quantity).toBe(600);
  });

  it("leaves an add-on that was removed out of the quote", async () => {
    const w = await formed();
    await w.put([]);
    expect(await wire(w)).toEqual([]);
    expect((await tab(w)).visits[0].addOns).toEqual([]);
  });

  it("refuses a quantity of nothing", async () => {
    const w = await formed();
    await expect(w.put([{ question: `${grass} add-on`, name: "Gopher Wire", quantity: 0 }])).rejects.toThrow(/quantity/i);
  });
});

describe("moving a request into the quote stages by hand", () => {
  const to = (w: W, stage: string) => w.sales.mutation(api.crm.pipeline.moveStage, { id: w.project, to: stage, now: 1 });
  const stageOf = async (w: W) => (await w.base.run((ctx) => ctx.db.get(w.project)))!.stage;

  it("is refused for every request stage while the project has no quote, even for an Admin", async () => {
    for (const stage of ["New Request", "Schedule Onsite Consultation", "Onsite Consultation"]) {
      const w = await seeded({ stage });
      await expect(to(w, "Quote Draft & Site Plan / Design")).rejects.toThrow(/needs_quote/);
      await expect(w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Proposal Delivered — Awaiting Response", now: 1 })).rejects.toThrow(/needs_quote/);
      expect(await stageOf(w)).toBe(stage);
    }
  });

  it("is allowed once the project has a quote, as approving a visit gives it", async () => {
    const w = await seeded();
    await save(w, await book(w), [area()], { approve: true });
    await to(w, "Onsite Consultation");
    await to(w, "Changes Requested");
    expect(await stageOf(w)).toBe("Changes Requested");
  });

  it("does not count an archived quote", async () => {
    const w = await seeded();
    const made = await save(w, await book(w), [area()], { approve: true });
    await w.sales.mutation(api.crm.quoteDraft.archive, { id: made!.quoteId });
    await to(w, "Onsite Consultation");
    await expect(to(w, "Changes Requested")).rejects.toThrow(/Make a quote/);
    // The approved visit is still there: it is the quote that is missing.
  });

  it("needs no approved visit once the project has a quote (D-259)", async () => {
    const w = await seeded({ stage: "New Request" });
    await w.sales.mutation(api.crm.quoteDraft.create, { businessId: w.qft, clientId: w.clientId, opportunityId: w.project, title: "Turf" });
    await to(w, "Onsite Consultation");
    await to(w, "Changes Requested");
    expect(await stageOf(w)).toBe("Changes Requested");
  });

  it("still lets a request be marked lost", async () => {
    const w = await seeded({ stage: "New Request" });
    await w.sales.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Lost", reason: "No answer", now: 1 });
    await expect(w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Quote Draft & Site Plan / Design", now: 1 })).rejects.toThrow(/needs_quote/);
  });
});
