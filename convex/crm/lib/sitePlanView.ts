/* The site plan as the crew sees it (D-173): read-only, each area labelled as on the worksheet ("Front Yard A"). The map part of the plan
   sheet (lib/sitePlanSheet.ts, D-218), which the work package and the customer's site plan page show. */

import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { areaLabels, planLetters, toPlanArea, withPlanAreas, worksheetLetters } from "./sitePlanLink";
import { resolveVisits } from "./visitSheets";
import { planEntrance } from "./sitePlanEntrance";

type VisitRow = Awaited<ReturnType<typeof resolveVisits>>[number];

/** `use`: the visit whose letters label the areas, when the caller has chosen it (the plan sheet takes the sizes from the same visit);
 *  without it, the latest visit that went ahead. */
export async function crewPlan(ctx: QueryCtx, o: Doc<"opportunities">, use?: { visit: VisitRow | undefined }) {
  const plan = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
  if (plan === null) return null;
  const planAreas = plan.shapes.filter((s) => s.kind === "area").map((s) => ({ ...toPlanArea(s), name: "" }));
  // The letters of the latest visit that went ahead: the one the job was quoted on.
  const visits = (await resolveVisits(ctx, o)).filter((r) => r.event.status !== "lost");
  const visit = use ? use.visit : visits.at(-1);
  // An area on no worksheet of that visit takes the letter it has on the visit being worked on (the open one, else the latest), the one the
  // Site plan tab and its AI pictures show (D-233 check, 2026-12-15); only an area on neither is counted on the plan.
  const current = visits.filter((r) => r.sheet?.approvedAt === undefined).at(-1) ?? visits.at(-1);
  // An approved visit is locked (D-173): it holds only the plan areas it was approved with, so the plan is not joined into it.
  const lettersOf = (r: VisitRow | undefined) => (!r ? {} : worksheetLetters(r.sheet?.approvedAt !== undefined ? r.areas : withPlanAreas(r.areas, planAreas)));
  const letters = { ...(current === visit ? {} : lettersOf(current)), ...lettersOf(visit) };
  return {
    center: plan.center, zoom: plan.zoom, house: plan.house?.points ?? null, parcel: plan.parcel ?? null,
    /** The property's entrance (D-240), so the sheet and the customer's link show front from back. */
    entrance: planEntrance(plan),
    lots: plan.lots ?? [], buildings: plan.buildings ?? [], streets: plan.streets ?? [],
    // Only what the crew needs of each shape: no names typed before areas lost them.
    shapes: plan.shapes.map((s) => ({ id: s.id, kind: s.kind, service: s.service, location: s.location, points: s.points, closed: s.closed })),
    items: (plan.items ?? []).map((i) => ({ id: i.id, assetId: i.assetId as string, at: i.at, rotation: i.rotation, ...(i.place !== undefined ? { place: i.place } : {}) })),
    labels: areaLabels(planAreas, letters),
    /** Each area's letter (D-233): the worksheet's where it is on one, else counted on the plan, as in `labels`. */
    letters: { ...planLetters(planAreas), ...letters },
  };
}
