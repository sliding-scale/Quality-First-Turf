import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { mayAddVisitPhotos, requireModule, requireProject, requireStaff, requireVisitPhotos } from "./lib/access";
import { logActivity } from "./lib/activity";
import { notifyVisitReady } from "./lib/mentionNotify";
import { draftFromVisit } from "./lib/draftFromVisit";
import { mirrorChanged } from "./lib/mirror";
import { checkAddOns } from "./lib/visitAddOns";
import { allows, pipelineModule } from "./lib/permissions";
import { locationRenames, renamePlan, toPlanArea, withPlanAreas, type PlanArea } from "./lib/sitePlanLink";
import { allPhotoIds, checkVisit, MAX_NOTES, MAX_PHOTOS, sectionsOf, visitRowOf, withSectionTotals, type VisitAreaInput } from "./lib/visitData";
import { siteAnswerValidator, visitSectionValidator } from "../schema";
import { checkSiteAnswers, siteAnswersFor } from "./lib/siteServices";
import { ADD_SERVICE_REFUSAL, APPROVED_LOCK, APPROVE_REFUSAL, LOST_VISIT, NOT_COMPLETED, addedServices, isWorksheetVisit, mayAddService, mayApproveVisit, saveRefusal } from "./lib/visitRights";
import { isApprovedVisit, projectVisits, resolveVisits, startingAreas } from "./lib/visitSheets";

/* The Visit tab (D-114, redone in D-133): every visit of a project (the consultation and the follow-up visits on the Schedule) has its own
   work areas and photos, kept in `visitSheets`. A visit not saved yet shows what the visit before it holds. The project's own visit row
   (`opportunityVisits`) keeps the notes and a copy of the areas the quote and the takeoff read: the latest saved visit's. The forms' rows
   are read here and never changed. */

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/** Saves that only added or took off photos (D-226, D-230). */
const PHOTO_ONLY = new Set(["photos", "photoRemoved"]);
/** Autosaves by the same person within this long of their last save are one entry (D-237). */
const AUTOSAVE_MERGE_MS = 15 * 60 * 1000;

const areaV = v.object({
  id: v.string(), label: v.string(), service: v.string(), installType: v.string(), product: v.optional(v.string()),
  length: v.union(v.number(), v.null()), width: v.union(v.number(), v.null()), quantity: v.union(v.number(), v.null()),
  notes: v.string(), photoIds: v.array(v.id("_storage")), sections: v.optional(v.array(visitSectionValidator)),
});

/** An AI picture (D-221) as the Visit tab shows it. `sourceUrl` is null once the visit photo it was made from was taken out of the visit. */
/** `sheet` (D-233, Site plan tab only): the picture its plan area's sheet page shows, chosen with "Show on sheet" or as the newest. */
type AiPictureOut = { id: Id<"aiPictures">; url: string; grassName: string; painted: boolean; createdAt: number; sourcePhotoId: Id<"_storage">; sourceUrl: string | null; sheet?: "chosen" | "newest" };

/** The AI pictures of a project, newest first: one bounded read for the whole visit, not one per area. Another business's rows never show. */
export async function aiPicturesOf(ctx: QueryCtx, o: Doc<"opportunities">) {
  const rows = await ctx.db.query("aiPictures").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).order("desc").take(500);
  return rows.filter((r) => r.businessId === o.businessId);
}

