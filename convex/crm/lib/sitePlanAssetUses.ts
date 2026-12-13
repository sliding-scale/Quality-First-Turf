import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

/* The site plan use index (sitePlanAssetUses, D-220 final review): which plans place which item-list rows. */

/** Most distinct items one plan can hold: the item list's limit (200), with room to spare. */
const MAX_USES_PER_PLAN = 500;

/** Rewrites a plan's use rows from its items: the old rows go, one row per distinct item id comes back. */
export async function writeAssetUses(ctx: MutationCtx, plan: { _id: Id<"sitePlans">; businessId: Id<"businesses"> }, items: { assetId: Id<"sitePlanAssets"> }[]) {
  for (const old of await ctx.db.query("sitePlanAssetUses").withIndex("by_plan", (q) => q.eq("planId", plan._id)).take(MAX_USES_PER_PLAN)) {
    await ctx.db.delete(old._id);
  }
  for (const assetId of new Set(items.map((i) => i.assetId))) {
    await ctx.db.insert("sitePlanAssetUses", { businessId: plan.businessId, assetId, planId: plan._id });
  }
}
