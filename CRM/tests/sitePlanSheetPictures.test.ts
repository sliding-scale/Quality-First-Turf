/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { NOW, seeded } from "./pipelineSeed";

/* The sheet's area pages and their AI picture (D-233): "Show on sheet" chooses one per plan area, the newest is shown otherwise, deleting the
   chosen one falls back to the newest, the rights are those of making AI pictures, and another project's picture never shows. */

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const P = { lat: 33.68, lng: -117.82 };
const sq = (dx = 0) => [
  { lat: P.lat - 0.0001, lng: P.lng + dx - 0.0001 }, { lat: P.lat - 0.0001, lng: P.lng + dx + 0.0001 },
  { lat: P.lat + 0.0001, lng: P.lng + dx + 0.0001 }, { lat: P.lat + 0.0001, lng: P.lng + dx - 0.0001 },
];
const section = (id: string, planShapeId?: string, size: number | null = null) => ({ id, name: "", length: null, width: null, size, photoIds: [], ...(planShapeId ? { planShapeId } : {}) });

async function world() {
  const w = await seeded();
  const ids = await w.base.run(async (ctx) => {
    const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
    const project = async (opportunityId: Id<"opportunities">, code: string) => {
      const o = (await ctx.db.get(opportunityId))!;
      const planId = await ctx.db.insert("sitePlans", {
        businessId: o.businessId, opportunityId, address: "12 Orange St", center: P, zoom: 20, locatedBy: "manual", shareToken: `${code}-token-0123456789-0123456789-0123456789`,
        shapes: [
          { id: "a1", kind: "area", service: "Artificial Grass", location: "Front Yard", points: sq(), closed: true },
          { id: "a2", kind: "area", service: "Artificial Grass", location: "Front Yard", points: sq(0.01), closed: true },
          { id: "a3", kind: "area", points: sq(0.02), closed: true },
        ],
        updatedAt: 1, updatedBy: by,
      });
      const eventId = await ctx.db.insert("calendarEvents", {
        businessId: o.businessId, type: "consultation", title: "Consultation", opportunityId, clientId: o.clientId, start: NOW, end: NOW + 3_600_000, anytime: false,
        assigneeIds: [by], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: NOW, updatedAt: NOW,
      } as never);
      await ctx.db.insert("visitSheets", {
        businessId: o.businessId, opportunityId, eventId, updatedAt: NOW, updatedByName: "x",
        areas: [
          { id: "L1", label: "Front Yard", service: "Artificial Grass", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [], sections: [section("s1", "a1", 692), section("s2", "a2"), section("s3")] },
        ],
      });
      return { eventId, planId };
    };
    const own = await project(w.project, "own");
    const otherId = await ctx.db.insert("opportunities", {
      businessId: w.qft, clientId: w.clientId, code: "TST-002", title: "Other turf", pipeline: "Sales", stage: "Onsite Consultation",
      requestedAt: NOW, owner: "Unassigned", searchText: "Other turf TST-002",
    });
    const other = await project(otherId, "other");
    const grass = await ctx.db.insert("grassPrompts", {
      businessId: w.qft, name: "Pasadena", look: "", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x",
    });
    const source = await ctx.storage.store(new Blob([PNG], { type: "image/jpeg" }));
    return { ...own, other, otherId, grass, source };
  });
  /** Inserts an AI picture the way aiPictures.save does. */
  const picture = (sectionId: string | undefined, createdAt: number, grassName: string, over: { opportunityId?: Id<"opportunities">; eventId?: Id<"calendarEvents"> } = {}) =>
    w.base.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob([PNG], { type: "image/png" }));
      return ctx.db.insert("aiPictures", {
        businessId: w.qft, opportunityId: over.opportunityId ?? w.project, eventId: over.eventId ?? ids.eventId, areaId: "L1", ...(sectionId ? { sectionId } : {}),
        sourcePhotoId: ids.source, storageId, promptId: ids.grass, grassName, model: "gemini-3.1-flash-image", painted: false, createdAt, createdByName: "x",
      });
    });
  const sheet = async () => (await w.sales.query(api.crm.sitePlan.sheet, { id: w.project }))!;
  const areaPage = async (id: string) => (await sheet()).pages.find((p) => p.kind === "area" && p.areaIds?.[0] === id);
  const show = (pictureId: Id<"aiPictures">, on = true, who = w.sales, project = w.project) => who.mutation(api.crm.aiPictures.showOnSheet, { id: project, pictureId, on });
  const flags = async () => {
    const data = (await w.sales.query(api.crm.sitePlan.pictures, { id: w.project }))!;
    return Object.fromEntries(data.areas.flatMap((a) => a.sections.flatMap((s) => s.aiPictures.map((p) => [p.grassName, p.sheet ?? null]))));
  };
  return { ...w, ...ids, picture, sheet, areaPage, show, flags };
}

