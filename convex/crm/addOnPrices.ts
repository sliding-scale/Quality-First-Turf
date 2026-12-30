import { v } from "convex/values";
import { query } from "../_generated/server";
import { addOnsFor, installTypes, services } from "../shared/discovery";
import { requireModule } from "./lib/access";
import { priceForAddOn } from "./lib/addOnPrices";

/* The price per unit of each add-on New Request offers (D-259), from the business's Products & Services. */

const CAP = 5000;

/** Every add-on the customer form offers, once. */
export const allAddOns = (): string[] => [...new Set(services.flatMap((s) => (installTypes[s] ?? []).flatMap((t) => addOnsFor(s, t))))];

/** Each add-on's unit price in cents, or null when no item in Products & Services prices it. */
export const forAddOns = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "requests", "view");
    const items = await ctx.db.query("catalogueItems").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", a.businessId)).take(CAP);
    const out: Record<string, number | null> = {};
    for (const addOn of allAddOns()) out[addOn] = priceForAddOn(addOn, items)?.unitPriceCents ?? null;
    return out;
  },
});
