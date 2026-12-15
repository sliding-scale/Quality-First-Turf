import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, internalQuery, mutation } from "../_generated/server";
import { isProductPhotoPath } from "../shared/productPhotos";
import { requireModule, requireVisitPhotos } from "./lib/access";
import { DEFAULT_DAILY_LIMIT, DEFAULT_MODEL, pictureDay, promptFor } from "./lib/aiPictureRules";
import { sheetPictures } from "./lib/sitePlanSheet";
import { allPhotoIds } from "./lib/visitData";
import { resolveVisits } from "./lib/visitSheets";
import { businessZone } from "./settings";

/* AI grass pictures, making side (D-221): a visit photo is sent to Google Gemini with a grass's photo and the prompt, and the answer is
   kept as an AI picture of that visit area. This file holds the checks, the day's count and the rows; the call itself is the Node action
   in aiPicturesNode.ts, which alone reads the key (GEMINI_API_KEY). Each picture is counted against the business's daily limit before the call and given back when it fails. */

export const TOO_LARGE = "This photo is too large for an AI picture.";
const NOT_USABLE = "That photo can't be used for an AI picture.";
const NO_GRASS = "That grass is not in the list any more. Pick another.";
const MB = 1024 * 1024;
/** A visit photo over this is refused before any call. */
const MAX_SOURCE = 15 * MB;
/** The photo, the painted copy and the grass photo together: base64 grows them by a third and Gemini takes about 20 MB inline. */
export const MAX_SENT = 12 * MB;
const MAX_PAINTED = 10 * MB;

export const makeArgs = {
  opportunityId: v.id("opportunities"),
  eventId: v.id("calendarEvents"),
  areaId: v.string(),
  sectionId: v.optional(v.string()),
  sourcePhotoId: v.id("_storage"),
  promptId: v.id("grassPrompts"),
  /** A copy of the photo with the part to change tinted magenta, uploaded and registered (registerPainted) for this picture. */
  paintedPhotoId: v.optional(v.id("_storage")),
};

export type Refusal = { ok: false; error: string };
export type Prepared = {
  ok: true;
  businessId: Id<"businesses">;
  model: string;
  prompt: string;
  grassName: string;
  grass: { storageId: Id<"_storage"> } | { path: string };
  createdByName: string;
  /** The bytes of the files already known: the photo, the painted copy and an uploaded grass photo. */
  sentBytes: number;
};

/** The checks before a picture is made: access to the project (throws), then the photo, the grass and the painted copy. */
export const prepare = internalQuery({
  args: makeArgs,
  handler: async (ctx, a): Promise<Prepared | Refusal> => {
    const o = await ctx.db.get(a.opportunityId);
    if (o === null) throw new ConvexError("That project no longer exists.");
    // Edit on the project's pipeline, or its assigned salesperson (D-226); an approved visit's photos can still be used.
    const staff = await requireVisitPhotos(ctx, o);
    const refuse = (error: string): Refusal => ({ ok: false, error });

    const visits = await resolveVisits(ctx, o);
    const visit = visits.find((r) => r.event._id === a.eventId);
    const location = visit?.areas.find((x) => x.id === a.areaId);
    if (!location) return refuse(NOT_USABLE);
    const photos = a.sectionId === undefined
      ? allPhotoIds(location)
      : [...(location.sections ?? []).find((s) => s.id === a.sectionId)?.photoIds ?? [], ...(location.sections?.length ? [] : a.sectionId === "A" ? location.photoIds : [])];
    if (!photos.includes(a.sourcePhotoId)) return refuse(NOT_USABLE);
    const source = await ctx.db.system.get("_storage", a.sourcePhotoId);
    if (source === null || !(source.contentType ?? "").toLowerCase().startsWith("image/")) return refuse(NOT_USABLE);

    const grass = await ctx.db.get(a.promptId);
    if (grass === null || grass.businessId !== o.businessId || !grass.active) return refuse(NO_GRASS);
    const grassPhoto = grass.photoId ? { storageId: grass.photoId } : grass.photoPath && isProductPhotoPath(grass.photoPath) ? { path: grass.photoPath } : null;
    if (grassPhoto === null) return refuse("That grass has no photo yet. Add one in Settings > AI pictures.");

    let paintedSize = 0;
    if (a.paintedPhotoId !== undefined) {
      // Only a copy this person registered for this project right after uploading it (registerPainted).
      const own = await ctx.db.query("aiPaintedUploads").withIndex("by_storage", (q) => q.eq("storageId", a.paintedPhotoId!)).unique();
      if (own === null || own.userId !== staff.userId || own.opportunityId !== o._id) return refuse(NOT_USABLE);
      const painted = await ctx.db.system.get("_storage", a.paintedPhotoId);
      if (painted === null || !(painted.contentType ?? "").toLowerCase().startsWith("image/") || painted.size > MAX_PAINTED) return refuse(NOT_USABLE);
      paintedSize = painted.size;
    }
    // A product photo's size is known only once it is fetched; the action adds it then.
    const grassSize = grass.photoId ? ((await ctx.db.system.get("_storage", grass.photoId))?.size ?? 0) : 0;
    if (source.size > MAX_SOURCE || source.size + paintedSize + grassSize > MAX_SENT) return refuse(TOO_LARGE);

    const b = await ctx.db.get(o.businessId);
    return {
      ok: true, businessId: o.businessId, model: b?.aiPictures?.model ?? DEFAULT_MODEL, prompt: promptFor(grass.name, grass.look, a.paintedPhotoId !== undefined),
      grassName: grass.name, grass: grassPhoto, createdByName: staff.name, sentBytes: source.size + paintedSize + grassSize,
    };
  },
});

