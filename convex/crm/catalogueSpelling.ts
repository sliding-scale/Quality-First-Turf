import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { nameKeyOf } from "./lib/catalogue";

/* One-off fix (D-261, user, 2026-12-30: "let's fix the spelling mistakes ourselves; if they raise a concern we revert"): the misspellings in
   the client's price list, in item names and descriptions. Run once per deployment, a dry run first:
   `npx convex run crm/catalogueSpelling:run '{"dryRun":true}'`, then without it. Every change is returned as before/after, so it can be
   reverted by hand. A quote already made keeps its own copy of a line's name, as it always does. */

const FIXES: [RegExp, string][] = [
  [/\bP?Entertaintment\b/g, "Entertainment"],
  [/\bAntimicobrial\b/g, "Antimicrobial"],
  [/\bInfil\b/g, "Infill"],
  [/\bAluminium\b/g, "Aluminum"],
  [/\[15000 - 1999 SF\]/g, "[1500 - 1999 SF]"],
];

export function fixSpelling(text: string): string {
  return FIXES.reduce((t, [from, to]) => t.replace(from, to), text);
}

const searchTextOf = (name: string, description: string, productType?: string) => `${name} ${productType ? `${productType} ` : ""}${description}`.slice(0, 2000);

export const run = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, a) => {
    const changes: { business: string; before: string; after: string; description: boolean }[] = [];
    const skipped: string[] = [];
    for (const business of await ctx.db.query("businesses").take(20)) {
      const items = await ctx.db.query("catalogueItems").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", business._id)).take(2000);
      const keys = new Set(items.map((d) => d.nameKey));
      for (const d of items) {
        const name = fixSpelling(d.name);
        const description = fixSpelling(d.description);
        const productType = d.productType === undefined ? undefined : fixSpelling(d.productType);
        if (name === d.name && description === d.description && productType === d.productType) continue;
        const nameKey = nameKeyOf(name);
        if (nameKey !== d.nameKey && keys.has(nameKey)) {
          skipped.push(`${business.name}: "${d.name}" (an item named "${name}" already exists)`);
          continue;
        }
        changes.push({ business: business.name, before: d.name, after: name, description: description !== d.description });
        if (a.dryRun) continue;
        keys.delete(d.nameKey);
        keys.add(nameKey);
        await ctx.db.patch(d._id, { name, nameKey, description, ...(productType !== undefined ? { productType } : {}), searchText: searchTextOf(name, description, productType) });
      }
    }
    return { dryRun: !!a.dryRun, changed: changes.length, skipped, changes };
  },
});