describe("area pages on the sheet (D-233)", () => {
  it("one page per area with a service, after the other pages, with measured or drawn square feet", async () => {
    const w = await world();
    const pages = (await w.sheet()).pages;
    expect(pages.map((p) => [p.kind, p.title])).toEqual([["overview", "SITE PLAN"], ["area", "FRONT YARD A"], ["area", "FRONT YARD B"]]);
    expect(pages[1].area).toMatchObject({ id: "a1", letter: "A", location: "Front Yard", service: "Artificial Grass", size: 692, drawn: false, picture: null });
    expect(pages[2].area).toMatchObject({ id: "a2", letter: "B", drawn: true });
    expect(pages[2].area!.size).toBeGreaterThan(4000);
  });

  it("shows the newest AI picture of the area when none is chosen", async () => {
    const w = await world();
    await w.picture("s1", NOW, "Older");
    await w.picture("s1", NOW + 10, "Newer");
    await w.picture("s3", NOW + 20, "Not on the plan");
    await w.picture(undefined, NOW + 30, "Location's own");
    expect((await w.areaPage("a1"))!.area!.picture).toMatchObject({ grassName: "Newer", url: expect.any(String) });
    expect((await w.areaPage("a2"))!.area!.picture).toBeNull();
    expect(await w.flags()).toEqual({ Older: null, Newer: "newest", "Not on the plan": null });
  });

  it("Show on sheet picks one picture per area, choosing another replaces it, and turning it off goes back to the newest", async () => {
    const w = await world();
    const older = await w.picture("s1", NOW, "Older");
    const middle = await w.picture("s1", NOW + 5, "Middle");
    await w.picture("s1", NOW + 10, "Newer");
    await w.show(older);
    expect((await w.areaPage("a1"))!.area!.picture!.grassName).toBe("Older");
    expect(await w.flags()).toEqual({ Older: "chosen", Middle: null, Newer: null });
    await w.show(middle);
    expect((await w.areaPage("a1"))!.area!.picture!.grassName).toBe("Middle");
    expect(await w.base.run((ctx) => ctx.db.query("sitePlanSheetPictures").collect())).toHaveLength(1);
    // Turning off a picture that is not the chosen one changes nothing.
    await w.show(older, false);
    expect((await w.areaPage("a1"))!.area!.picture!.grassName).toBe("Middle");
    await w.show(middle, false);
    expect((await w.areaPage("a1"))!.area!.picture!.grassName).toBe("Newer");
    expect(await w.base.run((ctx) => ctx.db.query("sitePlanSheetPictures").collect())).toHaveLength(0);
  });

  it("deleting the chosen picture falls back to the newest", async () => {
    const w = await world();
    const older = await w.picture("s1", NOW, "Older");
    await w.picture("s1", NOW + 10, "Newer");
    await w.show(older);
    await w.sales.mutation(api.crm.aiPictures.remove, { id: older });
    expect((await w.areaPage("a1"))!.area!.picture!.grassName).toBe("Newer");
    expect(await w.base.run((ctx) => ctx.db.query("sitePlanSheetPictures").collect())).toHaveLength(0);
  });

  it("a picture whose area is not drawn on the plan cannot be chosen", async () => {
    const w = await world();
    const off = await w.picture("s3", NOW, "Off");
    const own = await w.picture(undefined, NOW, "Own");
    await expect(w.show(off)).rejects.toThrow(/not drawn on the site plan/);
    await expect(w.show(own)).rejects.toThrow(/not drawn on the site plan/);
  });

  it("only people who may make AI pictures can choose; another business is refused", async () => {
    const w = await world();
    const p = await w.picture("s1", NOW, "P");
    await expect(w.show(p, true, w.installer)).rejects.toThrow();
    await expect(w.show(p, true, w.outsider)).rejects.toThrow();
    expect(await w.base.run((ctx) => ctx.db.query("sitePlanSheetPictures").collect())).toHaveLength(0);
  });

  it("another project's picture is refused, and never shows on this project's sheet or customer page", async () => {
    const w = await world();
    const theirs = await w.picture("s1", NOW + 50, "Theirs", { opportunityId: w.otherId, eventId: w.other.eventId });
    await expect(w.show(theirs)).rejects.toThrow(/not one of this project's/);
    // Even a choice row pointing at it (written by hand) is ignored.
    await w.base.run((ctx) => ctx.db.insert("sitePlanSheetPictures", { businessId: w.qft, opportunityId: w.project, planShapeId: "a1", pictureId: theirs, chosenAt: NOW, chosenByName: "x" }));
    expect((await w.areaPage("a1"))!.area!.picture).toBeNull();
    const customer = await w.base.query(api.crm.clientSitePlan.get, { token: "own-token-0123456789-0123456789-0123456789" });
    expect(customer!.sheet.pages.find((p) => p.area?.id === "a1")!.area!.picture).toBeNull();
  });

  it("the customer's page shows the area pages with the picture", async () => {
    const w = await world();
    await w.picture("s1", NOW, "Pasadena");
    const customer = await w.base.query(api.crm.clientSitePlan.get, { token: "own-token-0123456789-0123456789-0123456789" });
    const page = customer!.sheet.pages.find((p) => p.area?.id === "a1")!;
    expect(page.area!.picture).toMatchObject({ grassName: "Pasadena", url: expect.any(String) });
  });

  it("an approved visit keeps the areas it was approved with: a picture of an area it never had has no page picture", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      const s = (await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).first())!;
      await ctx.db.patch(s._id, { approvedAt: NOW, completedAt: NOW, areas: [{ ...s.areas[0], sections: [section("s1", "a1", 692)] }] });
    });
    await w.picture("s1", NOW, "On A");
    await w.picture("a2", NOW, "Never on it");
    expect((await w.areaPage("a1"))!.area!.picture!.grassName).toBe("On A");
    expect((await w.areaPage("a2"))!.area!.picture).toBeNull();
  });
});
