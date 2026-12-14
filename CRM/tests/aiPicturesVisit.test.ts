/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { NOW, seeded } from "./pipelineSeed";
import { quoteWorld, full } from "./quoteSeed";

/* AI grass pictures, reading side (D-221): the Visit tab shows them under their area or section, and a visit save never touches them. */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);

const area = (photoIds: Id<"_storage">[], sectionPhotos: Id<"_storage">[]) => ({
  id: "loc1", label: "Front yard", service: "Artificial turf", installType: "", length: null, width: null, quantity: null, notes: "", photoIds,
  sections: [{ id: "s1", name: "", length: null, width: null, size: null, photoIds: sectionPhotos }],
});

async function world() {
  const w = await seeded();
  const ids = await w.base.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!._id;
    const salesUser = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
    const store = (type = "image/jpeg") => ctx.storage.store(new Blob([JPEG], { type }));
    const project = async (opportunityId: Id<"opportunities">) => {
      const o = (await ctx.db.get(opportunityId))!;
      const photo = await store();
      const sectionPhoto = await store();
      const eventId = await ctx.db.insert("calendarEvents", {
        businessId: o.businessId, type: "consultation", title: "Consultation", opportunityId, clientId: o.clientId, start: NOW, end: NOW + 3_600_000, anytime: false,
        assigneeIds: [salesUser], status: "upcoming", notes: "", repeat: "none", createdBy: user, createdAt: NOW, updatedAt: NOW,
      } as never);
      const areas = [area([photo], [sectionPhoto])];
      await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId, eventId, areas, updatedAt: NOW, updatedByName: "x" });
      return { eventId, photo, sectionPhoto, areas };
    };
    const own = await project(w.project);
    const otherId = await ctx.db.insert("opportunities", {
      businessId: w.qft, clientId: w.clientId, code: "TST-002", title: "Other turf", pipeline: "Sales", stage: "Onsite Consultation",
      requestedAt: NOW, owner: "Unassigned", searchText: "Other turf TST-002",
    });
    const other = await project(otherId);
    const grass = await ctx.db.insert("grassPrompts", {
      businessId: w.qft, name: "Pasadena", look: "", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x",
    });
    return { ...own, other, otherId, grass };
  });
  /** Inserts an AI picture the way aiPictures.save does. */
  const picture = (over: { opportunityId?: Id<"opportunities">; eventId?: Id<"calendarEvents">; areaId?: string; sectionId?: string; sourcePhotoId?: Id<"_storage">; createdAt?: number; grassName?: string; painted?: boolean } = {}) =>
    w.base.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob([JPEG], { type: "image/png" }));
      await ctx.db.insert("aiPictures", {
        businessId: w.qft, opportunityId: over.opportunityId ?? w.project, eventId: over.eventId ?? ids.eventId, areaId: over.areaId ?? "loc1",
        ...(over.sectionId ? { sectionId: over.sectionId } : {}), sourcePhotoId: over.sourcePhotoId ?? ids.photo, storageId, promptId: ids.grass,
        grassName: over.grassName ?? "Pasadena", model: "gemini-3.1-flash-image", painted: over.painted ?? false, createdAt: over.createdAt ?? NOW, createdByName: "x",
      });
      return storageId;
    });
  const visit = async () => {
    const tab = await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project });
    return tab!.visits.find((v) => v.id === ids.eventId)!;
  };
  return { ...w, ...ids, picture, visit };
}

