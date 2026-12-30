import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, mutation, query } from "../_generated/server";
import { requireBusiness, requireModule } from "./lib/access";
import { writeAssetUses } from "./lib/sitePlanAssetUses";
import { MAX_ASSETS, STARTER_ASSETS, checkAsset, vAssetKind, vAssetSymbol } from "./lib/sitePlanAssetStarter";

/* The site plan item list (Settings > Site plan items): the plants, lights and features a business places on its site plans. Any staff
   of the business can read it (the plan editor needs it); the Settings permission changes it. Inactive rows leave the plan editor's panel
   but stay on plans that use them. */

const MAX_PHOTO = 10 * 1024 * 1024;
/** How many use rows `remove` reads at most; past that it says "or more". */
const MAX_USE_COUNT = 1000;
/** Plans per backfill call: each plan document is large (the neighbourhood), so a page is kept small. */
const BACKFILL_BATCH = 25;

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    await requireBusiness(ctx, a.businessId);
    const rows = await ctx.db.query("sitePlanAssets").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).take(MAX_ASSETS + 1);
    return await Promise.all(rows.map(async (r) => ({ ...r, photoUrl: r.photoId ? await ctx.storage.getUrl(r.photoId) : null })));
  },
});

/** Adds the starter items to a business's list the first time, and never again (deleting them all does not bring them back). */
export const ensureStarter = mutation({
  args: { businessId: v.id("businesses"), now: v.number() },
  handler: async (ctx, a) => {
    const staff = await requireBusiness(ctx, a.businessId);
    const row = await ctx.db.query("quoteDefaults").withIndex("by_business", (q) => q.eq("businessId", a.businessId)).first();
    if (row?.sitePlanAssetsSeededAt !== undefined) return null;
    const last = await ctx.db.query("sitePlanAssets").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).order("desc").first();
    let position = last ? last.position + 1 : 0;
    for (const s of STARTER_ASSETS) {
      await ctx.db.insert("sitePlanAssets", { businessId: a.businessId, ...s, active: true, position: position++, updatedAt: a.now, updatedByName: staff.name });
    }
    if (row) await ctx.db.patch(row._id, { sitePlanAssetsSeededAt: a.now });
    else await ctx.db.insert("quoteDefaults", { businessId: a.businessId, sitePlanAssetsSeededAt: a.now });
    return null;
  },
});

export const save = mutation({
  args: {
    businessId: v.id("businesses"),
    id: v.optional(v.id("sitePlanAssets")),
    name: v.string(),
    botanical: v.string(),
    size: v.string(),
    kind: vAssetKind,
    symbol: vAssetSymbol,
    color: v.string(),
    spread: v.number(),
    /** A new photo (an uploaded image). Absent on an edit means the photo is unchanged. */
    photoId: v.optional(v.id("_storage")),
    /** On an edit, true clears the photo (and deletes its file). */
    removePhoto: v.optional(v.boolean()),
    active: v.boolean(),
    /** The category it is listed under (D-262). Absent on an edit: unchanged. */
    categoryId: v.optional(v.id("sitePlanCategories")),
  },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "settings", "edit");
    const problem = checkAsset(a);
    if (problem) throw new ConvexError(problem);
    if (a.categoryId) {
      const cat = await ctx.db.get(a.categoryId);
      if (!cat || cat.businessId !== a.businessId) throw new ConvexError("That category no longer exists. Pick another.");
    }
    const fields = {
      name: a.name.trim(), botanical: a.botanical.trim() || undefined, size: a.size.trim(), kind: a.kind, symbol: a.symbol, color: a.color,
      spread: a.spread, active: a.active, updatedAt: Date.now(), updatedByName: staff.name, ...(a.categoryId ? { categoryId: a.categoryId } : {}),
    };
    const row = a.id ? await ctx.db.get(a.id) : null;
    if (a.id && (!row || row.businessId !== a.businessId)) throw new ConvexError("That item no longer exists.");
    const all = await ctx.db.query("sitePlanAssets").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).order("desc").take(MAX_ASSETS + 1);
    if (a.photoId && a.photoId !== row?.photoId) {
      const meta = await ctx.db.system.get(a.photoId);
      if (!meta || !(meta.contentType ?? "").toLowerCase().startsWith("image/")) throw new ConvexError("The photo must be an image.");
      if (meta.size > MAX_PHOTO) throw new ConvexError("The photo can be at most 10 MB.");
      if (all.some((r) => r.photoId === a.photoId)) throw new ConvexError("That photo is already used by another item.");
    }
    if (row) {
      const oldPhoto = row.photoId;
      const newPhoto = a.photoId ?? (a.removePhoto ? undefined : oldPhoto);
      await ctx.db.patch(row._id, { ...fields, photoId: newPhoto });
      if (oldPhoto && oldPhoto !== newPhoto) await ctx.storage.delete(oldPhoto);
      return row._id;
    }
    if (all.length >= MAX_ASSETS) throw new ConvexError(`The list can hold up to ${MAX_ASSETS} items.`);
    return await ctx.db.insert("sitePlanAssets", { businessId: a.businessId, ...fields, ...(a.photoId ? { photoId: a.photoId } : {}), position: all.length ? all[0].position + 1 : 0 });
  },
});

export const remove = mutation({
  args: { id: v.id("sitePlanAssets") },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (!row) return null;
    await requireModule(ctx, row.businessId, "settings", "edit");
    // The use index holds one row per plan that places the item (sitePlan.save keeps it), so the plans themselves, each carrying its
    // whole neighbourhood, are never read here. Only this business's plans count.
    const rows = await ctx.db.query("sitePlanAssetUses").withIndex("by_asset", (q) => q.eq("assetId", row._id)).take(MAX_USE_COUNT);
    const used = new Set(rows.filter((u) => u.businessId === row.businessId).map((u) => u.planId)).size;
    const count = rows.length >= MAX_USE_COUNT ? `${MAX_USE_COUNT} or more` : `${used}`;
    if (used > 0) throw new ConvexError(`Used on ${count} site plan${used === 1 ? "" : "s"}. Make it inactive instead.`);
    if (row.photoId) await ctx.storage.delete(row.photoId);
    await ctx.db.delete(row._id);
    return null;
  },
});

/** Fills the use index (sitePlanAssetUses) from plans saved before it existed (D-220 final review). A page of plans per call, rewriting
 *  each plan's rows, so it can run again safely; with `schedule` (the default) it schedules the next page itself until all plans are done.
 *  Run once per deployment: `npx convex run crm/sitePlanAssets:backfillAssetUses` from the repo root. */
export const backfillAssetUses = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), batch: v.optional(v.number()), schedule: v.optional(v.boolean()) },
  handler: async (ctx, a): Promise<{ plans: number; isDone: boolean; continueCursor: string }> => {
    const batch = Math.max(1, Math.min(a.batch ?? BACKFILL_BATCH, 100));
    const page = await ctx.db.query("sitePlans").paginate({ numItems: batch, cursor: a.cursor ?? null });
    for (const plan of page.page) await writeAssetUses(ctx, plan, plan.items ?? []);
    if (!page.isDone && a.schedule !== false) {
      await ctx.scheduler.runAfter(0, internal.crm.sitePlanAssets.backfillAssetUses, { cursor: page.continueCursor, batch });
    }
    return { plans: page.page.length, isDone: page.isDone, continueCursor: page.continueCursor };
  },
});
