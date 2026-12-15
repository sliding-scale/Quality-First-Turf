/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { signedInAs } from "./helpers";
import { NOW, seeded } from "./pipelineSeed";

/* D-230: photos and AI pictures are taken on the Site plan tab. `sitePlan.pictures` gives the tab the visit it writes to (the open visit,
   else the latest), with each location and area A, B, C, its photos and AI pictures, the plan's areas joined as on the Visit tab;
   `opportunityVisit.removePhoto` takes a photo off one place without the Visit tab's Save. The photos stay stored on the visit worksheet. */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const P = { lat: 33.68, lng: -117.82 };
const at = (dx: number, dy: number) => ({ lat: P.lat + dy * 0.00001, lng: P.lng + dx * 0.00001 });
const square = [at(0, 0), at(5, 0), at(5, 5), at(0, 5)];
const planArea = (id: string, service?: string, location?: string) => ({ id, kind: "area" as const, points: square, closed: true, ...(service ? { service } : {}), ...(location ? { location } : {}) });

/** A project whose salesperson is Sam Sales, with a consultation (approved when `approved`) holding Front Yard (area s1, with a photo and
 *  an AI picture) and Patio (pavers, not on the plan), and a site plan with one area in Front Yard (pa1) and one with no location (pa2). */
async function world(opts: { approved?: boolean; pipeline?: "Sales" | "Construction" } = {}) {
  const w = await seeded();
  const otherSales = await signedInAs(w.base, { key: "sales-3", roles: ["sales"], businessIds: [w.qft], name: "Sue Sales" });
  const ids = await w.base.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const sam = users.find((u) => u.name === "Sam Sales")!._id;
    await ctx.db.patch(w.project, { salespersonId: sam, ...(opts.pipeline === "Construction" ? { pipeline: "Construction", stage: "Ready to Start" } : {}) });
    const store = () => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" }));
    const photo = await store();
    const ownPhoto = await store();
    const o = (await ctx.db.get(w.project))!;
    const eventId = await ctx.db.insert("calendarEvents", {
      businessId: o.businessId, type: "consultation", title: "Consultation", opportunityId: o._id, clientId: o.clientId, start: NOW, end: NOW + 3_600_000, anytime: false,
      assigneeIds: [sam], status: "completed", notes: "", repeat: "none", createdBy: sam, createdAt: NOW, updatedAt: NOW,
    } as never);
    const areas = [
      {
        id: "loc1", label: "Front Yard", service: "Artificial Grass", installType: "Deluxe", product: "Players Choice", length: null, width: null, quantity: 200, notes: "", photoIds: [ownPhoto],
        sections: [{ id: "s1", name: "", length: 10, width: 20, size: 200, photoIds: [photo] }],
      },
      {
        id: "loc2", label: "Patio", service: "Pavers", installType: "", product: "", length: null, width: null, quantity: 100, notes: "", photoIds: [],
        sections: [{ id: "s2", name: "", length: 10, width: 10, size: 100, photoIds: [] }],
      },
    ];
    await ctx.db.insert("visitSheets", {
      businessId: o.businessId, opportunityId: o._id, eventId, areas, addOns: [], siteAnswers: [], completedAt: NOW, completedByName: "Sam Sales",
      ...(opts.approved ? { approvedAt: NOW, approvedByName: "Olga Office" } : {}), updatedAt: NOW, updatedByName: "x",
    } as never);
    await ctx.db.insert("visitSheetSaves", { businessId: o.businessId, opportunityId: o._id, eventId, what: opts.approved ? "approved" : "completed", areas, savedAt: NOW, savedByName: "x" });
    await ctx.db.insert("sitePlans", {
      businessId: w.qft, opportunityId: o._id, address: "x", center: P, zoom: 20, locatedBy: "manual", updatedAt: 1, updatedBy: sam,
      shapes: [planArea("pa1", "Artificial Grass", "Front Yard"), planArea("pa2")],
    });
    const grass = await ctx.db.insert("grassPrompts", {
      businessId: w.qft, name: "Players Choice", look: "", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x",
    });
    const aiFile = await ctx.storage.store(new Blob([JPEG], { type: "image/png" }));
    const ai = await ctx.db.insert("aiPictures", {
      businessId: w.qft, opportunityId: o._id, eventId, areaId: "loc1", sectionId: "s1", sourcePhotoId: photo, storageId: aiFile, promptId: grass,
      grassName: "Players Choice", model: "gemini-3.1-flash-image", painted: false, createdAt: NOW, createdByName: "x",
    });
    return { sam, eventId, photo, ownPhoto, ai, aiFile };
  });
  const pictures = (who = w.sales) => who.query(api.crm.sitePlan.pictures, { id: w.project });
  const remove = (who: typeof w.sales, over: Record<string, unknown> = {}) =>
    who.mutation(api.crm.opportunityVisit.removePhoto, { id: w.project, eventId: ids.eventId, areaId: "loc1", sectionId: "s1", photoId: ids.photo, now: NOW + 100, ...over } as never);
  const sheet = () => w.base.run(async (ctx) => (await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).collect()).find((s) => s.eventId === ids.eventId)!);
  const upload = () => w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" })));
  const fileExists = (id: Id<"_storage">) => w.base.run(async (ctx) => (await ctx.storage.get(id)) !== null);
  return { ...w, ...ids, otherSales, pictures, remove, sheet, upload, fileExists };
}