export async function withPhotoUrls(
  ctx: QueryCtx, areas: VisitAreaInput[], urls: Map<Id<"_storage">, string | null>, pictures: Doc<"aiPictures">[] = [], sheet: Map<string, "chosen" | "newest"> = new Map(),
) {
  const out = [];
  const urlOf = async (pid: Id<"_storage">) => {
    if (!urls.has(pid)) urls.set(pid, await ctx.storage.getUrl(pid));
    return urls.get(pid) ?? null;
  };
  const photosOf = async (ids: Id<"_storage">[]) => {
    const photos: { id: Id<"_storage">; url: string }[] = [];
    for (const pid of ids.slice(0, 20)) {
      const url = await urlOf(pid);
      if (url) photos.push({ id: pid, url });
    }
    return photos;
  };
  // A picture shows under its location (or its area A, B...); one whose location or area is no longer in the visit has nowhere to show.
  // An area that moved to another location (on the site plan, D-234) is found by its own id, so its pictures go with it.
  const here = new Set(areas.flatMap((a) => [`${a.id}|`, ...(a.sections ?? []).map((s) => `${a.id}|${s.id}`)]));
  const aiOf = async (areaId: string, sectionId: string | undefined) => {
    const shown: AiPictureOut[] = [];
    const mine = (x: Doc<"aiPictures">) => x.sectionId === sectionId && (x.areaId === areaId || (sectionId !== undefined && !here.has(`${x.areaId}|${x.sectionId}`)));
    for (const r of pictures.filter(mine)) {
      const url = await urlOf(r.storageId);
      const onSheet = sheet.get(r._id);
      if (url) shown.push({ id: r._id, url, grassName: r.grassName, painted: r.painted, createdAt: r.createdAt, sourcePhotoId: r.sourcePhotoId, sourceUrl: await urlOf(r.sourcePhotoId), ...(onSheet ? { sheet: onSheet } : {}) });
    }
    return shown;
  };
  for (const a of areas) {
    const sections = [];
    for (const s of sectionsOf(a)) sections.push({ id: s.id, name: s.name, length: s.length, width: s.width, size: s.size, photos: await photosOf(s.photoIds), aiPictures: await aiOf(a.id, s.id), ...(s.planShapeId ? { planShapeId: s.planShapeId } : {}) });
    out.push({
      id: a.id, label: a.label, service: a.service, installType: a.installType, product: a.product ?? "", length: a.length, width: a.width, quantity: a.quantity, notes: a.notes,
      photos: await photosOf(a.photoIds), aiPictures: await aiOf(a.id, undefined), sections,
    });
  }
  return out;
}

/** Everything the Visit tab shows: where the property is, the notes, and each visit with its work areas, oldest first. The address is the one
 *  the customer form gave when the project came from it, otherwise the client's. */
