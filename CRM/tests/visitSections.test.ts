/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { catalogue } from "../../convex/shared/catalogue";
import { photoIdsForLine } from "../../convex/crm/lib/linePhotos";
import { allPhotoIds, areaLetter, checkVisit, readAreas, sectionsOf, sectionSize, withSectionTotals, type VisitAreaInput, type VisitSection } from "../../convex/crm/lib/visitData";
import * as rights from "../../convex/crm/lib/visitRights";
import { seeded } from "./pipelineSeed";

/* Areas A, B, C inside each location of a service (D-169 point 2, D-172): each has its own size and photos, and the location's quantity is
   their total, so the quote, the takeoff and the work package read it as before. */

type W = Awaited<ReturnType<typeof seeded>>;
const NOW = 1_900_000_000_000;
const pid = (n: string) => n as Id<"_storage">;
const section = (over: Partial<VisitSection> = {}): VisitSection => ({ id: "s1", name: "", length: null, width: null, size: null, photoIds: [], ...over });
const area = (over: Partial<VisitAreaInput> = {}): VisitAreaInput => ({
  id: "a1", label: "Front Yard", service: "Artificial Grass", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [], ...over,
});
const yard = () => [section({ id: "s1", name: "Lawn", length: 20, width: 16 }), section({ id: "s2", name: "Side strip", length: 40, width: 4 }), section({ id: "s3", size: 160 })];

describe("the parts", () => {
  it("letters areas by position", () => {
    expect([0, 1, 2, 25].map(areaLetter)).toEqual(["A", "B", "C", "Z"]);
  });

  it("sizes an area from L x W to 2 decimals, else what was typed", () => {
    expect(sectionSize({ length: 20, width: 16, size: null })).toBe(320);
    expect(sectionSize({ length: 10.4, width: 3.3, size: 99 })).toBe(34.32);
    expect(sectionSize({ length: null, width: null, size: 160 })).toBe(160);
    expect(sectionSize({ length: null, width: null, size: null })).toBeNull();
  });

  it("totals a location's areas into its quantity", () => {
    expect(withSectionTotals(area({ length: 5, width: 5, quantity: 7, sections: yard() }))).toMatchObject({ quantity: 640, length: null, width: null });
    expect(withSectionTotals(area({ sections: [section(), section({ id: "s2" })] })).quantity).toBeNull();
    expect(withSectionTotals(area({ sections: yard() })).sections!.map((s) => s.size)).toEqual([320, 160, 160]);
    expect(withSectionTotals(area({ length: 5, width: 6 }))).toMatchObject({ length: 5, width: 6, quantity: null });
  });

  it("lists the location's own photos first, then its areas', once each", () => {
    expect(allPhotoIds({ photoIds: [pid("a"), pid("b")], sections: [section({ photoIds: [pid("b"), pid("c")] })] })).toEqual(["a", "b", "c"]);
    expect(allPhotoIds({ photoIds: [pid("a")] })).toEqual(["a"]);
  });

  it("shows a location saved before areas as one area A", () => {
    expect(sectionsOf(area({ length: 10, width: 12, photoIds: [pid("p")] }))).toEqual([{ id: "A", name: "", length: 10, width: 12, size: 120, photoIds: [] }]);
    expect(sectionsOf(area({ quantity: 300 }))).toEqual([{ id: "A", name: "", length: null, width: null, size: 300, photoIds: [] }]);
    expect(sectionsOf(area({ sections: yard() }))).toHaveLength(3);
  });

  it("refuses what cannot be an area", () => {
    const check = (sections: VisitSection[]) => checkVisit({ notes: "", areas: [area({ sections })] });
    expect(check(yard())).toBeNull();
    expect(check(Array.from({ length: 27 }, (_, i) => section({ id: `s${i}` })))).toBe("A location can have up to 26 areas.");
    expect(check([section({ name: "x".repeat(81) })])).toMatch(/80/);
    expect(check([section({ length: 5 })])).toMatch(/both/i);
    expect(check([section({ size: 0 })])).toMatch(/more than 0/);
    expect(check([section({ photoIds: Array.from({ length: 21 }, (_, i) => pid(`p${i}`)) })])).toMatch(/20 photos/);
    expect(check([section({ id: "x" }), section({ id: "x" })])).toMatch(/twice/);
  });

  it("gives the quote line the areas' photos", () => {
    const grass = catalogue.find((c) => c.addOn === null && c.installType !== null)!;
    const read = readAreas([area({ service: grass.service, installType: grass.installType ?? "", photoIds: [pid("own")], sections: [section({ photoIds: [pid("inA")] })] })]);
    expect(read[0].photoIds).toEqual(["own", "inA"]);
    expect(photoIdsForLine(grass, read)).toEqual(["own", "inA"]);
  });
});