describe("the Site plan tab's photos (sitePlan.pictures, D-230)", () => {
  it("gives the open visit with its locations and areas, the plan's areas joined, photos and AI pictures", async () => {
    const w = await world();
    const p = (await w.pictures())!;
    expect(p.eventId).toBe(w.eventId);
    expect(p.canAddPhotos).toBe(true);
    const front = p.areas.find((a) => a.id === "loc1")!;
    expect(front.label).toBe("Front Yard");
    expect(front.product).toBe("Players Choice");
    expect(front.photos.map((x) => x.id)).toEqual([w.ownPhoto]);
    expect(front.sections.map((s) => s.id)).toEqual(["s1", "pa1"]);
    expect(front.sections[0].photos.map((x) => x.id)).toEqual([w.photo]);
    expect(front.sections[0].photos[0].url).toBeTruthy();
    expect(front.sections[0].aiPictures.map((x) => x.id)).toEqual([w.ai]);
    expect(front.sections[0].aiPictures[0].grassName).toBe("Players Choice");
    expect(front.sections[1].planShapeId).toBe("pa1");
    expect(p.areas.find((a) => a.id === "loc2")!.sections[0].planShapeId).toBeUndefined();
  });

  it("gives the latest visit when every visit is approved; a plan area that joined none is not on it", async () => {
    const w = await world({ approved: true });
    const p = (await w.pictures())!;
    expect(p.eventId).toBe(w.eventId);
    expect(p.approved).toBe(true);
    expect(p.areas.flatMap((a) => a.sections).some((s) => s.planShapeId === "pa1")).toBe(false);
  });

  it("is null with no visit, and only for people who can see the project", async () => {
    const w = await world();
    await expect(w.outsider.query(api.crm.sitePlan.pictures, { id: w.project })).rejects.toThrow();
    await w.base.run(async (ctx) => {
      for (const s of await ctx.db.query("visitSheets").collect()) await ctx.db.delete(s._id);
      await ctx.db.delete(w.eventId);
    });
    expect(await w.pictures()).toBeNull();
  });

  it("says who may add photos: the assigned salesperson where their role only views, not another salesperson (D-226)", async () => {
    const w = await world({ approved: true, pipeline: "Construction" });
    expect((await w.pictures(w.sales))!.canAddPhotos).toBe(true);
    expect((await w.pictures(w.otherSales))!.canAddPhotos).toBe(false);
  });
});

