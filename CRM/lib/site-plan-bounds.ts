/* Nothing outside the property lines (D-220, user 2026-12-13). Pure maths in feet (x east, y south) around the plan's origin, for the grid
   editor: a point taken past the lot line stops at the nearest point on it, and a moved selection stops where its first point reaches the
   line, so shapes keep their form. A lot of fewer than 3 points is no lot: no limit. Data already outside stays where it is and may come in,
   but not go further out. */

import type { Ft } from "../../convex/crm/lib/sitePlanFeet";

/** On the line counts as inside: a point within a millionth of a foot of it. */
const EPS = 1e-6;

function nearestOnSegment(p: Ft, a: Ft, b: Ft): Ft {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** The nearest point on the lot line, and how far it is. */
function nearestOnLot(p: Ft, lot: Ft[]): { at: Ft; d: number } {
  let best = lot[0];
  let d = Infinity;
  for (let i = 0; i < lot.length; i++) {
    const q = nearestOnSegment(p, lot[i], lot[(i + 1) % lot.length]);
    const n = Math.hypot(q.x - p.x, q.y - p.y);
    if (n < d) { d = n; best = q; }
  }
  return { at: best, d };
}

/** Strictly inside by the even-odd rule. */
function within(p: Ft, lot: Ft[]): boolean {
  let inside = false;
  for (let i = 0, j = lot.length - 1; i < lot.length; j = i++) {
    const a = lot[i];
    const b = lot[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** How far outside the lot a point is: 0 inside or on the line. */
function outside(p: Ft, lot: Ft[]): number {
  if (within(p, lot)) return 0;
  const d = nearestOnLot(p, lot).d;
  return d <= EPS ? 0 : d;
}

/** Whether a lot limits anything: at least 3 points. */
export const hasLot = (lot: Ft[] | null | undefined): lot is Ft[] => !!lot && lot.length >= 3;

/** Whether a point is inside the lot or on its line (always, with no lot). A row's plants past the line are left out (D-229). */
export const insideLot = (p: Ft, lot: Ft[]): boolean => !hasLot(lot) || outside(p, lot) === 0;

/** A point kept inside the lot: one past the line stops at the nearest point on it. */
export function clampToLot(p: Ft, lot: Ft[]): Ft {
  if (!hasLot(lot) || outside(p, lot) === 0) return p;
  return nearestOnLot(p, lot).at;
}

/** Where (0 to 1) the move of p by d crosses each side of the lot, after the start. */
function crossings(p: Ft, d: Ft, lot: Ft[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < lot.length; i++) {
    const a = lot[i];
    const b = lot[(i + 1) % lot.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-12) continue; // Parallel: sliding along a side never crosses it.
    const s = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den;
    const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
    if (s > 1e-9 && s < 1 && u >= -1e-9 && u <= 1 + 1e-9) out.push(s);
  }
  return out.sort((x, y) => x - y);
}

/** How much (0 to 1) of the move one point may make. */
function share(p: Ft, d: Ft, lot: Ft[]): number {
  const at = (t: number) => ({ x: p.x + t * d.x, y: p.y + t * d.y });
  const start = outside(p, lot);
  if (start > 0) {
    // Already outside (data from before): it may come in, but not end further out.
    return outside(at(1), lot) <= start + EPS ? 1 : 0;
  }
  // Walk the pieces between crossings: the move stops at the start of the first piece that runs outside.
  let prev = 0;
  for (const s of [...crossings(p, d, lot), 1]) {
    if (outside(at((prev + s) / 2), lot) > 0) return prev;
    prev = s;
  }
  return 1;
}

/** The move `d` cut short, the same for every point, so that every point of the selection stays inside the lot. */
export function limitMove(points: Ft[], d: Ft, lot: Ft[]): Ft {
  if (!hasLot(lot) || !points.length || (d.x === 0 && d.y === 0)) return d;
  let t = 1;
  for (const p of points) {
    t = Math.min(t, share(p, d, lot));
    if (t === 0) break;
  }
  return t === 1 ? d : { x: d.x * t, y: d.y * t };
}
