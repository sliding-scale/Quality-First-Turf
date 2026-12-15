/* The site plan's Shape tool (D-235): a square, rectangle or circle of a typed size, placed with one tap. The shape is an ordinary area
   once placed; a circle is a many-sided outline, so sizes, the sheet, plant rows and "items inside" read it like any other area.
   Pure TypeScript, so it can be tested. */

import type { Ft } from "../../convex/crm/lib/sitePlanFeet";

export type ShapeKind = "square" | "rectangle" | "circle";
export type ShapeSize = { kind: ShapeKind; a: string; b: string };

/** The largest size a shape takes, in feet (a side, a length or a diameter). */
export const MAX_SHAPE_FT = 500;
/** How many sides a circle is drawn with. */
export const CIRCLE_SIDES = 48;

/** A typed size in feet ("4", "4.5"), or null when it is blank, not above 0 or over the limit. */
export function parseSize(s: string): number | null {
  const t = s.trim();
  if (!/^\d*\.?\d+$/.test(t) && !/^\d+\.$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= MAX_SHAPE_FT ? n : null;
}

/** Which of the shape's fields are wrong: `a` (side, length or diameter) and, for a rectangle, `b` (width). */
export function sizeFaults(s: ShapeSize): { a: boolean; b: boolean } {
  return { a: parseSize(s.a) === null, b: s.kind === "rectangle" && parseSize(s.b) === null };
}

/** The shape's corners in feet around `centre`, straight with the grid on screen: the canvas turns the plan by `angle` degrees, so the
 *  shape is turned back by it. Null when a size is wrong. A rectangle's length runs across the screen, its width up and down. */
export function shapePoints(s: ShapeSize, centre: Ft, angle: number): Ft[] | null {
  const a = parseSize(s.a);
  const b = s.kind === "rectangle" ? parseSize(s.b) : a;
  if (a === null || b === null) return null;
  let local: Ft[];
  if (s.kind === "circle") {
    const r = a / 2;
    local = Array.from({ length: CIRCLE_SIDES }, (_, i) => {
      const t = (2 * Math.PI * i) / CIRCLE_SIDES;
      return { x: r * Math.cos(t), y: r * Math.sin(t) };
    });
  } else {
    const w = a / 2, h = b / 2;
    local = [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }];
  }
  const t = (-angle * Math.PI) / 180;
  const cos = Math.cos(t), sin = Math.sin(t);
  return local.map((p) => ({ x: centre.x + p.x * cos - p.y * sin, y: centre.y + p.x * sin + p.y * cos }));
}

/** "4 × 4 ft square", "10 × 6 ft rectangle", "8 ft circle", for the hint while placing. */
export function shapeLabel(s: ShapeSize): string {
  const n = (v: string) => String(parseSize(v) ?? "?");
  if (s.kind === "circle") return `${n(s.a)} ft circle`;
  if (s.kind === "square") return `${n(s.a)} × ${n(s.a)} ft square`;
  return `${n(s.a)} × ${n(s.b)} ft rectangle`;
}