export const tab = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) return null;
    await requireProject(ctx, o, pipelineModule(o.pipeline), "view");
    const staff = await requireStaff(ctx);
    const [client, form, row] = await Promise.all([ctx.db.get(o.clientId), o.sourceProjectId ? ctx.db.get(o.sourceProjectId) : null, visitRowOf(ctx, o._id)]);
    const from = form?.street1 ? form : client;
    const urls = new Map<Id<"_storage">, string | null>();
    const visits = [];
    const pictures = await aiPicturesOf(ctx, o);
    const resolved = await resolveVisits(ctx, o);
    // The site plan's areas join every visit that can still be edited; a saved visit keeps them, and an approved one never changes (D-173).
    const plan = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
    const planAreas: PlanArea[] = (plan?.shapes ?? []).filter((s) => s.kind === "area").map(toPlanArea);
    const editsPipeline = allows(staff.levels[pipelineModule(o.pipeline)], "edit");
    // Adding photos and making AI pictures: the pipeline's editors and the project's salesperson, also on an approved visit (D-226).
    const photosAllowed = mayAddVisitPhotos(staff, o);
    const approver = editsPipeline && mayApproveVisit(staff.roles) && allows(staff.levels.quotes, "edit");
    const saved = await ctx.db.query("visitSheetSaves").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).take(1000);
    const quotes = allows(staff.levels.quotes, "view") ? await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", o._id)).take(50) : [];
    for (const r of resolved) {
      const e = r.event;
      const canSave = editsPipeline && saveRefusal(staff, e, o, r.sheet) === null;
      const done = r.sheet?.completedAt !== undefined;
      const approved = r.sheet?.approvedAt !== undefined;
      visits.push({
        id: e._id, type: e.type as "consultation" | "visit", title: e.title, start: e.start, end: e.end, anytime: e.anytime, status: e.status, bookingNotes: e.notes,
        assigneeIds: e.assigneeIds, offline: e.offline ?? false, saved: r.sheet !== null, completedAt: r.sheet?.completedAt ?? null,
        name: e.visitName ?? null, addOns: r.addOns, siteAnswers: r.siteAnswers, email: e.confirmEmail?.start === e.start ? { status: e.confirmEmail.status, detail: e.confirmEmail.detail } : null,
        areas: await withPhotoUrls(ctx, r.sheet?.approvedAt === undefined && e.status !== "lost" ? withPlanAreas(r.areas, planAreas) : r.areas, urls, pictures.filter((p) => p.eventId === e._id)), byWorksheet: isWorksheetVisit(e, o),
        completedByName: r.sheet?.completedByName ?? null, approvedAt: r.sheet?.approvedAt ?? null, approvedByName: r.sheet?.approvedByName ?? null,
        canSave, canAddService: canSave && mayAddService(staff.userId, staff.roles, e, o),
        removedServices: addedServices(r.areas, saved.filter((s) => s.eventId === e._id).flatMap((s) => s.areas)),
        canApprove: approver && done && !approved && e.status !== "lost",
        quote: quotes.filter((q) => q.visitEventId === e._id && q.status !== "Archived").map((q) => ({ id: q._id, number: q.number }))[0] ?? null,
        saveCount: saved.filter((s) => s.eventId === e._id).length,
        /** The saves that changed the worksheet itself, not only its photos (D-230): a draft kept in the browser is made on this. */
        editCount: saved.filter((s) => s.eventId === e._id && !PHOTO_ONLY.has(s.what)).length,
        canAddPhotos: photosAllowed && e.status !== "lost",
      });
    }
    return {
      address: from ? [from.street1, from.city, [from.state, from.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "",
      notes: row?.notes ?? form?.notes ?? "",
      canEdit: editsPipeline,
      /** May make and delete AI pictures and add photos (D-226). */
      canAddPhotos: photosAllowed,
      canBook: allows(staff.levels.schedule, "edit"),
      products: form?.products ?? [],
      /** What the customer form asked and got, so Add a service opens it filled in (D-181). Null for a project made without it. */
      request: form ? { services: form.services, products: form.products, answers: form.answers, notes: form.notes, measurements: form.measurements } : null,
      /** The site plan's areas, so a worksheet with unsaved edits still takes the ones drawn since (D-234). */
      planAreas,
      visits,
    };
  },
});

/** Every save of one visit, newest first, as it was then (D-165). */
export const saves = query({
  args: { id: v.id("opportunities"), eventId: v.id("calendarEvents") },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) return [];
    await requireProject(ctx, o, pipelineModule(o.pipeline), "view");
    const rows = await ctx.db.query("visitSheetSaves").withIndex("by_event", (q) => q.eq("eventId", a.eventId)).order("desc").take(50);
    const urls = new Map<Id<"_storage">, string | null>();
    const out = [];
    for (const s of rows.filter((r) => r.opportunityId === o._id)) {
      out.push({ id: s._id, what: s.what, savedAt: s.savedAt, savedByName: s.savedByName, addOns: s.addOns ?? [], areas: await withPhotoUrls(ctx, s.areas, urls) });
    }
    return out;
  },
});

/** Addresses for photos uploaded to a visit that was not saved yet, so a draft kept in the browser shows them again after a reload (follows
 *  D-225). Null for a file that is gone. Only for people who can see the project; at most 40 at a time. */
export const photoUrls = query({
  args: { id: v.id("opportunities"), ids: v.array(v.id("_storage")) },
  handler: async (ctx, a) => {
    if (a.ids.length > 40) throw new ConvexError("At most 40 photos at a time.");
    const o = await ctx.db.get(a.id);
    if (o === null) return [];
    await requireProject(ctx, o, pipelineModule(o.pipeline), "view");
    const out: { id: Id<"_storage">; url: string | null }[] = [];
    for (const pid of a.ids) out.push({ id: pid, url: await ctx.storage.getUrl(pid) });
    return out;
  },
});

