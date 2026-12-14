/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MAX_PHOTOS } from "../../convex/crm/lib/visitData";
import { signedInAs } from "./helpers";
import { NOW, seeded } from "./pipelineSeed";

/* D-226: the project's assigned salesperson adds photos and makes AI pictures on their project in every pipeline, even where their role only
   views it; on an approved, locked visit, photos can still be added (addPhotos) and AI pictures made, while the rest of the worksheet stays
   locked. Gemini is always stubbed. */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const OUT = "fake-png-bytes";
const imageAnswer = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: btoa(OUT) } }] } }] }));

function network() {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    const u = String(url);
    if (u.startsWith("https://launchpad.qualityfirstturf.com/")) return new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
    calls.push(u);
    return imageAnswer();
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const areas = (photo: Id<"_storage">, sectionPhoto: Id<"_storage">) => [{
  id: "loc1", label: "Front yard", service: "Artificial Grass", installType: "Deluxe", product: "Pasadena", length: null, width: null, quantity: 200, notes: "Gate on the left", photoIds: [photo],
  sections: [{ id: "s1", name: "", length: 10, width: 20, size: 200, photoIds: [sectionPhoto] }],
}];

/** A project in Construction (Sales only views that pipeline) whose salesperson is Sam Sales, with an approved consultation. */
async function world() {
  process.env.GEMINI_API_KEY = "test-key";
  const w = await seeded();
  const otherSales = await signedInAs(w.base, { key: "sales-3", roles: ["sales"], businessIds: [w.qft], name: "Sue Sales" });
  const ids = await w.base.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const sam = users.find((u) => u.name === "Sam Sales")!._id;
    await ctx.db.patch(w.project, { pipeline: "Construction", stage: "Ready to Start", salespersonId: sam });
    const store = (type = "image/jpeg") => ctx.storage.store(new Blob([JPEG], { type }));
    const photo = await store();
    const sectionPhoto = await store();
    const o = (await ctx.db.get(w.project))!;
    const eventId = await ctx.db.insert("calendarEvents", {
      businessId: o.businessId, type: "consultation", title: "Consultation", opportunityId: o._id, clientId: o.clientId, start: NOW, end: NOW + 3_600_000, anytime: false,
      assigneeIds: [sam], status: "completed", notes: "", repeat: "none", createdBy: sam, createdAt: NOW, updatedAt: NOW,
    } as never);
    const sheetAreas = areas(photo, sectionPhoto);
    const siteAnswers = [{ service: "Artificial Grass", question: "Pets?", value: "Yes" }];
    await ctx.db.insert("visitSheets", {
      businessId: o.businessId, opportunityId: o._id, eventId, areas: sheetAreas, siteAnswers, addOns: [{ question: "Artificial Grass add-on", name: "Weed barrier", quantity: 1 }],
      completedAt: NOW, completedByName: "Sam Sales", approvedAt: NOW, approvedByName: "Olga Office", updatedAt: NOW, updatedByName: "x",
    } as never);
    await ctx.db.insert("visitSheetSaves", { businessId: o.businessId, opportunityId: o._id, eventId, what: "approved", areas: sheetAreas, savedAt: NOW, savedByName: "x" });
    const grass = await ctx.db.insert("grassPrompts", {
      businessId: w.qft, name: "Pasadena", look: "", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x",
    });
    return { sam, eventId, photo, sectionPhoto, grass };
  });
  const make = (who: typeof w.sales, over: Record<string, unknown> = {}) =>
    who.action(api.crm.aiPicturesNode.make, { opportunityId: w.project, eventId: ids.eventId, areaId: "loc1", sourcePhotoId: ids.photo, promptId: ids.grass, ...over } as never);
  const upload = (type = "image/jpeg") => w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type })));
  const addPhotos = async (who: typeof w.sales, over: Record<string, unknown> = {}) =>
    who.mutation(api.crm.opportunityVisit.addPhotos, { id: w.project, eventId: ids.eventId, areaId: "loc1", sectionId: "s1", photoIds: [await upload()], now: NOW + 100, ...over } as never);
  const sheet = () => w.base.run(async (ctx) => (await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).collect()).find((s) => s.eventId === ids.eventId)!);
  const visitAs = async (who: typeof w.sales) => (await who.query(api.crm.opportunityVisit.tab, { id: w.project }))!;
  return { ...w, ...ids, otherSales, make, upload, addPhotos, sheet, visitAs };
}