describe("removing a photo from the Site plan tab (opportunityVisit.removePhoto, D-230)", () => {
  it("takes it off that area only, records a save and logs it, without counting as an edit of the worksheet", async () => {
    const w = await world();
    const before = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0];
    await w.remove(w.sales);
    const after = await w.sheet();
    expect(after.areas[0].sections![0].photoIds).toEqual([]);
    expect(after.areas[0].photoIds).toEqual([w.ownPhoto]);
    expect(after.areas[0].sections![0].length).toBe(10);
    const v = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0];
    expect(v.saveCount).toBe(before.saveCount + 1);
    // A draft kept in the browser is not made stale by a photo-only change.
    expect(v.editCount).toBe(before.editCount);
    const saves = await w.sales.query(api.crm.opportunityVisit.saves, { id: w.project, eventId: w.eventId });
    expect(saves[0].what).toBe("photoRemoved");
    const log = await w.base.run((ctx) => ctx.db.query("activities").collect());
    expect(log.some((x) => x.opportunityId === w.project && /photo removed/i.test(x.title))).toBe(true);
  });

  it("removes a location's own photo", async () => {
    const w = await world();
    await w.remove(w.sales, { sectionId: undefined, photoId: w.ownPhoto });
    expect((await w.sheet()).areas[0].photoIds).toEqual([]);
  });

  it("works on an approved visit for the assigned salesperson, and leaves the rest locked", async () => {
    const w = await world({ approved: true, pipeline: "Construction" });
    const before = await w.sheet();
    await w.remove(w.sales);
    const after = await w.sheet();
    expect(after.areas[0].sections![0].photoIds).toEqual([]);
    expect(after.approvedAt).toBe(before.approvedAt);
  });

  it("is refused to someone without photo rights, for a photo not on that area, and on a lost visit", async () => {
    const w = await world({ approved: true, pipeline: "Construction" });
    await expect(w.remove(w.otherSales)).rejects.toThrow();
    await expect(w.remove(w.sales, { photoId: w.ownPhoto })).rejects.toThrow(/no longer/);
    await expect(w.remove(w.sales, { areaId: "nope" })).rejects.toThrow();
    await w.base.run((ctx) => ctx.db.patch(w.eventId, { status: "lost" }));
    await expect(w.remove(w.sales)).rejects.toThrow();
  });

  it("keeps the file while something else uses it, and deletes it once nothing does", async () => {
    const w = await world();
    // The earlier save and the AI picture made from it still use the photo.
    await w.remove(w.sales);
    expect(await w.fileExists(w.photo)).toBe(true);
    // A photo on the sheet that no save, quote line or AI picture holds is deleted.
    const lone = await w.upload();
    await w.base.run(async (ctx) => {
      const s = (await ctx.db.query("visitSheets").collect())[0];
      await ctx.db.patch(s._id, { areas: s.areas.map((a) => (a.id === "loc2" ? { ...a, sections: a.sections!.map((x) => ({ ...x, photoIds: [lone] })) } : a)) });
    });
    await w.remove(w.sales, { areaId: "loc2", sectionId: "s2", photoId: lone });
    expect(await w.fileExists(lone)).toBe(false);
  });

  it("keeps a photo an AI picture was made from, even with no save holding it", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      for (const s of await ctx.db.query("visitSheetSaves").collect()) await ctx.db.delete(s._id);
    });
    await w.remove(w.sales);
    expect(await w.fileExists(w.photo)).toBe(true);
  });
});

describe("photo-only changes leave a draft's base alone (D-230)", () => {
  it("addPhotos does not count as an edit; saving the worksheet does", async () => {
    const w = await world();
    const edits = async () => (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0].editCount;
    const start = await edits();
    await w.sales.mutation(api.crm.opportunityVisit.addPhotos, { id: w.project, eventId: w.eventId, areaId: "loc1", sectionId: "s1", photoIds: [await w.upload()], now: NOW + 50 });
    expect(await edits()).toBe(start);
    const s = await w.sheet();
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.eventId, areas: s.areas as never, now: NOW + 60 });
    expect(await edits()).toBe(start + 1);
  });
});
