/* The site plan grid's view (D-220): where the canvas looks, how close, and which way up. Pure maths, no DOM. Points are feet around the
   plan's origin (`convex/crm/lib/sitePlanFeet.ts`: x east, y south). The view is kept in the browser, never on the plan.

   On screen a point p lands at  canvas centre + scale × turn(angle) × (p − view centre), the turn clockwise in degrees. In SVG that is
   `translate(w/2 h/2) rotate(angle) scale(scale) translate(-cx -cy)`. */

import type { Ft } from "@/convex/crm/lib/sitePlanFeet";

export type View = { cx: number; cy: number; /** screen px per ft */ scale: number; /** degrees, clockwise */ angle: number };

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 120;
/** Grid lines closer than this many screen pixels are left out. */
export const MIN_LINE_GAP = 6;
/** With nothing to fit, or one point, the view shows at least this much ground (ft). */
const MIN_SPAN = 40;
/** The margin around a fitted property, as a share of its size on each side. */
const PAD = 0.08;

const rad = (d: number) => (d * Math.PI) / 180;
export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/** Turns a vector clockwise (on a y-down screen) by `deg`. */
function turn(x: number, y: number, deg: number): Ft {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { x: x * c - y * s, y: x * s + y * c };
}

export function ftToScreen(v: View, w: number, h: number, p: Ft): Ft {
  const r = turn(p.x - v.cx, p.y - v.cy, v.angle);
  return { x: w / 2 + v.scale * r.x, y: h / 2 + v.scale * r.y };
}

export function screenToFt(v: View, w: number, h: number, sx: number, sy: number): Ft {
  const r = turn((sx - w / 2) / v.scale, (sy - h / 2) / v.scale, -v.angle);
  return { x: v.cx + r.x, y: v.cy + r.y };
}

/** The view that shows all the points (the lot, the house, the drawing), padded, at `angle`. */
export function fitView(points: Ft[], w: number, h: number, angle = 0): View {
  if (!points.length) points = [{ x: 0, y: 0 }];
  const turned = points.map((p) => turn(p.x, p.y, angle));
  const xs = turned.map((p) => p.x);
  const ys = turned.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = Math.max(maxX - minX, MIN_SPAN) * (1 + 2 * PAD);
  const bh = Math.max(maxY - minY, MIN_SPAN) * (1 + 2 * PAD);
  const scale = clampScale(Math.min(Math.max(w, 1) / bw, Math.max(h, 1) / bh));
  const c = turn((minX + maxX) / 2, (minY + maxY) / 2, -angle);
  return { cx: c.x, cy: c.y, scale, angle };
}

/** Zooms by `factor` keeping the ground under the pointer (sx, sy) still. The scale stays within 0.5 to 120 px per ft. */
export function zoomAt(v: View, w: number, h: number, sx: number, sy: number, factor: number): View {
  const scale = clampScale(v.scale * factor);
  const under = screenToFt(v, w, h, sx, sy);
  const off = turn((sx - w / 2) / scale, (sy - h / 2) / scale, -v.angle);
  return { cx: under.x - off.x, cy: under.y - off.y, scale, angle: v.angle };
}

/** Moves the ground by a drag of (dx, dy) screen pixels. */
export function panBy(v: View, dx: number, dy: number): View {
  const off = turn(dx / v.scale, dy / v.scale, -v.angle);
  return { ...v, cx: v.cx - off.x, cy: v.cy - off.y };
}

/** The view angle that levels the lot's longest side, turning the least (−90° to 90°). 0 with no lot. */
export function squareToLot(parcel: Ft[]): number {
  if (parcel.length < 2) return 0;
  let best = 0;
  let angle = 0;
  for (let i = 0; i < parcel.length; i++) {
    const a = parcel[i];
    const b = parcel[(i + 1) % parcel.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > best) {
      best = len;
      angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    }
  }
  let out = -angle;
  while (out > 90) out -= 180;
  while (out <= -90) out += 180;
  return out === 0 ? 0 : out;
}

/** The grid spacings drawn at this scale: of 1, 5 and 10 ft, those at least 6 screen pixels apart. */
export function gridSteps(scale: number): number[] {
  return [1, 5, 10].filter((s) => s * scale >= MIN_LINE_GAP);
}

/** The grid's own frame: level with the screen at the view's angle, with the lot's reference corner at 0,0, so grid lines run through
 *  the corner and stay level when the view is squared to the lot. Snapping rounds in this frame. */
