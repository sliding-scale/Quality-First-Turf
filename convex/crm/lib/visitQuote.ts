/* The quote lines a project's site visit works out, with prices where the list has them. Read by the quote builder (crm/quotePrices.ts) and
   by Approve and draft quote on the Visit tab. */

import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { catalogue } from "../../shared/catalogue";
import { priceUnit, retailPrice } from "../../shared/priceList";
import { productPhotoPath } from "../../shared/productPhotos";
import { planQuoteLines } from "../../shared/quoteLines";
import { withAreaProducts } from "./formChoices";
import { photoIdsForLine } from "./linePhotos";
import { answersWithAddOns, type AddOn } from "./visitAddOns";
import { withSiteAnswers, type SiteAnswer } from "./siteServices";
import { planVisitQuote } from "./visitPlan";
import { readAreas, visitRowOf, workAreasOf, type VisitAreaInput } from "./visitData";

export const toCents = (dollars: number | null) => (dollars === null ? null : Math.round(dollars * 100));

/** The lines one visit works out, or (with no `visit` given) the latest saved visit's. `missing` says why nothing (or not everything) could
 *  be proposed. */
export async function visitLines(ctx: QueryCtx, opportunity: Doc<"opportunities">, visit?: { areas: VisitAreaInput[]; addOns: AddOn[]; siteAnswers?: SiteAnswer[] }) {
  const workAreas = visit ? readAreas(visit.areas) : await workAreasOf(ctx, opportunity);
  const project = opportunity.sourceProjectId ? await ctx.db.get(opportunity.sourceProjectId) : null;
  // A visit saved in the CRM works without the customer form behind it, but the services and answers still come from that form.
  if (workAreas === null && !opportunity.sourceProjectId) return { lines: [], missing: "This project was not made from the customer form, so there is no visit to read." };
  if (workAreas === null || (project === null && workAreas.length === 0)) return { lines: [], missing: "The customer form behind this project is gone." };
  const row = visit ? null : await visitRowOf(ctx, opportunity._id);
  const edited = visit ? visit.addOns : row?.addOns;
  // Services added on site answer the customer form's questions on the visit (D-181); those answers stand in for the form's.
  const formAnswers = withSiteAnswers(project?.answers ?? [], (visit ? visit.siteAnswers : row?.siteAnswers) ?? []);
  const answers = edited ? answersWithAddOns(formAnswers, edited) : formAnswers;
  const chosen = withAreaProducts(answers, project?.products ?? [], workAreas);
  const input = { services: project?.services ?? [], products: chosen.products, answers: chosen.answers, measurements: project?.measurements ?? [] };
  // A visit saved in the CRM also says which services there are (D-172); before one, the form's own reading stands.
  const saved = visit !== undefined || (await visitRowOf(ctx, opportunity._id)) !== null;
  const planned = saved ? planVisitQuote(input, workAreas) : planQuoteLines({ ...input, workAreas });
  const lines = planned.lines.map((l) => {
    const item = catalogue.find((c) => c.name === l.name);
    return { name: l.name, quantity: l.quantity, unit: item ? priceUnit(item) : "EA", priceCents: item ? toCents(retailPrice(item)) : null, imagePath: productPhotoPath(item?.product), photoIds: photoIdsForLine(item, workAreas) };
  });
  return { lines, missing: planned.missing };
}
