/* The site plan as the crew sees it (D-173): read-only, each area labelled as on the worksheet ("Front Yard A"). Used by the installers'
   work package. */

import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { areaLabels, withPlanAreas, worksheetLetters } from "./sitePlanLink";
import { resolveVisits } from "./visitSheets";

export async function crewPlan(ctx: QueryCtx, o: Doc<"opportunities">) {
  const plan = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
  if (plan === null) return null;
  const planAreas = plan.shapes.filter((s) => s.kind === "area").map((s) => ({ id: s.id, name: "", service: s.service ?? "", location: s.location ?? "" }));
  // The letters of the latest visit that went ahead: the one the job was quoted on.
  const visit = (await resolveVisits(ctx, o)).filter((r) => r.event.status !== "lost").at(-1);
  const letters = visit ? worksheetLetters(withPlanAreas(visit.areas, planAreas)) : {};
  return {
    center: plan.center, zoom: plan.zoom, house: plan.house?.points ?? null, parcel: plan.parcel ?? null,
    lots: plan.lots ?? [], buildings: plan.buildings ?? [], streets: plan.streets ?? [],
    // Only what the crew needs of each shape: no names typed before areas lost them.
    shapes: plan.shapes.map((s) => ({ id: s.id, kind: s.kind, service: s.service, location: s.location, points: s.points, closed: s.closed })),
    labels: areaLabels(planAreas, letters),
  };
}
