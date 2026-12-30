import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireBusiness, requireModule } from "./lib/access";
import { MAX_ASSETS } from "./lib/sitePlanAssetStarter";
import { DEFAULT_CATEGORIES, MAX_CATEGORIES, categoryIdOf, checkCategoryName } from "./lib/sitePlanCategories";

/* Site plan item categories (D-262): Settings > Site plan items > Categories. Anyone in the business reads them (the Plan view's panel
   groups by them); the Settings permission changes them. A business has none saved until someone who can change them opens the page or
   changes one: until then the six starting ones (lib/sitePlanCategories.ts) stand in, and the first change saves them. */

async function rowsOf(ctx: QueryCtx, businessId: Id<"businesses">) {
  return await ctx.db.query("sitePlanCategories").withIndex("by_business_and_position", (q) => q.eq("businessId", businessId)).take(MAX_CATEGORIES + 1);
}

/** The business's categories, saving the six starting ones first if it has none. */
async function ensured(ctx: MutationCtx, businessId: Id<"businesses">, by: string): Promise<Doc<"sitePlanCategories">[]> {
  const rows = await rowsOf(ctx, businessId);
  if (rows.length > 0) return rows;
  const now = Date.now();
  for (const [i, c] of DEFAULT_CATEGORIES.entries()) {
    await ctx.db.insert("sitePlanCategories", { businessId, name: c.name, key: c.key, position: i, updatedAt: now, updatedByName: by });
  }
  return await rowsOf(ctx, businessId);
}

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    await requireBusiness(ctx, a.businessId);
    return (await rowsOf(ctx, a.businessId)).map((r) => ({ _id: r._id as string, name: r.name, ...(r.key ? { key: r.key } : {}) }));
  },
});

/** Saves the starting categories the first time the Settings page is opened by someone who can change them. */
export const ensure = mutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "settings", "edit");
    await ensured(ctx, a.businessId, staff.name);
    return null;
  },
});

export const add = mutation({
  args: { businessId: v.id("businesses"), name: v.string() },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "settings", "edit");
    const rows = await ensured(ctx, a.businessId, staff.name);
    if (rows.length >= MAX_CATEGORIES) throw new ConvexError(`There can be up to ${MAX_CATEGORIES} categories.`);
    const problem = checkCategoryName(a.name, rows.map((r) => r.name));
    if (problem) throw new ConvexError(problem);
    const position = rows.length ? rows[rows.length - 1].position + 1 : 0;
    return await ctx.db.insert("sitePlanCategories", { businessId: a.businessId, name: a.name.trim().replace(/\s+/g, " "), position, updatedAt: Date.now(), updatedByName: staff.name });
  },
});

/** Loads a category for a change; a starting category not yet saved is saved first, by its key. */
async function target(ctx: MutationCtx, businessId: Id<"businesses">, id: string) {
  const staff = await requireModule(ctx, businessId, "settings", "edit");
  const rows = await ensured(ctx, businessId, staff.name);
  const row = rows.find((r) => r._id === id) ?? rows.find((r) => r.key === id);
  if (!row) throw new ConvexError("That category no longer exists.");
  return { staff, rows, row };
}

export const rename = mutation({
  args: { businessId: v.id("businesses"), id: v.string(), name: v.string() },
  handler: async (ctx, a) => {
    const { staff, rows, row } = await target(ctx, a.businessId, a.id);
    const problem = checkCategoryName(a.name, rows.filter((r) => r._id !== row._id).map((r) => r.name));
    if (problem) throw new ConvexError(problem);
    await ctx.db.patch(row._id, { name: a.name.trim().replace(/\s+/g, " "), updatedAt: Date.now(), updatedByName: staff.name });
    return null;
  },
});

/** Moves a category one place up (-1) or down (1). */
export const move = mutation({
  args: { businessId: v.id("businesses"), id: v.string(), dir: v.union(v.literal(-1), v.literal(1)) },
  handler: async (ctx, a) => {
    const { rows, row } = await target(ctx, a.businessId, a.id);
    const i = rows.findIndex((r) => r._id === row._id);
    const other = rows[i + a.dir];
    if (!other) return null;
    await ctx.db.patch(row._id, { position: other.position });
    await ctx.db.patch(other._id, { position: row.position });
    return null;
  },
});

/** Deletes an empty category. One that lists items is refused, so no item silently changes heading. */
export const remove = mutation({
  args: { businessId: v.id("businesses"), id: v.string() },
  handler: async (ctx, a) => {
    const { rows, row } = await target(ctx, a.businessId, a.id);
    if (rows.length <= 1) throw new ConvexError("Keep at least one category.");
    const items = await ctx.db.query("sitePlanAssets").withIndex("by_business_and_position", (q) => q.eq("businessId", a.businessId)).take(MAX_ASSETS + 1);
    const cats = rows.map((r) => ({ _id: r._id as string, name: r.name, key: r.key }));
    const n = items.filter((it) => categoryIdOf(it, cats) === row._id).length;
    if (n > 0) throw new ConvexError(`${row.name} lists ${n} item${n === 1 ? "" : "s"}. Move ${n === 1 ? "it" : "them"} to another category first.`);
    await ctx.db.delete(row._id);
    return null;
  },
});