/** Registers a painted copy right after it is uploaded, so `make` accepts it from this person for this project only. Same rights as making (D-226). */
export const registerPainted = mutation({
  args: { opportunityId: v.id("opportunities"), storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.opportunityId);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireVisitPhotos(ctx, o);
    const meta = await ctx.db.system.get("_storage", a.storageId);
    if (meta === null) throw new ConvexError("The painted photo was not uploaded. Try again.");
    if (!(meta.contentType ?? "").toLowerCase().startsWith("image/")) throw new ConvexError("The painted photo must be an image.");
    if (meta.size > MAX_PAINTED) throw new ConvexError("The painted photo can be at most 10 MB.");
    if (await ctx.db.query("aiPaintedUploads").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).first()) throw new ConvexError("That painted photo is already in use.");
    await ctx.db.insert("aiPaintedUploads", { storageId: a.storageId, userId: staff.userId, opportunityId: o._id, createdAt: Date.now() });
    return null;
  },
});

/** Counts one picture against today's limit, or says the day is used up. Runs before Gemini is called, so two at once cannot both pass. */
export const reserve = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a): Promise<{ ok: true; day: string } | { ok: false }> => {
    const b = await ctx.db.get(a.businessId);
    const limit = b?.aiPictures?.dailyLimit ?? DEFAULT_DAILY_LIMIT;
    const day = pictureDay(Date.now(), await businessZone(ctx));
    const row = await ctx.db.query("aiPictureDays").withIndex("by_business_and_day", (q) => q.eq("businessId", a.businessId).eq("day", day)).unique();
    if ((row?.count ?? 0) >= limit) return { ok: false };
    if (row) await ctx.db.patch(row._id, { count: row.count + 1 });
    else await ctx.db.insert("aiPictureDays", { businessId: a.businessId, day, count: 1 });
    return { ok: true, day };
  },
});

/** Gives back a picture counted by `reserve` that was not made. */
export const release = internalMutation({
  args: { businessId: v.id("businesses"), day: v.string() },
  handler: async (ctx, a) => {
    const row = await ctx.db.query("aiPictureDays").withIndex("by_business_and_day", (q) => q.eq("businessId", a.businessId).eq("day", a.day)).unique();
    if (row && row.count > 0) await ctx.db.patch(row._id, { count: row.count - 1 });
    return null;
  },
});

export const save = internalMutation({
  args: {
    businessId: v.id("businesses"), opportunityId: v.id("opportunities"), eventId: v.id("calendarEvents"), areaId: v.string(), sectionId: v.optional(v.string()),
    sourcePhotoId: v.id("_storage"), storageId: v.id("_storage"), promptId: v.id("grassPrompts"), grassName: v.string(), model: v.string(), painted: v.boolean(),
    createdByName: v.string(),
  },
  handler: async (ctx, a) => {
    if ((await ctx.db.get(a.opportunityId)) === null) throw new ConvexError("That project no longer exists.");
    return await ctx.db.insert("aiPictures", { ...a, createdAt: Date.now() });
  },
});

/** Deletes an AI picture and its stored image. The visit photo it was made from stays. */
export const remove = mutation({
  args: { id: v.id("aiPictures") },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (row === null) return null;
    const o = await ctx.db.get(row.opportunityId);
    if (o) await requireVisitPhotos(ctx, o);
    else await requireModule(ctx, row.businessId, "pipelineSales", "edit");
    await ctx.storage.delete(row.storageId);
    // A sheet choice of this picture goes with it, so its area shows its newest picture again (D-233).
    for (const c of await ctx.db.query("sitePlanSheetPictures").withIndex("by_picture", (q) => q.eq("pictureId", row._id)).take(50)) await ctx.db.delete(c._id);
    await ctx.db.delete(row._id);
    return null;
  },
});

/** "Show on sheet" (D-233): the AI picture a plan area's sheet page shows, one per area; choosing another replaces it, and turning it off
 *  goes back to the area's newest picture. Same rights as making AI pictures (D-226). Only a picture of this project whose area is drawn on
 *  its site plan can be chosen. */
export const showOnSheet = mutation({
  args: { id: v.id("opportunities"), pictureId: v.id("aiPictures"), on: v.boolean() },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.id);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireVisitPhotos(ctx, o);
    const row = await ctx.db.get(a.pictureId);
    if (row === null) throw new ConvexError("That AI picture no longer exists.");
    if (row.opportunityId !== o._id || row.businessId !== o.businessId) throw new ConvexError("That AI picture is not one of this project's.");
    const plan = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
    const { shapeOf } = await sheetPictures(ctx, o, await resolveVisits(ctx, o), plan?.shapes ?? []);
    const shape = shapeOf(row);
    if (shape === null) throw new ConvexError("This picture's area is not drawn on the site plan.");
    const now = await ctx.db.query("sitePlanSheetPictures").withIndex("by_opportunity_and_shape", (q) => q.eq("opportunityId", o._id).eq("planShapeId", shape)).first();
    if (a.on) {
      const choice = { pictureId: row._id, chosenAt: Date.now(), chosenByName: staff.name };
      if (now) await ctx.db.patch(now._id, choice);
      else await ctx.db.insert("sitePlanSheetPictures", { businessId: o.businessId, opportunityId: o._id, planShapeId: shape, ...choice });
    } else if (now && now.pictureId === row._id) {
      await ctx.db.delete(now._id);
    }
    return null;
  },
});
