/* The site plan as the crew sees it (D-173): read-only, each area labelled as on the worksheet ("Front Yard A"). The map part of the plan
   sheet (lib/sitePlanSheet.ts, D-218), which the work package and the customer's site plan page show. */

import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { areaLabels, withPlanAreas, worksheetLetters } from "./sitePlanLink";
import { resolveVisits } from "./visitSheets";

type VisitRow = Awaited<ReturnType<typeof resolveVisits>>[number];

/** `use`: the visit whose letters label the areas, when the caller has chosen it (the plan sheet takes the sizes from the same visit);
 *  without it, the latest visit that went ahead. */
export async function crewPlan(ctx: QueryCtx, o: Doc<"opportunities">, use?: { visit: VisitRow | undefined }) {
  const plan = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
  if (plan === null) return null;
  const planAreas = plan.shapes.filter((s) => s.kind === "area").map((s) => ({ id: s.id, name: "", service: s.service ?? "", location: s.location ?? "" }));
  // The letters of the latest visit that went ahead: the one the job was quoted on.
  const visit = use ? use.visit : (await resolveVisits(ctx, o)).filter((r) => r.event.status !== "lost").at(-1);
  const letters = visit ? worksheetLetters(withPlanAreas(visit.areas, planAreas)) : {};
  return {
    center: plan.center, zoom: plan.zoom, house: plan.house?.points ?? null, parcel: plan.parcel ?? null,
    lots: plan.lots ?? [], buildings: plan.buildings ?? [], streets: plan.streets ?? [],
    // Only what the crew needs of each shape: no names typed before areas lost them.
    shapes: plan.shapes.map((s) => ({ id: s.id, kind: s.kind, service: s.service, location: s.location, points: s.points, closed: s.closed })),
    items: (plan.items ?? []).map((i) => ({ id: i.id, assetId: i.assetId as string, at: i.at, rotation: i.rotation, ...(i.place !== undefined ? { place: i.place } : {}) })),
    labels: areaLabels(planAreas, letters),
  };
}