export function toGridFrame(p: Ft, angle: number, corner: Ft): Ft {
  return turn(p.x - corner.x, p.y - corner.y, angle);
}

export function fromGridFrame(q: Ft, angle: number, corner: Ft): Ft {
  const r = turn(q.x, q.y, -angle);
  return { x: r.x + corner.x, y: r.y + corner.y };
}

/** A view part of the way (t, 0 to 1) from a to b: zoom evenly, turn the short way round. For the buttons' short glide. */
export function lerpView(a: View, b: View, t: number): View {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const d = ((((b.angle - a.angle) % 360) + 540) % 360) - 180;
  return {
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
    scale: a.scale * (b.scale / a.scale) ** t,
    angle: a.angle + d * t,
  };
}

const BAR_FEET = [1, 2, 5, 10, 20, 50, 100, 200, 500];

/** The scale bar's length in feet: the round length nearest 100 screen pixels. */
export function scaleBarFeet(scale: number): number {
  let best = BAR_FEET[0];
  for (const f of BAR_FEET) if (Math.abs(f * scale - 100) < Math.abs(best * scale - 100)) best = f;
  return best;
}

/** Room left between the scale bar and the canvas's left and bottom edges (screen px). */
const BAR_MARGIN = 12;

/** The scale bar, lined up with the grid (user, 2026-12-13): its left end `x0` on a vertical grid line and `y` on a horizontal one, its
 *  length a whole number of the finest squares drawn (`step` ft each), nearest 100 screen pixels and within the canvas, with a tick at every
 *  grid line it crosses. All in screen pixels; `corner` is the lot's reference corner the grid runs through. With no grid drawn (zoomed far
 *  out) `step` is 0 and it is a plain bar of a round length. */
export function scaleBar(v: View, w: number, h: number, corner: Ft): { x0: number; x1: number; y: number; ticks: number[]; feet: number; step: number } {
  const step = gridSteps(v.scale)[0] ?? 0;
  if (!step) {
    const feet = scaleBarFeet(v.scale);
    const x0 = BAR_MARGIN;
    const x1 = x0 + feet * v.scale;
    return { x0, x1, y: h - BAR_MARGIN, ticks: [x0, x1], feet, step: 0 };
  }
  // The grid is drawn level with the screen: screen x = w/2 + scale × (grid x − c.x), and the same for y.
  const c = toGridFrame({ x: v.cx, y: v.cy }, v.angle, corner);
  const firstX = Math.ceil((c.x + (BAR_MARGIN - w / 2) / v.scale) / step - 1e-9) * step;
  const lastY = Math.floor((c.y + (h - BAR_MARGIN - h / 2) / v.scale) / step + 1e-9) * step;
  const x0 = w / 2 + v.scale * (firstX - c.x);
  const y = h / 2 + v.scale * (lastY - c.y);
  const room = w - BAR_MARGIN - x0;
  const all = [...new Set([step, ...BAR_FEET.filter((f) => f >= step && f % step === 0)])];
  const fits = all.filter((f) => f * v.scale <= room);
  const pool = fits.length ? fits : [step];
  let feet = pool[0];
  for (const f of pool) if (Math.abs(f * v.scale - 100) < Math.abs(feet * v.scale - 100)) feet = f;
  const ticks = Array.from({ length: Math.round(feet / step) + 1 }, (_, i) => x0 + i * step * v.scale);
  return { x0, x1: x0 + feet * v.scale, y, ticks, feet, step };
}

/** Feet and inches, to the nearest inch: 12.25 → 12' 3". */
export function feetLabel(ft: number): string {
  const inches = Math.round(Math.abs(ft) * 12);
  const sign = ft < 0 && inches > 0 ? "-" : "";
  return `${sign}${Math.floor(inches / 12)}' ${inches % 12}"`;
}

/** A view read back from the browser's storage, or null if it is missing or not a view. */
export function parseView(s: string | null): View | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s) as Record<string, unknown>;
    const n = (k: string) => (typeof v?.[k] === "number" && Number.isFinite(v[k]) ? (v[k] as number) : null);
    const cx = n("cx"), cy = n("cy"), scale = n("scale"), angle = n("angle");
    if (cx === null || cy === null || scale === null || angle === null || scale <= 0) return null;
    return { cx, cy, scale: clampScale(scale), angle };
  } catch {
    return null;
  }
}