/** The photos of the project that something still uses: any visit's, any earlier save's, the project's own copy, the customer form's, and quote lines'. */
async function photosInUse(ctx: QueryCtx, o: Doc<"opportunities">) {
  const used = new Set<Id<"_storage">>();
  const add = (areas: { photoIds: Id<"_storage">[]; sections?: { photoIds: Id<"_storage">[] }[] }[]) => { for (const a of areas) for (const pid of allPhotoIds(a)) used.add(pid); };
  for (const s of await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).take(100)) add(s.areas);
  for (const s of await ctx.db.query("visitSheetSaves").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).take(1000)) add(s.areas);
  const row = await visitRowOf(ctx, o._id);
  if (row) add(row.areas);
  const projectId = o.sourceProjectId;
  // The forms' own work areas have sections of another shape, with no photos; only their photos count.
  if (projectId) add((await ctx.db.query("workAreas").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(100)).map((w) => ({ photoIds: w.photoIds })));
  for (const quote of await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", o._id)).take(50)) {
    for (const line of await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quote._id)).take(200)) {
      for (const pid of line.visitPhotoIds ?? []) used.add(pid);
    }
  }
  return used;
}

/** Saves one visit's work areas and photos (D-165). The first save completes the visit (on the Schedule too) and tells the office it is
 *  waiting; later saves are corrections. `approve`, for the office and Admins on a completed visit, also drafts that visit's quote (which it
 *  returns) and locks the visit. */
