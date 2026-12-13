import { v } from "convex/values";
import { query } from "../_generated/server";
import { designFiles, publicDesigns, sheetData } from "./lib/sitePlanSheet";

/* The customer's site plan page (D-218), at /plan/<secret link>: no sign-in, the 64-character link is the key (like the quote's). It is its own
   document, separate from the quote: the plan sheet and the office's final designs. It never shows prices, notes, staff names or the project's other files. */

export const get = query({
  args: { token: v.string() },
  handler: async (ctx, a) => {
    if (a.token.length < 32) return null;
    const plan = await ctx.db.query("sitePlans").withIndex("by_shareToken", (q) => q.eq("shareToken", a.token)).first();
    if (plan === null) return null;
    const o = await ctx.db.get(plan.opportunityId);
    // A lost project's plan is no longer shown to the customer (review of D-218).
    if (o === null || o.outcome === "lost") return null;
    const sheet = await sheetData(ctx, o, undefined, { customer: true });
    if (sheet === null) return null;
    return { sheet, designs: publicDesigns(await designFiles(ctx, o)) };
  },
});
