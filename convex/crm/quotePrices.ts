import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { query, type QueryCtx } from "../_generated/server";
import { catalogue } from "../shared/catalogue";
import { retailPrice, priceUnit } from "../shared/priceList";
import { photosOf } from "./lib/linePhotos";
import { requireModule } from "./lib/access";
import { toCents, visitLines } from "./lib/visitQuote";
import { resolveVisits } from "./lib/visitSheets";
import { searchOwn } from "./catalogue";
import { productTypeOf } from "./lib/catalogue";

/** The price list for the quote builder (D-063): the shared catalogue (the same names and 2026 prices the customer form uses), priced for
 *  the client's type, and "Fill from the site visit", which proposes lines from a project that came from the customer form. Prices the
 *  list does not cover (contractor rates, services quoted by hand) come back as null, to be typed in. */

/** How many price-list matches the picker shows; typing narrows them. */
const MAX_RESULTS = 100;

export const search = query({
  args: { businessId: v.id("businesses"), clientId: v.optional(v.id("clients")), search: v.string() },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "quotes", "view");
    return priceMatches(ctx, a.businessId, a.clientId, a.search);
  },
});

/** The price-list items matching every word of `search`, for the quote builder's picker and the lines' Name box (crm/lineService.ts). The
 *  caller checks access. */
export async function priceMatches(ctx: QueryCtx, businessId: Id<"businesses">, clientId: Id<"clients"> | undefined, search: string, productType?: string) {
  // A business with its own products and services list (Settings > Products & Services) is priced from it; one without uses the shared list below.
  const own = await searchOwn(ctx, businessId, search, MAX_RESULTS, productType);
  if (own !== null) return own.map((d) => ({ name: d.name, unit: "each", priceCents: d.unitPriceCents as number | null, priced: true, description: d.description, productType: productTypeOf(d.name, d.productType) }));
  const client = clientId ? await ctx.db.get(clientId) : null;
  const type = client?.type === "contractor" ? "Contractor" : "Homeowner";
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const item of catalogue) {
    if (item.customerType !== type) continue;
    const name = item.name.toLowerCase();
    if (!words.every((w) => name.includes(w))) continue;
    out.push({ name: item.name, unit: priceUnit(item), priceCents: toCents(retailPrice(item)), priced: retailPrice(item) !== null, description: "", productType: "" });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

/** Lines proposed from the visit behind a project (the customer form's answers, measurements and work areas), with prices where the
 *  list has them. A quote made from a visit is filled from that visit, otherwise from the latest saved one. `missing` says why nothing could
 *  be proposed. */
export const fromVisit = query({
  args: { opportunityId: v.id("opportunities"), quoteId: v.optional(v.id("quotes")) },
  handler: async (ctx, a) => {
    const opportunity = await ctx.db.get(a.opportunityId);
    if (opportunity === null) return { lines: [], missing: "That project no longer exists." };
    await requireModule(ctx, opportunity.businessId, "quotes", "view");
    const quote = a.quoteId ? await ctx.db.get(a.quoteId) : null;
    const eventId = quote?.opportunityId === opportunity._id ? quote.visitEventId : undefined;
    const own = eventId ? (await resolveVisits(ctx, opportunity)).find((r) => r.event._id === eventId) : undefined;
    const { lines, missing } = await visitLines(ctx, opportunity, own);
    return { lines: await Promise.all(lines.map(async ({ photoIds, ...l }) => ({ ...l, photos: await photosOf(ctx, photoIds) }))), missing };
  },
});