export const saveSheet = mutation({
  args: {
    id: v.id("opportunities"), eventId: v.id("calendarEvents"), areas: v.array(areaV), approve: v.optional(v.boolean()), now: v.number(),
    /** Sent by older screens; a first save completes the visit whatever this says, unless it is an autosave. */
    complete: v.optional(v.boolean()),
    /** The Visit tab saving itself (D-237): it never completes the visit (Complete visit does), and saves by the same person close together
     *  are one entry in Previous saves and one Activity line. */
    auto: v.optional(v.boolean()),
    /** Left out: the visit keeps the add-ons it shows. */
    addOns: v.optional(v.array(v.object({ question: v.string(), name: v.string(), quantity: v.number() }))),
    /** The customer form's answers for services added on site (D-181). Left out: the visit keeps the ones it has. */
    siteAnswers: v.optional(v.array(siteAnswerValidator)),
  },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireProject(ctx, o, pipelineModule(o.pipeline), "edit");
    const before = await resolveVisits(ctx, o);
    const at = before.findIndex((r) => r.event._id === a.eventId);
    if (at < 0) throw new ConvexError("That visit is no longer on the Schedule. Reload the page.");
    const { event, sheet } = before[at];
    const approve = a.approve === true;
    const quoter = approve ? await requireModule(ctx, o.businessId, "quotes", "edit") : null;
    if (sheet?.approvedAt !== undefined) throw new ConvexError(APPROVED_LOCK);
    if (approve) {
      if (!mayApproveVisit(staff.roles)) throw new ConvexError(APPROVE_REFUSAL);
      if (sheet?.completedAt === undefined || event.status === "lost") throw new ConvexError(NOT_COMPLETED);
    } else {
      const refused = saveRefusal(staff, event, o, sheet);
      if (refused) throw new ConvexError(refused);
    }
    // Adding a service on site is for the salesperson and Admins, and logged (D-172); the office may still correct the services already there.
    // One this visit had in an earlier save may be put back.
    const earlierSaves = await ctx.db.query("visitSheetSaves").withIndex("by_event", (q) => q.eq("eventId", event._id)).take(200);
    const added = addedServices([...before[at].areas, ...earlierSaves.flatMap((s) => s.areas)], a.areas);
    if (added.length > 0 && !mayAddService(staff.userId, staff.roles, event, o)) throw new ConvexError(ADD_SERVICE_REFUSAL);
    const auto = a.auto === true && !approve;
    const first = sheet?.completedAt === undefined && !auto;
    // The site plan follows the worksheet (D-234): a location renamed here takes its plan areas with it, and the plan's areas are saved into
    // the worksheet, so what is stored (and approved) always holds them, even when the screen saving it had not caught up with the plan yet.
    const plan = event.status === "lost" ? null : await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
    let incoming: VisitAreaInput[] = a.areas;
    if (plan) {
      const renames = locationRenames(before[at].areas, a.areas);
      const planAreas = renamePlan(plan.shapes.filter((s) => s.kind === "area").map(toPlanArea), renames);
      if (renames.size > 0) {
        const moved = new Map(planAreas.map((p) => [p.id, p.location]));
        await ctx.db.patch(plan._id, { shapes: plan.shapes.map((s) => (s.kind === "area" && moved.has(s.id) && moved.get(s.id) !== (s.location ?? "") ? { ...s, location: moved.get(s.id) } : s)) });
      }
      incoming = withPlanAreas(a.areas, planAreas);
    }
    // A service taken off the visit takes its answers with it.
    const siteAnswers = siteAnswersFor(a.siteAnswers ?? before[at].siteAnswers, incoming);
    const problem = checkVisit({ notes: "", areas: incoming }) ?? (a.addOns ? checkAddOns(a.addOns) : null) ?? checkSiteAnswers(siteAnswers);
    if (problem) throw new ConvexError(problem);
    // A location with areas A, B, C stores their total as its quantity, so the quote, the takeoff and the work package read it as before (D-172).
    const areas = incoming.map((x) => withSectionTotals({ ...x, label: x.label.trim() }));
    for (const area of areas) {
      for (const pid of allPhotoIds(area)) {
        const meta = await ctx.db.system.get("_storage", pid);
        if (meta === null) throw new ConvexError("A photo was not uploaded. Try again.");
        if (!(meta.contentType ?? "").toLowerCase().startsWith("image/")) throw new ConvexError("A photo has to be an image.");
        if (meta.size > MAX_PHOTO_BYTES) throw new ConvexError("A photo can be at most 15 MB.");
      }
    }

    const stamp = { updatedAt: a.now, updatedByName: staff.name };
    // Earlier visits that were never saved keep what they showed, so they do not change when the project's copy does.
    for (const earlier of before.slice(0, at)) {
      if (earlier.sheet === null) await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId: o._id, eventId: earlier.event._id, areas: earlier.areas, addOns: earlier.addOns, siteAnswers: earlier.siteAnswers, ...stamp });
    }
    const row = await visitRowOf(ctx, o._id);
    const dropped = [...(sheet?.areas ?? []), ...(row?.areas ?? [])].flatMap(allPhotoIds);
    const done = {
      ...(first ? { completedAt: a.now, completedByName: staff.name } : {}),
      ...(approve ? { approvedAt: a.now, approvedByName: staff.name } : {}),
    };
    const addOns = a.addOns ?? before[at].addOns;
    if (sheet) await ctx.db.patch(sheet._id, { areas, addOns, siteAnswers, ...stamp, ...done });
    else await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId: o._id, eventId: event._id, areas, addOns, siteAnswers, ...stamp, ...done });
    // An autosave right after this person's last save (D-237) updates that entry instead of adding one per pause in typing.
    const last = auto ? await ctx.db.query("visitSheetSaves").withIndex("by_event", (q) => q.eq("eventId", event._id)).order("desc").first() : null;
    const merged = last !== null && last.what === "saved" && last.savedByName === staff.name && a.now - last.savedAt < AUTOSAVE_MERGE_MS && a.now >= last.savedAt;
    if (merged) await ctx.db.patch(last._id, { areas, addOns, siteAnswers, savedAt: a.now });
    else {
      await ctx.db.insert("visitSheetSaves", {
        businessId: o.businessId, opportunityId: o._id, eventId: event._id, what: approve ? "approved" : first ? "completed" : "saved",
        areas, addOns, siteAnswers, savedAt: a.now, savedByName: staff.name,
      });
    }

    // The project's copy (what the takeoff reads) follows the latest saved visit.
    if (!before.slice(at + 1).some((r) => r.sheet !== null)) {
      const notes = row?.notes ?? (o.sourceProjectId ? ((await ctx.db.get(o.sourceProjectId))?.notes ?? "") : "");
      const fields = { areas, addOns, siteAnswers, notes: notes.slice(0, MAX_NOTES), ...stamp, ...(first ? { visitedAt: a.now } : {}) };
      if (row) await ctx.db.patch(row._id, fields);
      else await ctx.db.insert("opportunityVisits", { businessId: o.businessId, opportunityId: o._id, ...fields });
    } else if (row && first) {
      await ctx.db.patch(row._id, { visitedAt: a.now });
    }
    // An autosave of a visit not done yet leaves it as it is on the Schedule (D-237).
    if (event.status !== "completed" && !(auto && sheet?.completedAt === undefined)) await ctx.db.patch(event._id, { status: "completed", updatedAt: a.now });
    if (first) await notifyVisitReady(ctx, { project: o, visit: event.visitName ?? (event.type === "consultation" ? "The consultation" : event.title.split(":")[0]), staff, now: a.now });

    // A photo taken out of the visit is deleted once nothing else uses it.
    if (dropped.length > 0) {
      const used = await photosInUse(ctx, o);
      for (const pid of new Set(dropped)) if (!used.has(pid)) await ctx.storage.delete(pid);
    }
    if (!merged) await logActivity(ctx, {
      businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, staff,
      title: approve ? "Site visit approved for a quote" : first ? "Site visit completed" : "Site visit saved",
      detail: `${event.title} · ${areas.length} location${areas.length === 1 ? "" : "s"}`,
    });
    for (const service of added) {
      await logActivity(ctx, { businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, staff, title: `Service added on site: ${service}`, detail: event.title });
    }
    // Drafted last, so the lines are worked out from the areas just saved.
    return quoter ? await draftFromVisit(ctx, (await ctx.db.get(o._id))!, quoter, a.now, { event, areas, addOns, siteAnswers }) : null;
  },
});