async function world() {
  const w = await seeded();
  const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
  const event = await w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "consultation", title: "consultation", start: NOW, end: NOW + 3_600_000, assigneeIds: [sam], opportunityId: w.project, now: 1 });
  return { ...w, event };
}
const image = (w: W) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(100)], { type: "image/jpeg" }))) as Promise<Id<"_storage">>;
const save = (w: W & { event: Id<"calendarEvents"> }, areas: VisitAreaInput[], now = NOW) =>
  w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas, now });
const shown = async (w: W) => (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0].areas;
const stored = (w: W) => w.base.run(async (ctx) => (await ctx.db.query("opportunityVisits").collect())[0].areas);

describe("saving areas", () => {
  it("stores the location's total and shows each area's size", async () => {
    const w = await world();
    await save(w, [area({ sections: yard() })]);
    expect((await stored(w))[0]).toMatchObject({ quantity: 640, length: null, width: null });
    const [a] = await shown(w);
    expect(a.sections.map((s) => s.size)).toEqual([320, 160, 160]);
    expect(a.sections.map((s) => s.name)).toEqual(["Lawn", "Side strip", ""]);
  });

  it("old row reads as area A", async () => {
    const w = await world();
    await save(w, [area({ length: 10, width: 12 })]);
    const [a] = await shown(w);
    expect(a.sections).toEqual([{ id: "A", name: "", aiPictures: [], length: 10, width: 12, size: 120, photos: [] }]);
    await save(w, [area({ sections: [section({ id: "A", length: 10, width: 12 })] })], NOW + 1);
    expect((await stored(w))[0]).toMatchObject({ quantity: 120, length: null, width: null });
  });

  it("keeps a location with no sizes at no quantity, not 0", async () => {
    const w = await world();
    await save(w, [area({ sections: [section()] })]);
    expect((await stored(w))[0].quantity).toBeNull();
  });

  it("section photos count as in use", async () => {
    const w = await world();
    const photo = await image(w);
    await save(w, [area({ photoIds: [photo] })]);
    await save(w, [area({ sections: [section({ photoIds: [photo] })] })], NOW + 1);
    expect(await w.base.run((ctx) => ctx.storage.getUrl(photo))).not.toBeNull();
    const [a] = await shown(w);
    expect(a.photos).toEqual([]);
    expect(a.sections[0].photos.map((p) => p.id)).toEqual([photo]);
    // Every save is kept with its photos (D-165), so removing the area keeps the photo for the earlier saves.
    await save(w, [area()], NOW + 2);
    expect(await w.base.run((ctx) => ctx.storage.getUrl(photo))).not.toBeNull();
  });

  it("refuses a section photo that is not an image", async () => {
    const w = await world();
    const text = (await w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(10)], { type: "text/plain" })))) as Id<"_storage">;
    await expect(save(w, [area({ sections: [section({ photoIds: [text] })] })])).rejects.toThrow(/image/i);
  });

  it("shows the areas on earlier saves too", async () => {
    const w = await world();
    await save(w, [area({ sections: yard() })]);
    const saves = await w.sales.query(api.crm.opportunityVisit.saves, { id: w.project, eventId: w.event });
    expect(saves[0].areas[0].sections).toHaveLength(3);
  });
});

describe("adding a service on site (D-172)", () => {
  const { addedServices, mayAddService, ADD_SERVICE_REFUSAL } = rights;
  const put = (w: Awaited<ReturnType<typeof world>>, who: "sales" | "office" | "admin", services: string[], now = NOW) =>
    w[who].mutation(api.crm.opportunityVisit.saveSheet, {
      id: w.project, eventId: w.event, now,
      areas: services.map((service, i) => area({ id: `a${i}`, service, label: `Location ${i}`, quantity: 10 + i })),
    });
  const added = (w: W) => w.base.run(async (ctx) => (await ctx.db.query("activities").collect()).filter((a) => a.title.startsWith("Service added")).map((a) => [a.title, a.byName]));

  it("finds the services a save adds", () => {
    expect(addedServices([{ service: "A" }], [{ service: "A" }, { service: "B" }, { service: "B" }, { service: "" }])).toEqual(["B"]);
    expect(addedServices([{ service: "A" }, { service: "B" }], [{ service: "A" }])).toEqual([]);
  });

  it("is for the visit's people and Admins", () => {
    const visit = { assigneeIds: ["sam"] };
    expect(mayAddService("sam", ["sales"], visit, null)).toBe(true);
    expect(mayAddService("pat", ["sales"], visit, { salespersonId: "pat" })).toBe(true);
    expect(mayAddService("ada", ["admin"], visit, null)).toBe(true);
    expect(mayAddService("olga", ["office"], visit, { salespersonId: "pat" })).toBe(false);
  });

  it("refuses the office a new service on a completed visit, but lets it correct the ones there", async () => {
    const w = await world();
    await put(w, "sales", ["Artificial Grass"]);
    await expect(put(w, "office", ["Artificial Grass", "Pavers"], NOW + 1)).rejects.toThrow(ADD_SERVICE_REFUSAL);
    await put(w, "office", ["Artificial Grass", "Artificial Grass"], NOW + 1);
    expect(await added(w)).toEqual([["Service added on site: Artificial Grass", "Sam Sales"]]);
  });

  it("lets the salesperson and an Admin add one, and logs each", async () => {
    const w = await world();
    await put(w, "sales", ["Artificial Grass", "Pavers"]);
    await put(w, "admin", ["Artificial Grass", "Pavers", "Concrete"], NOW + 1);
    const byAdmin = (await added(w)).at(-1)!;
    expect(await added(w)).toHaveLength(3);
    expect(byAdmin[0]).toBe("Service added on site: Concrete");
  });

  it("offers Add a service to the salesperson, not the office", async () => {
    const w = await world();
    const can = async (who: "sales" | "office" | "admin") => (await w[who].query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0].canAddService;
    expect(await can("sales")).toBe(true);
    expect(await can("office")).toBe(false);
    await put(w, "sales", ["Artificial Grass"]);
    expect(await can("office")).toBe(false);
    expect(await can("admin")).toBe(true);
  });
});

