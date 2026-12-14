import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { productPhotoPath } from "../shared/productPhotos";
import { requireBusiness, requireModule } from "./lib/access";
import { DEFAULT_DAILY_LIMIT, DEFAULT_MODEL, MAX_GRASSES, STARTER_GRASSES, checkGrass, checkSettings, pictureDay } from "./lib/aiPictureRules";
import { businessZone } from "./settings";

/* AI grass pictures, settings side (Settings > AI pictures): the grass list with each grass's look and photo, and the model and daily
   limit. Any staff of the business can read; the Settings permission changes. Later tasks make the pictures with these. */

const MAX_PHOTO = 10 * 1024 * 1024;
/** A grass photo is registered right after it is uploaded: a file older than this is not a fresh upload. */
const FRESH_UPLOAD_MS = 60 * 60 * 1000;

/** Deletes a grass photo's file and its registration. A file without a registration (set before registering existed) is left alone. */
async function dropPhoto(ctx: MutationCtx, id: Id<"_storage">) {
  const reg = await ctx.db.query("grassPhotoUploads").withIndex("by_storage", (q) => q.eq("storageId", id)).first();
  if (reg === null) return;
  await ctx.db.delete(reg._id);
  await ctx.storage.delete(id);
}

/** Registers a grass photo right after the Settings page uploads it, so `save` takes it from this person for this business only. A file
 *  already in use (an AI picture, a painted copy, a grass photo) or not freshly uploaded is refused. */
export const registerGrassPhoto = mutation({
  args: { businessId: v.id("businesses"), storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "settings", "edit");
    const meta = await ctx.db.system.get("_storage", a.storageId);
    if (meta === null) throw new ConvexError("The photo was not uploaded. Try again.");
    if (!(meta.contentType ?? "").toLowerCase().startsWith("image/")) throw new ConvexError("The photo must be an image.");
    if (meta.size > MAX_PHOTO) throw new ConvexError("The photo can be at most 10 MB.");
    const now = Date.now();
    const inUse =
      (await ctx.db.query("grassPhotoUploads").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).first()) ??
      (await ctx.db.query("aiPaintedUploads").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).first()) ??
      (await ctx.db.query("aiPictures").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).first());
    if (inUse || now - meta._creationTime > FRESH_UPLOAD_MS) throw new ConvexError("That photo is already in use. Upload it again.");
    await ctx.db.insert("grassPhotoUploads", { storageId: a.storageId, userId: staff.userId, businessId: a.businessId, createdAt: now });
    return null;
  },
});

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    await requireBusiness(ctx, a.businessId);
    const rows = await ctx.db.query("grassPrompts").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).take(MAX_GRASSES + 1);
    return await Promise.all(rows.map(async (r) => ({ ...r, photoUrl: r.photoId ? await ctx.storage.getUrl(r.photoId) : (r.photoPath ?? null) })));
  },
});

/** Adds the starter grasses to a business's list the first time, and never again (deleting them all does not bring them back). */
export const ensureStarter = mutation({
  args: { businessId: v.id("businesses"), now: v.number() },
  handler: async (ctx, a) => {
    const staff = await requireBusiness(ctx, a.businessId);
    const row = await ctx.db.query("quoteDefaults").withIndex("by_business", (q) => q.eq("businessId", a.businessId)).first();
    if (row?.grassPromptsSeededAt !== undefined) return null;
    const last = await ctx.db.query("grassPrompts").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).order("desc").first();
    let position = last ? last.position + 1 : 0;
    for (const g of STARTER_GRASSES) {
      const photoPath = productPhotoPath(g.name);
      await ctx.db.insert("grassPrompts", { businessId: a.businessId, name: g.name, look: g.look, ...(photoPath ? { photoPath } : {}), active: true, position: position++, updatedAt: a.now, updatedByName: staff.name });
    }
    if (row) await ctx.db.patch(row._id, { grassPromptsSeededAt: a.now });
    else await ctx.db.insert("quoteDefaults", { businessId: a.businessId, grassPromptsSeededAt: a.now });
    return null;
  },
});