/** Adds photos (already uploaded with noteFiles.generateUploadUrl) to one location, or one of its areas A, B, C, of a visit, straight away
 *  (D-226). For the pipeline's editors and the project's salesperson, also on an approved, locked visit: only the photos change, never the
 *  services, sizes, notes, add-ons or answers. A visit never saved gets its sheet from what it shows. Recorded as a save ("photos"), so a
 *  draft kept in a browser from before it is seen as made on an older save. */
export const addPhotos = mutation({
  args: { id: v.id("opportunities"), eventId: v.id("calendarEvents"), areaId: v.string(), sectionId: v.optional(v.string()), photoIds: v.array(v.id("_storage")), now: v.number() },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireVisitPhotos(ctx, o);
    const photoIds = [...new Set(a.photoIds)];
    if (photoIds.length === 0) throw new ConvexError("Pick at least one photo.");
    const visits = await resolveVisits(ctx, o);
    const r = visits.find((x) => x.event._id === a.eventId);
    if (!r) throw new ConvexError("That visit is no longer on the Schedule. Reload the page.");
    if (r.event.status === "lost") throw new ConvexError(LOST_VISIT);
    const approved = r.sheet?.approvedAt !== undefined;
    let areas = r.sheet?.areas ?? r.areas;
    const findTarget = (list: VisitAreaInput[]) => {
      const loc = list.find((x) => x.id === a.areaId);
      if (!loc) return null;
      if (a.sectionId === undefined) return loc;
      const section = (loc.sections ?? []).find((x) => x.id === a.sectionId);
      // A location saved before it had areas shows a single area A; its photos are the location's own.
      if (section) return section;
      return (loc.sections ?? []).length === 0 && a.sectionId === "A" ? loc : null;
    };
    if (findTarget(areas) === null && !approved) {
      // An area the site plan added to an open visit is on the Visit tab before the visit is saved with it.
      const plan = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
      const planAreas: PlanArea[] = (plan?.shapes ?? []).filter((x) => x.kind === "area").map(toPlanArea);
      const withPlan = withPlanAreas(areas, planAreas);
      if (findTarget(withPlan) !== null) areas = withPlan;
    }
    // Worked on a copy, so the stored areas are only replaced once every check has passed.
    areas = JSON.parse(JSON.stringify(areas)) as VisitAreaInput[];
    const target = findTarget(areas);
    if (target === null) throw new ConvexError("That location or area is no longer on this visit. Reload the page.");
    const fresh = photoIds.filter((pid) => !target.photoIds.includes(pid));
    if (target.photoIds.length + fresh.length > MAX_PHOTOS) throw new ConvexError(`${a.sectionId === undefined ? "A location" : "An area"} can have up to ${MAX_PHOTOS} photos.`);
    for (const pid of fresh) {
      const meta = await ctx.db.system.get("_storage", pid);
      if (meta === null) throw new ConvexError("A photo was not uploaded. Try again.");
      if (!(meta.contentType ?? "").toLowerCase().startsWith("image/")) throw new ConvexError("A photo has to be an image.");
      if (meta.size > MAX_PHOTO_BYTES) throw new ConvexError("A photo can be at most 15 MB.");
    }
    target.photoIds.push(...fresh);

    const stamp = { updatedAt: a.now, updatedByName: staff.name };
    const oldAreas = r.sheet?.areas ?? null;
    if (r.sheet) await ctx.db.patch(r.sheet._id, { areas, ...stamp });
    else await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId: o._id, eventId: r.event._id, areas, addOns: r.addOns, siteAnswers: r.siteAnswers, ...stamp });
    await ctx.db.insert("visitSheetSaves", {
      businessId: o.businessId, opportunityId: o._id, eventId: r.event._id, what: "photos",
      areas, addOns: r.addOns, siteAnswers: r.siteAnswers, savedAt: a.now, savedByName: staff.name,
    });
    // The project's copy follows the latest saved visit; it takes the photos only where it still holds exactly this visit's areas.
    const row = await visitRowOf(ctx, o._id);
    if (row && oldAreas && JSON.stringify(row.areas) === JSON.stringify(oldAreas)) await ctx.db.patch(row._id, { areas, ...stamp });
    const where = [r.event.visitName ?? r.event.title, areas.find((x) => x.id === a.areaId)?.label].filter(Boolean).join(" · ");
    await logActivity(ctx, {
      businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, staff,
      title: `${fresh.length} photo${fresh.length === 1 ? "" : "s"} added to the site visit`, detail: where,
    });
    return null;
  },
});