describe("AI pictures on the Visit tab", () => {
  it("shows a picture under its area, and one made from an area A, B... photo under that section, newest first", async () => {
    const w = await world();
    const older = await w.picture({ createdAt: NOW, grassName: "Older" });
    const newer = await w.picture({ createdAt: NOW + 10, grassName: "Newer", painted: true });
    const onSection = await w.picture({ sectionId: "s1", sourcePhotoId: w.sectionPhoto, grassName: "Sect" });
    const v = await w.visit();
    const a = v.areas.find((x) => x.id === "loc1")!;
    expect(a.aiPictures.map((p) => p.grassName)).toEqual(["Newer", "Older"]);
    expect(a.aiPictures[0]).toMatchObject({ grassName: "Newer", painted: true, createdAt: NOW + 10, sourcePhotoId: w.photo });
    expect(typeof a.aiPictures[0].url).toBe("string");
    expect(typeof a.aiPictures[0].sourceUrl).toBe("string");
    expect(a.aiPictures.map((p) => p.id)).toEqual([expect.any(String), expect.any(String)]);
    expect(a.sections[0].aiPictures.map((p) => p.grassName)).toEqual(["Sect"]);
    // The real photos are unchanged.
    expect(a.photos.map((p) => p.id)).toEqual([w.photo]);
    expect(a.sections[0].photos.map((p) => p.id)).toEqual([w.sectionPhoto]);
    expect([older, newer, onSection]).toHaveLength(3);
  });

  it("a picture whose source photo was deleted still shows, with no source URL", async () => {
    const w = await world();
    await w.picture();
    await w.base.run((ctx) => ctx.storage.delete(w.photo));
    const a = (await w.visit()).areas[0];
    expect(a.aiPictures).toHaveLength(1);
    expect(a.aiPictures[0]).toMatchObject({ sourcePhotoId: w.photo, sourceUrl: null });
  });

  it("a picture whose area or section is gone from the visit is not shown", async () => {
    const w = await world();
    await w.picture({ areaId: "gone" });
    await w.picture({ sectionId: "gone" });
    await w.picture();
    const a = (await w.visit()).areas[0];
    expect(a.aiPictures).toHaveLength(1);
    expect(a.sections[0].aiPictures).toHaveLength(0);
  });

  it("another project's pictures, and another visit's, never appear", async () => {
    const w = await world();
    await w.picture({ opportunityId: w.otherId, eventId: w.other.eventId, sourcePhotoId: w.other.photo });
    // The same area id on another visit of this project is not this visit's.
    const secondEvent = await w.base.run(async (ctx) => {
      const e = (await ctx.db.get(w.eventId))!;
      const { _id, _creationTime, ...rest } = e;
      return ctx.db.insert("calendarEvents", { ...rest, start: NOW + 86_400_000, end: NOW + 86_400_000 + 3_600_000 } as never);
    });
    await w.picture({ eventId: secondEvent });
    expect((await w.visit()).areas[0].aiPictures).toHaveLength(0);
  });

  it("a visit save keeps AI pictures", async () => {
    const w = await world();
    await w.picture();
    await w.picture({ sectionId: "s1", sourcePhotoId: w.sectionPhoto });
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.eventId, areas: w.areas, now: NOW + 5 });
    const rows = await w.base.run((ctx) => ctx.db.query("aiPictures").collect());
    expect(rows).toHaveLength(2);
    // Saving the area with its photos dropped (and the files deleted, as a save does once nothing uses them) never touches the AI pictures made from them.
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.eventId, areas: [area([], [])], now: NOW + 6 });
    await w.base.run(async (ctx) => { await ctx.storage.delete(w.photo); });
    expect(await w.base.run((ctx) => ctx.db.query("aiPictures").collect())).toHaveLength(2);
    const a = (await w.visit()).areas[0];
    expect(a.aiPictures).toHaveLength(1);
    expect(a.aiPictures[0].sourceUrl).toBeNull();
    expect(a.sections[0].aiPictures).toHaveLength(1);
  });

  it("a quote line can carry an AI picture of the project, and it reads back like a visit photo", async () => {
    const w = await quoteWorld();
    const stored = await w.base.run(async (ctx) => {
      const event = (await ctx.db.query("calendarEvents").first())!;
      const grass = await ctx.db.insert("grassPrompts", { businessId: w.qft, name: "P", look: "", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x" });
      const file = await ctx.storage.store(new Blob([JPEG], { type: "image/png" }));
      await ctx.db.insert("aiPictures", {
        businessId: w.qft, opportunityId: w.project, eventId: event._id, areaId: "a", sourcePhotoId: file, storageId: file, promptId: grass,
        grassName: "P", model: "gemini-3.1-flash-image", painted: false, createdAt: NOW, createdByName: "x",
      });
      return file;
    });
    const line = { kind: "item" as const, name: "Turf", description: "", quantity: 1, unitPriceCents: 100, optional: false, selected: true, visitPhotoIds: [stored] };
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line] }) });
    const q = await w.sales.query(api.crm.quotes.get, { id: w.quoteId });
    expect(q!.lines[0].visitPhotos.map((p) => p.id)).toEqual([stored]);
  });

  /* The quote-line photo gap (2026-12-14, user: fix it): a line may only carry photos of its own project's visits or AI pictures, or photos it
     already had. Anything else is dropped on save, so another business's file can never reach a public quote page. */
  it("drops a photo that is not from the project on save", async () => {
    const w = await quoteWorld();
    const foreign = await w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/png" })));
    const line = { kind: "item" as const, name: "Turf", description: "", quantity: 1, unitPriceCents: 100, optional: false, selected: true, visitPhotoIds: [foreign] };
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line] }) });
    const q = await w.sales.query(api.crm.quotes.get, { id: w.quoteId });
    expect(q!.lines[0].visitPhotos).toEqual([]);
  });

  it("keeps a visit photo of the project and a photo the line already had", async () => {
    const w = await quoteWorld();
    const { visitPhoto, older } = await w.base.run(async (ctx) => {
      const visitPhoto = await ctx.storage.store(new Blob([JPEG], { type: "image/png" }));
      const older = await ctx.storage.store(new Blob([JPEG], { type: "image/png" }));
      const event = (await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).first())!;
      await ctx.db.insert("visitSheets", {
        businessId: w.qft, opportunityId: w.project, eventId: event._id, updatedAt: NOW, updatedByName: "x",
        areas: [{ id: "L1", label: "Front Yard", service: "Artificial Grass", installType: "", length: null, width: null, quantity: 1, notes: "", photoIds: [visitPhoto] }],
      });
      const line = (await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", w.quoteId)).first());
      if (line) await ctx.db.patch(line._id, { visitPhotoIds: [older] });
      else await ctx.db.insert("quoteLineItems", { quoteId: w.quoteId, position: 0, name: "Turf", description: "", quantity: 1, unitPriceCents: 100, optional: false, selected: true, kind: "item", visitPhotoIds: [older] });
      return { visitPhoto, older };
    });
    const lineId = await w.base.run(async (ctx) => (await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", w.quoteId)).first())!._id);
    const line = { id: lineId, kind: "item" as const, name: "Turf", description: "", quantity: 1, unitPriceCents: 100, optional: false, selected: true, visitPhotoIds: [visitPhoto, older] };
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line] }) });
    const q = await w.sales.query(api.crm.quotes.get, { id: w.quoteId });
    expect(q!.lines[0].visitPhotos.map((p) => p.id)).toEqual([visitPhoto, older]);
  });
});