export const save = mutation({
  args: {
    businessId: v.id("businesses"),
    id: v.optional(v.id("grassPrompts")),
    name: v.string(),
    look: v.string(),
    /** A new photo (an uploaded image). Absent on an edit means the photo is unchanged. */
    photoId: v.optional(v.id("_storage")),
    /** On an edit, true clears the uploaded photo (and deletes its file) and the product photo path. */
    removePhoto: v.optional(v.boolean()),
    active: v.boolean(),
  },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "settings", "edit");
    const problem = checkGrass(a);
    if (problem) throw new ConvexError(problem);
    const fields = { name: a.name.trim(), look: a.look.trim(), active: a.active, updatedAt: Date.now(), updatedByName: staff.name };
    const row = a.id ? await ctx.db.get(a.id) : null;
    if (a.id && (!row || row.businessId !== a.businessId)) throw new ConvexError("That grass no longer exists.");
    const all = await ctx.db.query("grassPrompts").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).order("desc").take(MAX_GRASSES + 1);
    if (a.photoId && a.photoId !== row?.photoId) {
      // Only a photo this person uploaded and registered for this business (registerGrassPhoto), never any other file.
      const photoId = a.photoId;
      const reg = await ctx.db.query("grassPhotoUploads").withIndex("by_storage", (q) => q.eq("storageId", photoId)).first();
      if (reg === null || reg.userId !== staff.userId || reg.businessId !== a.businessId) throw new ConvexError("The photo was not uploaded here. Upload it again.");
      const meta = await ctx.db.system.get("_storage", photoId);
      if (!meta || !(meta.contentType ?? "").toLowerCase().startsWith("image/")) throw new ConvexError("The photo must be an image.");
      if (meta.size > MAX_PHOTO) throw new ConvexError("The photo can be at most 10 MB.");
      if (all.some((r) => r.photoId === a.photoId)) throw new ConvexError("That photo is already used by another grass.");
    }
    if (row) {
      const oldPhoto = row.photoId;
      const newPhoto = a.photoId ?? (a.removePhoto ? undefined : oldPhoto);
      // An uploaded photo takes the place of the product photo; removing clears both.
      const photoPath = newPhoto || a.removePhoto ? undefined : row.photoPath;
      await ctx.db.patch(row._id, { ...fields, photoId: newPhoto, photoPath });
      if (oldPhoto && oldPhoto !== newPhoto) await dropPhoto(ctx, oldPhoto);
      return row._id;
    }
    if (all.length >= MAX_GRASSES) throw new ConvexError(`The list can hold up to ${MAX_GRASSES} grasses.`);
    return await ctx.db.insert("grassPrompts", { businessId: a.businessId, ...fields, ...(a.photoId ? { photoId: a.photoId } : {}), position: all.length ? all[0].position + 1 : 0 });
  },
});

export const remove = mutation({
  args: { id: v.id("grassPrompts") },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (!row) return null;
    await requireModule(ctx, row.businessId, "settings", "edit");
    if (row.photoId) await dropPhoto(ctx, row.photoId);
    await ctx.db.delete(row._id);
    return null;
  },
});

/** The business's model and daily limit (defaults when never saved) and today's count. Whether AI is switched on is learnt from the
 *  first `make`, which answers "not switched on" without a key or credit. */
export const settings = query({
  /** `now`: the browser's clock, for today's count (a query does not read the clock). Without it the count is 0. */
  args: { businessId: v.id("businesses"), now: v.optional(v.number()) },
  handler: async (ctx, a) => {
    await requireBusiness(ctx, a.businessId);
    const b = await ctx.db.get(a.businessId);
    const day = a.now === undefined ? null : pictureDay(a.now, await businessZone(ctx));
    const row = day === null ? null : await ctx.db.query("aiPictureDays").withIndex("by_business_and_day", (q) => q.eq("businessId", a.businessId).eq("day", day)).unique();
    return { model: b?.aiPictures?.model ?? DEFAULT_MODEL, dailyLimit: b?.aiPictures?.dailyLimit ?? DEFAULT_DAILY_LIMIT, usedToday: row?.count ?? 0 };
  },
});

export const saveSettings = mutation({
  args: { businessId: v.id("businesses"), model: v.string(), dailyLimit: v.number() },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "settings", "edit");
    const problem = checkSettings(a);
    if (problem) throw new ConvexError(problem);
    await ctx.db.patch(a.businessId, { aiPictures: { model: a.model as typeof DEFAULT_MODEL, dailyLimit: a.dailyLimit } });
    return null;
  },
});