describe("review fixes", () => {
  it("keeps an old row's typed total over its L x W (the quote used the total)", () => {
    expect(sectionsOf(area({ length: 10, width: 12, quantity: 150 }))).toEqual([{ id: "A", name: "", length: null, width: null, size: 150, photoIds: [] }]);
    expect(sectionsOf(area({ length: 10, width: 12, quantity: 120 }))[0]).toMatchObject({ length: 10, width: 12, size: 120 });
  });

  it("gives the takeoff every area's size and the measured ones' perimeter", async () => {
    const { visitMeasurements } = await import("../../convex/crm/lib/takeoffKits");
    const w = await world();
    await save(w, [area({ sections: [section({ length: 20, width: 16 }), section({ id: "s2", size: 100 }), section({ id: "s3", length: 10, width: 5 })] })]);
    const got = await w.base.run(async (ctx) => visitMeasurements(ctx, (await ctx.db.get(w.project))!));
    // A typed size counts toward the area; only a measured L x W gives a perimeter.
    expect(got).toEqual({ area: 470, perimeter: 102 });
  });

  it("does not count a legacy service name as a new service", () => {
    expect(rights.addedServices([{ service: "Artificial Grass Installation" }], [{ service: "Artificial Grass" }])).toEqual([]);
  });
});

describe("after the review", () => {
  const put = (w: Awaited<ReturnType<typeof world>>, who: "sales" | "office", services: string[], now: number, approve?: boolean) =>
    w[who].mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, now, approve, areas: services.map((service, i) => area({ id: `a${i}`, service, label: `Location ${i}`, quantity: 10 })) });

  it("lets the office put back a service this visit had, without logging it again", async () => {
    const w = await world();
    await put(w, "sales", ["Artificial Grass", "Pavers"], NOW);
    await put(w, "office", ["Artificial Grass"], NOW + 1);
    const [v] = (await w.office.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits;
    expect(v.removedServices).toEqual(["Pavers"]);
    await put(w, "office", ["Artificial Grass", "Pavers"], NOW + 2);
    const log = await w.base.run(async (ctx) => (await ctx.db.query("activities").collect()).filter((a) => a.title === "Service added on site: Pavers"));
    expect(log).toHaveLength(1);
    await expect(put(w, "office", ["Artificial Grass", "Pavers", "Concrete"], NOW + 3)).rejects.toThrow(rights.ADD_SERVICE_REFUSAL);
  });

  it("drafts quote lines for a service added on site", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      const projectId = await ctx.db.insert("projects", {
        status: "discovery saved", firstName: "Form", lastName: "Customer", phone: "", email: "", street1: "1 St", street2: "", city: "Temecula", state: "CA", zip: "92592",
        services: [], products: [], addOns: [], answers: [{ question: "Customer type", value: "Homeowner" }], notes: "", measurements: [],
        jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null, shortCode: "FRM2",
      });
      await ctx.db.patch(w.project, { sourceProjectId: projectId });
    });
    const areas = [area({ service: "Pavers", label: "Back patio", sections: [section({ length: 20, width: 15 })] })];
    await save(w, areas);
    const made = await w.office.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.event, areas, approve: true, now: NOW + 1 });
    expect(made!.missing).toBeNull();
    const lines = await w.base.run(async (ctx) => ctx.db.query("quoteLineItems").collect());
    expect(lines.map((l) => l.quantity)).toEqual([300]);
  });
});
