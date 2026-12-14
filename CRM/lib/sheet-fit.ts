import type { LatLng } from "@/convex/crm/lib/sitePlanGeo";

/* How much ground each page of the plan sheet shows (D-219): the box around its areas, padded and widened to the shape of the page's map
   column (SHEET_ASPECT). Points are Web Mercator map pixels at SHEET_ZOOM. */

/** Map pixels at this zoom are a few centimetres: fine enough to fit any page's areas exactly. */
export const SHEET_ZOOM = 22;
/** The smallest stretch of ground a page shows, in map pixels at Z (about 40 ft), so one small bed is not blown up to fill the page. */
const MIN_SPAN = 400;

export type Box = { x: number; y: number; w: number; h: number };

/** The shape of the sheet's map column on a printed landscape letter page (about 7.0in wide by 7.4in tall, D-220): nearly square, so the
 *  drawing fills the column. The sheet's maps use it on screen too. */
export const SHEET_ASPECT = 7.0 / 7.4;

/** The box around some points, padded and widened to a shape (width over height; the map column's, SHEET_ASPECT, unless given). */
export function fitBox(points: { x: number; y: number }[], aspect = SHEET_ASPECT): Box | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = Math.max(maxX - minX, maxY - minY) * 0.08;
  let w = Math.max(maxX - minX + 2 * pad, MIN_SPAN);
  let h = Math.max(maxY - minY + 2 * pad, MIN_SPAN / aspect);
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  return { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - h / 2, w, h };
}

/** The parts of a plan a page's fit needs. */
export type FitPlan = {
  center: LatLng;
  parcel?: { points: LatLng[] } | null;
  house?: LatLng[] | null;
  shapes: { id: string; points: LatLng[] }[];
  items: { id: string; at: LatLng }[];
};

/** The ground a page shows (D-219, D-220): a place's page its own areas and its own items; the first page and the lighting page the lot,
 *  the house, every shape and every item. With nothing drawn, the plan's centre. */
export function pagePoints(plan: FitPlan, page: { areaIds: string[] | null; itemIds: string[] | null }): LatLng[] {
  const { areaIds, itemIds } = page;
  // Sets, since a place page can hold 2,000 items: `includes` on the id list would compare every item with every id.
  const areaSet = areaIds ? new Set(areaIds) : null;
  const itemSet = itemIds ? new Set(itemIds) : null;
  const shapes = areaSet ? plan.shapes.filter((s) => areaSet.has(s.id)) : plan.shapes;
  const items = itemSet ? plan.items.filter((i) => itemSet.has(i.id)) : plan.items;
  const ground = areaIds ? shapes.flatMap((s) => s.points) : [...(plan.parcel?.points ?? []), ...(plan.house ?? []), ...shapes.flatMap((s) => s.points)];
  const out = [...ground, ...items.map((i) => i.at)];
  return out.length ? out : [plan.center];
}

/** Map pixels at SHEET_ZOOM in one foot of ground at a latitude, so an item draws at its real spread. Web Mercator: metres per pixel =
 *  156543.03392 × cos(lat) / 2^zoom. */
export function pxPerFoot(lat: number): number {
  return 0.3048 / ((156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** SHEET_ZOOM);
}

/** How big a light or transformer draws, in map pixels (D-220): 1 ft, but never under 8 screen pixels (`k` = map pixels in one screen
 *  pixel), so the lights stay readable on a whole-property page. */
export function lightSize(pxPerFootNow: number, k: number): number {
  return Math.max(pxPerFootNow, 8 * k);
}

/** The title of the sheet's last page, which holds the quote's schedules (print fix of D-220). */
export const SCHEDULES_TITLE = "SCHEDULES";
export type ShownPage<P> = { kind: "plan"; page: P } | { kind: "schedules"; title: string };

/** The pages the sheet shows (print fix of D-220): the plan's pages, then a SCHEDULES page when the quote has any schedule. The quote's
 *  schedules can run to many rows, so they never share a page with a drawing: page 1 keeps the groundcover and placed-item schedules. */
export function shownPages<P>(pages: P[], schedules: number): ShownPage<P>[] {
  const out: ShownPage<P>[] = pages.map((page) => ({ kind: "plan", page }));
  if (schedules > 0) out.push({ kind: "schedules", title: SCHEDULES_TITLE });
  return out;
}
