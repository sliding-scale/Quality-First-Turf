/* Snapping, nudging, rows and rotation for the site plan grid (D-220). Pure feet maths, no DOM. */
import type { Ft } from "@/convex/crm/lib/sitePlanFeet";

export type Target = { corners: Ft[]; edges: [Ft, Ft][]; centres: Ft[] };

const dist = (a: Ft, b: Ft) => Math.hypot(a.x - b.x, a.y - b.y);

function nearestOnSegment(p: Ft, a: Ft, b: Ft): Ft {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return a;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Corner, then edge, then grid. Centres of other items add a guide line when x or y lines up within the tolerance. */
export function snapPoint(
  p: Ft,
  t: Target,
  o: { tolerance: number; grid: number; on: boolean },
): { at: Ft; guide: { from: Ft; to: Ft } | null } {
  if (!o.on) return { at: p, guide: null };
  let at: Ft | null = null;
  let lockX = false;
  let lockY = false;
  let best = o.tolerance;
  for (const c of t.corners) {
    const d = dist(p, c);
    if (d <= best) {
      best = d;
      at = c;
      lockX = lockY = true;
    }
  }
  if (!at) {
    best = o.tolerance;
    for (const [a, b] of t.edges) {
      const q = nearestOnSegment(p, a, b);
      const d = dist(p, q);
      if (d <= best) {
        best = d;
        at = q;
        const vertical = a.x === b.x;
        const horizontal = a.y === b.y;
        lockX = vertical || !horizontal;
        lockY = horizontal || !vertical;
      }
    }
  }
  if (!at) at = o.grid > 0 ? { x: Math.round(p.x / o.grid) * o.grid, y: Math.round(p.y / o.grid) * o.grid } : p;

  let guide: { from: Ft; to: Ft } | null = null;
  let gx = o.tolerance;
  let gy = o.tolerance;
  let cx: Ft | null = null;
  let cy: Ft | null = null;
  for (const c of t.centres) {
    if (!lockX && Math.abs(c.x - at.x) <= gx) {
      gx = Math.abs(c.x - at.x);
      cx = c;
    }
    if (!lockY && Math.abs(c.y - at.y) <= gy) {
      gy = Math.abs(c.y - at.y);
      cy = c;
    }
  }
  if (cx && gx <= gy) {
    at = { x: cx.x, y: at.y };
    guide = { from: cx, to: { x: cx.x, y: at.y } };
  } else if (cy) {
    at = { x: at.x, y: cy.y };
    guide = { from: cy, to: { x: at.x, y: cy.y } };
  }
  return { at, guide };
}

/** Arrow 1 ft, Shift 5 ft, Alt/Option 1 in. */
export function nudgeStep(key: { shift: boolean; alt: boolean }): number {
  return key.alt ? 1 / 12 : key.shift ? 5 : 1;
}

/** 15 degree steps unless free; the result is in [0, 360). */
export function rotateSnap(deg: number, free: boolean): number {
  const d = free ? deg : Math.round(deg / 15) * 15;
  return ((d % 360) + 360) % 360;
}
