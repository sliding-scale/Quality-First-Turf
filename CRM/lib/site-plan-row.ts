/* Plants in a row at a set spacing (D-229). Pure maths in feet (x east, y south) for the grid editor's Row tool: the points along a dragged
   line, a side of a drawn area moved inward so the row sits inside the planter, the side nearest a tap, and the spacing field's rules.
   Relative imports, so the tests resolve them without the app's `@/` alias. */

import type { Ft } from "../../convex/crm/lib/sitePlanFeet";
import { MAX_ITEMS } from "./site-plan-edit";

/** The widest spacing the field takes, in feet. */
export const MAX_SPACING = 100;
/** A length a whisker under a whole number of spacings still counts as whole (0.3 / 0.1 is 2.9999…). */
const EPS = 1e-9;

/** The points of a row from `a` to `b`, `spacing` feet apart, or null for a spacing that is not above 0.
 *  By default the first and last sit half a spacing in from each end and the row is centred: floor(length / spacing) of them (10 ft at
 *  2.5 ft is 4). With `bothEnds` the first and last sit on the ends: one more (10 ft is 5), spread evenly, so never closer than asked.
 *  A line shorter than one spacing (or of no length) gets one, in the middle. At most `max` points. */
export function rowPoints(a: Ft, b: Ft, spacing: number, bothEnds: boolean, max: number = MAX_ITEMS): Ft[] | null {
  if (!Number.isFinite(spacing) || spacing <= 0) return null;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const at = (d: number): Ft => (len === 0 ? { x: a.x, y: a.y } : { x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len });
  const whole = Math.floor(len / spacing + EPS);
  if (whole < 1) return [at(len / 2)].slice(0, Math.max(0, max));
  const out: Ft[] = [];
  if (bothEnds) {
    const n = Math.min(whole + 1, max);
    const step = len / whole;
    for (let i = 0; i < n; i++) out.push(at(i * step));
  } else {
    const n = Math.min(whole, max);
    const start = (len - (whole - 1) * spacing) / 2;
    for (let i = 0; i < n; i++) out.push(at(start + i * spacing));
  }
  return out;
}

/** Twice the signed area: above 0 when the inside lies to the left of each side, as (-dy, dx) points. */
function signedArea2(poly: Ft[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s;
}

/** Side `index` of a closed area (from corner `index` to the next), moved `inset` feet inward, whichever way round the area was drawn. */
export function edgeRow(poly: Ft[], index: number, inset: number): { a: Ft; b: Ft } {
  const p = poly[index];
  const q = poly[(index + 1) % poly.length];
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  if (len === 0 || inset === 0) return { a: { ...p }, b: { ...q } };
  const left = { x: -(q.y - p.y) / len, y: (q.x - p.x) / len };
  const sign = signedArea2(poly) >= 0 ? 1 : -1;
  const n = { x: left.x * sign * inset, y: left.y * sign * inset };
  return { a: { x: p.x + n.x, y: p.y + n.y }, b: { x: q.x + n.x, y: q.y + n.y } };
}

function distToSegment(p: Ft, a: Ft, b: Ft): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** The side of a closed area nearest `p`, within `tolerance` feet: which area (`poly`) and which side (`index`), or null. */
export function nearestSide(polys: Ft[][], p: Ft, tolerance: number): { poly: number; index: number } | null {
  let best: { poly: number; index: number } | null = null;
  let d = tolerance;
  polys.forEach((poly, pi) => {
    if (poly.length < 3) return;
    for (let i = 0; i < poly.length; i++) {
      const n = distToSegment(p, poly[i], poly[(i + 1) % poly.length]);
      if (n <= d) { d = n; best = { poly: pi, index: i }; }
    }
  });
  return best;
}

/** The spacing field as typed (D-038): digits and one point, five characters at most. */
export const cleanSpacing = (s: string) => s.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 5);

/** A typed spacing in feet, or null unless it is above 0 and at most MAX_SPACING. */
export function parseSpacing(s: string): number | null {
  const t = s.trim();
  if (!/\d/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= MAX_SPACING ? n : null;
}