describe("who may add photos and make AI pictures (D-226)", () => {
  it("the assigned salesperson, who only views Construction, can make an AI picture, register a painted copy and add photos", async () => {
    const w = await world();
    network();
    expect((await w.make(w.sales)).ok).toBe(true);
    const painted = await w.upload("image/png");
    await w.sales.mutation(api.crm.aiPictures.registerPainted, { opportunityId: w.project, storageId: painted });
    await w.addPhotos(w.sales);
    const data = await w.visitAs(w.sales);
    expect(data.canEdit).toBe(false);
    expect(data.canAddPhotos).toBe(true);
    expect(data.visits[0].canSave).toBe(false);
    expect(data.visits[0].canAddPhotos).toBe(true);
  });

  it("another salesperson cannot, though they can view the project", async () => {
    const w = await world();
    const calls = network();
    await expect(w.make(w.otherSales)).rejects.toThrow();
    await expect(w.addPhotos(w.otherSales)).rejects.toThrow();
    await expect(w.otherSales.mutation(api.crm.aiPictures.registerPainted, { opportunityId: w.project, storageId: await w.upload("image/png") })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    const data = await w.visitAs(w.otherSales);
    expect(data.canAddPhotos).toBe(false);
    expect(data.visits[0].canAddPhotos).toBe(false);
  });

  it("an Admin and someone who edits the pipeline (the PM in Construction) can; an installer not on the project cannot", async () => {
    const w = await world();
    network();
    expect((await w.make(w.admin)).ok).toBe(true);
    expect((await w.make(w.pm)).ok).toBe(true);
    await w.addPhotos(w.admin);
    await w.addPhotos(w.pm, { now: NOW + 200 });
    await expect(w.make(w.installer)).rejects.toThrow();
    await expect(w.addPhotos(w.installer)).rejects.toThrow();
  });

  it("the assigned salesperson can delete an AI picture of their project; another salesperson cannot", async () => {
    const w = await world();
    network();
    const r = await w.make(w.admin);
    if (!r.ok) throw new Error("not ok");
    await expect(w.otherSales.mutation(api.crm.aiPictures.remove, { id: r.id })).rejects.toThrow();
    await w.sales.mutation(api.crm.aiPictures.remove, { id: r.id });
    expect(await w.base.run((ctx) => ctx.db.query("aiPictures").collect())).toHaveLength(0);
  });
});

describe("addPhotos on an approved visit (D-226)", () => {
  it("appends to the area, leaves everything else as it was, and still locks the worksheet", async () => {
    const w = await world();
    const before = await w.sheet();
    const added = await w.upload();
    await w.addPhotos(w.sales, { photoIds: [added] });
    const after = await w.sheet();
    expect(after.areas[0].sections![0].photoIds).toEqual([w.sectionPhoto, added]);
    expect(after.areas[0].photoIds).toEqual([w.photo]);
    // Nothing but the photo changed: services, sizes, notes, add-ons, answers, approval.
    const strip = (a: typeof before.areas) => a.map((x) => ({ ...x, sections: x.sections?.map((s) => ({ ...s, photoIds: [] })) }));
    expect(strip(after.areas)).toEqual(strip(before.areas));
    expect(after.addOns).toEqual(before.addOns);
    expect(after.siteAnswers).toEqual(before.siteAnswers);
    expect(after.approvedAt).toBe(before.approvedAt);
    expect(after.completedAt).toBe(before.completedAt);
    // Location level (no section).
    const own = await w.upload();
    await w.addPhotos(w.sales, { sectionId: undefined, photoIds: [own] });
    expect((await w.sheet()).areas[0].photoIds).toEqual([w.photo, own]);
    // The worksheet itself is still locked.
    await expect(w.admin.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: w.eventId, areas: after.areas, now: NOW + 500 })).rejects.toThrow(/approved/);
  });

  it("is tracked like a save, so drafts made before it are seen as stale, and logged on the project", async () => {
    const w = await world();
    const before = (await w.visitAs(w.admin)).visits[0].saveCount;
    await w.addPhotos(w.sales);
    const v = (await w.visitAs(w.admin)).visits[0];
    expect(v.saveCount).toBe(before + 1);
    const saves = await w.admin.query(api.crm.opportunityVisit.saves, { id: w.project, eventId: w.eventId });
    expect(saves[0].what).toBe("photos");
    expect(saves[0].areas[0].sections[0].photos).toHaveLength(2);
    const log = await w.base.run((ctx) => ctx.db.query("activities").collect());
    expect(log.some((x) => x.opportunityId === w.project && /photo/i.test(x.title))).toBe(true);
  });

  it("enforces the photo limit per location or area", async () => {
    const w = await world();
    const many = [];
    for (let i = 0; i < MAX_PHOTOS; i++) many.push(await w.upload());
    await expect(w.addPhotos(w.sales, { photoIds: many })).rejects.toThrow(new RegExp(`${MAX_PHOTOS} photos`));
    await w.addPhotos(w.sales, { photoIds: many.slice(0, MAX_PHOTOS - 1) });
    expect((await w.sheet()).areas[0].sections![0].photoIds).toHaveLength(MAX_PHOTOS);
    await expect(w.addPhotos(w.sales)).rejects.toThrow(new RegExp(`${MAX_PHOTOS} photos`));
  });

  it("refuses a file that is not an image, one that is gone, and an area that is not on the visit", async () => {
    const w = await world();
    await expect(w.addPhotos(w.sales, { photoIds: [await w.upload("text/plain")] })).rejects.toThrow(/image/);
    const gone = await w.upload();
    await w.base.run((ctx) => ctx.storage.delete(gone));
    await expect(w.addPhotos(w.sales, { photoIds: [gone] })).rejects.toThrow(/uploaded/);
    await expect(w.addPhotos(w.sales, { areaId: "nope" })).rejects.toThrow();
    await expect(w.addPhotos(w.sales, { sectionId: "nope" })).rejects.toThrow();
    // A photo already on another project's visit is not this one's to add.
    expect((await w.sheet()).areas[0].sections![0].photoIds).toEqual([w.sectionPhoto]);
  });

  it("a visit never saved gets its sheet from what it shows, with the photo added", async () => {
    const w = await world();
    const followUp = await w.base.run(async (ctx) => {
      const e = (await ctx.db.get(w.eventId))!;
      const { _id, _creationTime, ...rest } = e;
      return ctx.db.insert("calendarEvents", { ...rest, type: "visit", title: "Follow-up visit 1: Test turf", status: "upcoming", start: NOW + 86_400_000, end: NOW + 90_000_000 } as never);
    });
    const added = await w.upload();
    await w.sales.mutation(api.crm.opportunityVisit.addPhotos, { id: w.project, eventId: followUp, areaId: "loc1", sectionId: "s1", photoIds: [added], now: NOW + 100 });
    const rows = await w.base.run((ctx) => ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).collect());
    const made = rows.find((s) => s.eventId === followUp)!;
    expect(made.areas[0].sections![0].photoIds).toEqual([w.sectionPhoto, added]);
    expect(made.approvedAt).toBeUndefined();
    expect(made.completedAt).toBeUndefined();
    // The approved consultation is untouched.
    expect((await w.sheet()).areas[0].sections![0].photoIds).toEqual([w.sectionPhoto]);
  });
});

describe("earlier AI pictures are kept when new ones are made (D-226 check of D-221)", () => {
  it("two pictures of the same photo and area are both kept, with their files, and both show, newest first", async () => {
    const w = await world();
    network();
    const first = await w.make(w.sales);
    const second = await w.make(w.sales);
    if (!first.ok || !second.ok) throw new Error("not ok");
    expect(first.id).not.toBe(second.id);
    const rows = await w.base.run((ctx) => ctx.db.query("aiPictures").collect());
    expect(rows).toHaveLength(2);
    const files = await w.base.run(async (ctx) => Promise.all(rows.map(async (r) => (await ctx.storage.get(r.storageId)) !== null)));
    expect(files).toEqual([true, true]);
    const shown = (await w.visitAs(w.sales)).visits[0].areas[0].aiPictures.map((p) => p.id);
    expect(shown).toEqual([second.id, first.id]);
  });
});