/** The location, or its area A, B, C, a photo is added to or taken off. A location saved before it had areas shows a single area A, whose
 *  photos are the location's own. Null when it is not on the visit. */
function photoPlace(list: VisitAreaInput[], areaId: string, sectionId: string | undefined): { photoIds: Id<"_storage">[] } | null {
  const loc = list.find((x) => x.id === areaId);
  if (!loc) return null;
  if (sectionId === undefined) return loc;
  const section = (loc.sections ?? []).find((x) => x.id === sectionId);
  if (section) return section;
  return (loc.sections ?? []).length === 0 && sectionId === "A" ? loc : null;
}

/** Takes one photo off a location, or one of its areas A, B, C, of a visit, straight away (D-230: from the Site plan tab, with no Save). The
 *  same people and visits as addPhotos: also an approved visit, never a lost one. Only the photo changes. Recorded as a save ("photoRemoved")
 *  and logged in Activity. The stored file is deleted only once nothing else uses it: another visit or an earlier save, the project's own
 *  copy, a quote line, or an AI picture made from it. */
export const removePhoto = mutation({
  args: { id: v.id("opportunities"), eventId: v.id("calendarEvents"), areaId: v.string(), sectionId: v.optional(v.string()), photoId: v.id("_storage"), now: v.number() },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireVisitPhotos(ctx, o);
    const visits = await resolveVisits(ctx, o);
    const r = visits.find((x) => x.event._id === a.eventId);
    if (!r) throw new ConvexError("That visit is no longer on the Schedule. Reload the page.");
    if (r.event.status === "lost") throw new ConvexError(LOST_VISIT);
    // Worked on a copy, so the stored areas are only replaced once every check has passed.
    const areas = JSON.parse(JSON.stringify(r.sheet?.areas ?? r.areas)) as VisitAreaInput[];
    const target = photoPlace(areas, a.areaId, a.sectionId);
    if (target === null || !target.photoIds.includes(a.photoId)) throw new ConvexError("That photo is no longer on this area. Reload the page.");
    target.photoIds = target.photoIds.filter((pid) => pid !== a.photoId);

    const stamp = { updatedAt: a.now, updatedByName: staff.name };
    const oldAreas = r.sheet?.areas ?? null;
    if (r.sheet) await ctx.db.patch(r.sheet._id, { areas, ...stamp });
    else await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId: o._id, eventId: r.event._id, areas, addOns: r.addOns, siteAnswers: r.siteAnswers, ...stamp });
    await ctx.db.insert("visitSheetSaves", {
      businessId: o.businessId, opportunityId: o._id, eventId: r.event._id, what: "photoRemoved",
      areas, addOns: r.addOns, siteAnswers: r.siteAnswers, savedAt: a.now, savedByName: staff.name,
    });
    // The project's copy follows the latest saved visit, as in addPhotos.
    const row = await visitRowOf(ctx, o._id);
    if (row && oldAreas && JSON.stringify(row.areas) === JSON.stringify(oldAreas)) await ctx.db.patch(row._id, { areas, ...stamp });

    const used = await photosInUse(ctx, o);
    const madeFrom = await ctx.db.query("aiPictures").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).take(500);
    if (!used.has(a.photoId) && !madeFrom.some((p) => p.sourcePhotoId === a.photoId)) await ctx.storage.delete(a.photoId);
    const where = [r.event.visitName ?? r.event.title, areas.find((x) => x.id === a.areaId)?.label].filter(Boolean).join(" · ");
    await logActivity(ctx, { businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, staff, title: "Photo removed from the site visit", detail: where });
    return null;
  },
});

