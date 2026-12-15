/* The site plan grid's "Missing" box and area pop-up (D-232). Missing: the visit's locations and areas (the photo places of
   lib/site-plan-photos.ts) that no plan area on the plan is; once one is drawn and linked it leaves the list. Lighting and a location's
   other photos are not missing, since the plan cannot hold them, but stay reachable as photos only. Pure TypeScript, so it can be tested. */

import { planServices } from "../../convex/crm/lib/sitePlanLink";
import { canonicalService } from "../../convex/shared/discovery";

type Placed = { key: string; areaId: string; sectionId: string | null; location: string; service: string; planShapeId: string | null };

/** The places not on the plan: `missing` (a plan area can be drawn for each) and `photosOnly` (lighting, a location's other photos). */
export function missingPlaces<T extends Placed>(places: T[], planIds: string[]): { missing: T[]; photosOnly: T[] } {
  const ids = new Set(planIds);
  const missing: T[] = [];
  const photosOnly: T[] = [];
  for (const p of places) {
    if (p.planShapeId && ids.has(p.planShapeId)) continue;
    // A location's own photos beside its areas A, B, C ("Other photos") are not a place on the ground.
    const otherPhotos = p.sectionId === null && places.some((q) => q.areaId === p.areaId && q.sectionId !== null);
    if (otherPhotos || !planServices.includes(canonicalService(p.service))) photosOnly.push(p);
    else missing.push(p);
  }
  return { missing, photosOnly };
}

/** Places grouped by their location, in the order the locations first appear. */
export function missingGroups<T extends Placed>(places: T[]): { areaId: string; location: string; service: string; places: T[] }[] {
  const out: { areaId: string; location: string; service: string; places: T[] }[] = [];
  for (const p of places) {
    const g = out.find((x) => x.areaId === p.areaId);
    if (g) g.places.push(p);
    else out.push({ areaId: p.areaId, location: p.location, service: p.service, places: [p] });
  }
  return out;
}

const GAP = 12;
const EDGE = 10;

/** Where the area pop-up goes, in the canvas's pixels: right of the area's box if it fits, else left of it, else against the right edge;
 *  level with the area's top, moved up to stay inside the canvas, and never above its top edge. */
export function popupSpot(box: { x0: number; y0: number; x1: number; y1: number }, frame: { w: number; h: number }, size: { w: number; h: number }): { left: number; top: number } {
  const maxLeft = Math.max(EDGE, frame.w - size.w - EDGE);
  let left: number;
  if (box.x1 + GAP + size.w <= frame.w - EDGE) left = Math.max(EDGE, box.x1 + GAP);
  else if (box.x0 - GAP - size.w >= EDGE) left = box.x0 - GAP - size.w;
  else left = maxLeft;
  const top = Math.max(EDGE, Math.min(box.y0, frame.h - size.h - EDGE));
  return { left: Math.min(left, maxLeft), top };
}
