import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { CONSTRUCTION_KITS, CONSTRUCTION_MATERIALS } from "./lib/constructionStarter";
import { nameKeyOf } from "./lib/catalogue";

/* One-off removal (D-261, user, 2026-12-30: "remove all products created for DEMO purposes"): the Construction demo set of 2026-12-14 (
   constructionStarter.ts, 20 materials and 10 kits whose names end "(demo)"), loaded on dev only. Only rows whose name is one of that set's are
   removed; "Dirt to haul away (demo)" is the client's own calculator (D-104), not part of the set, and stays. A removed kit is also taken off any
   product's default kits. Takeoff lines already made keep their own copy of the name and numbers. Dry run first:
   `npx convex run crm/demoStarterRemove:run '{"dryRun":true}'`. */

export const run = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, a) => {
    const materialKeys = new Set(CONSTRUCTION_MATERIALS.map((m) => nameKeyOf(m.name)));
    const kitKeys = new Set(CONSTRUCTION_KITS.map((k) => nameKeyOf(k.name)));
    const removed = { materials: [] as string[], kits: [] as string[], defaultKitLinks: 0 };
    for (const business of await ctx.db.query("businesses").take(20)) {
      const kits = (await ctx.db.query("materialKits").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", business._id)).take(1000)).filter((k) => kitKeys.has(k.nameKey));
      const materials = (await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", business._id)).take(2000)).filter((m) => materialKeys.has(m.nameKey));
      const gone = new Set<string>(kits.map((k) => k._id));
      if (gone.size > 0) {
        for (const item of await ctx.db.query("catalogueItems").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", business._id)).take(2000)) {
          const left = (item.defaultKitIds ?? []).filter((id) => !gone.has(id));
          if (left.length === (item.defaultKitIds ?? []).length) continue;
          removed.defaultKitLinks += 1;
          if (!a.dryRun) await ctx.db.patch(item._id, { defaultKitIds: left.length ? left : undefined });
        }
      }
      for (const k of kits) {
        removed.kits.push(`${business.name}: ${k.name}`);
        if (!a.dryRun) await ctx.db.delete(k._id);
      }
      for (const m of materials) {
        removed.materials.push(`${business.name}: ${m.name}`);
        if (!a.dryRun) await ctx.db.delete(m._id);
      }
    }
    return { dryRun: !!a.dryRun, materials: removed.materials.length, kits: removed.kits.length, defaultKitLinks: removed.defaultKitLinks, names: [...removed.kits, ...removed.materials] };
  },
});