/** Names a visit (user, 2026-11-29). The Schedule item is retitled "<name>: <project>", so the calendar and Zoho follow. */
export const rename = mutation({
  args: { id: v.id("opportunities"), eventId: v.id("calendarEvents"), name: v.string() },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) throw new ConvexError("That project no longer exists.");
    await requireProject(ctx, o, pipelineModule(o.pipeline), "edit");
    const event = (await projectVisits(ctx, o._id)).find((e) => e._id === a.eventId);
    if (!event) throw new ConvexError("That visit is no longer on the Schedule. Reload the page.");
    if (await isApprovedVisit(ctx, event)) throw new ConvexError(APPROVED_LOCK);
    const name = a.name.trim();
    if (name.length < 1 || name.length > 60) throw new ConvexError("A visit name needs 1 to 60 characters.");
    await ctx.db.patch(a.eventId, { visitName: name, title: `${name}: ${o.title}`, updatedAt: Date.now() });
    await mirrorChanged(ctx, "event", a.eventId);
    return null;
  },
});

/** The visit notes (gate codes, access, pets): one set for the property, beside the visits. */
export const saveNotes = mutation({
  args: { id: v.id("opportunities"), notes: v.string(), now: v.number() },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireProject(ctx, o, pipelineModule(o.pipeline), "edit");
    if (a.notes.length > MAX_NOTES) throw new ConvexError("The visit notes are too long.");
    const row = await visitRowOf(ctx, o._id);
    const fields = { notes: a.notes, updatedAt: a.now, updatedByName: staff.name };
    // A new row carries the starting areas along, or saving notes alone would hide the customer form's work areas.
    if (row) await ctx.db.patch(row._id, fields);
    else await ctx.db.insert("opportunityVisits", { businessId: o.businessId, opportunityId: o._id, areas: await startingAreas(ctx, o), ...fields });
    return null;
  },
});
