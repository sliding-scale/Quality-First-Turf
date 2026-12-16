/* The property's entrance on the site plan (D-240): where the lot meets its street, so the crew knows front from back (user, 2026-12-16:
   "not the entrance to the house, the entrance to the property"). Unless someone has moved it, it is worked out from the plan: the lot
   line facing the street named in the project's address (the house wall when there is no lot line). Pure TypeScript, shared by the
   backend, the grid editor and the tests. */

import { toFeet, fromFeet, type Ft } from "./sitePlanFeet";
import type { LatLng } from "./sitePlanGeo";
import { parseStreetAddress } from "./sitePlanSources";

type Outline = { points: LatLng[] } | null | undefined;
export type EntrancePlan = { center: LatLng; address: string; house?: Outline; parcel?: Outline; streets?: { name: string; points: LatLng[] }[]; entrance?: { at: LatLng } | null };
/** Where the entrance is, and the way into the property from it in degrees (0 = east, 90 = south, as the feet plane runs). */
export type Entrance = { at: LatLng; angle: number; moved: boolean };

const words = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);

/** The outline the entrance sits on: the lot line, else the house. */
export function entranceOutline(plan: { house?: Outline; parcel?: Outline }): LatLng[] | null {
  if ((plan.parcel?.points.length ?? 0) >= 3) return plan.parcel!.points;
  if ((plan.house?.points.length ?? 0) >= 3) return plan.house!.points;
  return null;
}

/** The plan's street the address is on: its words (without the type, "RD", "ROAD") all start the street's name. */
export function addressStreet(address: string, streets: { name: string; points: LatLng[] }[]): { name: string; points: LatLng[] } | null {
  const parsed = parseStreetAddress(address);
  if (!parsed) return null;
  const want = words(parsed.street);
  if (want.length === 0) return null;
  return streets.find((s) => { const have = words(s.name); return want.every((w, i) => have[i] === w); }) ?? null;
}

/** The point of segment a–b nearest p. */
function nearestOnSegment(p: Ft, a: Ft, b: Ft): Ft {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** The point of a closed outline nearest p, and the side it is on. */
export function nearestOnOutline(p: Ft, poly: Ft[]): { at: Ft; side: number } {
  let best = { at: poly[0], side: 0, d: Infinity };
  poly.forEach((a, i) => {
    const q = nearestOnSegment(p, a, poly[(i + 1) % poly.length]);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < best.d) best = { at: q, side: i, d };
  });
  return { at: best.at, side: best.side };
}

/** The way into the outline across side `side`, in degrees. */
function inwardAngle(poly: Ft[], side: number): number {
  const a = poly[side], b = poly[(side + 1) % poly.length];
  // A clockwise or anticlockwise outline: the signed area says which normal points in.
  const turn = poly.reduce((t, p, i) => { const q = poly[(i + 1) % poly.length]; return t + p.x * q.y - q.x * p.y; }, 0);
  const nx = turn > 0 ? -(b.y - a.y) : b.y - a.y;
  const ny = turn > 0 ? b.x - a.x : -(b.x - a.x);
  return (Math.atan2(ny, nx) * 180) / Math.PI;
}

/** Where the ray from `from` toward `to` first leaves the outline, and on which side; null when it does not cross it. */
function exitPoint(from: Ft, to: Ft, poly: Ft[]): { at: Ft; side: number } | null {
  let best: { at: Ft; side: number; t: number } | null = null;
  const rx = to.x - from.x, ry = to.y - from.y;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const sx = b.x - a.x, sy = b.y - a.y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) return;
    const t = ((a.x - from.x) * sy - (a.y - from.y) * sx) / den;
    const u = ((a.x - from.x) * ry - (a.y - from.y) * rx) / den;
    if (t > 1e-9 && u >= 0 && u <= 1 && (!best || t < best.t)) best = { at: { x: from.x + t * rx, y: from.y + t * ry }, side: i, t };
  });
  return best;
}

/** The entrance (D-240): where someone put it, on the lot (else the house) outline; else on the side facing the address's street, where
 *  the line from the lot's middle to that street's nearest point crosses the outline. Null with no outline, or no street of the address. */
export function planEntrance(plan: EntrancePlan): Entrance | null {
  const outline = entranceOutline(plan);
  if (!outline) return null;
  const o = plan.center;
  const poly = outline.map((p) => toFeet(p, o));
  if (plan.entrance) {
    const { at, side } = nearestOnOutline(toFeet(plan.entrance.at, o), poly);
    return { at: fromFeet(at, o), angle: inwardAngle(poly, side), moved: true };
  }
  const street = addressStreet(plan.address, plan.streets ?? []);
  if (!street || street.points.length === 0) return null;
  const mid = { x: poly.reduce((t, p) => t + p.x, 0) / poly.length, y: poly.reduce((t, p) => t + p.y, 0) / poly.length };
  const line = street.points.map((p) => toFeet(p, o));
  let near = line[0];
  for (let i = 0; i + 1 < line.length; i++) {
    const q = nearestOnSegment(mid, line[i], line[i + 1]);
    if (Math.hypot(q.x - mid.x, q.y - mid.y) < Math.hypot(near.x - mid.x, near.y - mid.y)) near = q;
  }
  const hit = exitPoint(mid, near, poly) ?? nearestOnOutline(near, poly);
  return { at: fromFeet(hit.at, o), angle: inwardAngle(poly, hit.side), moved: false };
}
