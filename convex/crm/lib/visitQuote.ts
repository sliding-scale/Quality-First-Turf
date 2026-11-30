/* The quote lines a project's site visit works out, with prices where the list has them. Read by the quote builder (crm/quotePrices.ts) and
   by Approve and draft quote on the Visit tab. */

import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { catalogue } from "../../shared/catalogue";
import { priceUnit, retailPrice } from "../../shared/priceList";
import { productPhotoPath } from "../../shared/productPhotos";
import { planQuoteLines } from "../../shared/quoteLines";
import { photoIdsForLine } from "./linePhotos";
import { answersWithAddOns } from "./visitAddOns";
import { visitRowOf, workAreasOf } from "./visitData";

export const toCents = (dollars: number | null) => (dollars === null ? null : Math.round(dollars * 100));

/** `missing` says why nothing (or not everything) could be proposed. */
export async function visitLines(ctx: QueryCtx, opportunity: Doc<"opportunities">) {
  const workAreas = await workAreasOf(ctx, opportunity);
  const project = opportunity.sourceProjectId ? await ctx.db.get(opportunity.sourceProjectId) : null;
  // A visit saved in the CRM works without the customer form behind it, but the services and answers still come from that form.
  if (workAreas === null && !opportunity.sourceProjectId) return { lines: [], missing: "This project was not made from the customer form, so there is no visit to read." };
  if (workAreas === null || (project === null && workAreas.length === 0)) return { lines: [], missing: "The customer form behind this project is gone." };
  const edited = (await visitRowOf(ctx, opportunity._id))?.addOns;
  const answers = edited ? answersWithAddOns(project?.answers ?? [], edited) : (project?.answers ?? []);
  const planned = planQuoteLines({ services: project?.services ?? [], products: project?.products ?? [], answers, measurements: project?.measurements ?? [], workAreas });
  const lines = planned.lines.map((l) => {
    const item = catalogue.find((c) => c.name === l.name);
    return { name: l.name, quantity: l.quantity, unit: item ? priceUnit(item) : "EA", priceCents: item ? toCents(retailPrice(item)) : null, imagePath: productPhotoPath(item?.product), photoIds: photoIdsForLine(item, workAreas) };
  });
  return { lines, missing: planned.missing };
}
