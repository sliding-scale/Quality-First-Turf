/* The site plan's shapes (D-235, drawn by dragging since D-239): a square, rectangle or circle drawn from one corner to the opposite one.
   The shape is an ordinary area once placed; a circle is a many-sided outline, so sizes, the sheet, plant rows and "items inside" read it
   like any other area. Pure TypeScript, so it can be tested. */

import type { Ft } from "../../convex/crm/lib/sitePlanFeet";

export type ShapeKind = "square" | "rectangle" | "circle";

export const SHAPE_NAME: Record<ShapeKind, string> = { square: "Square", rectangle: "Rectangle", circle: "Circle" };
/** How many sides a circle is drawn with. */
export const CIRCLE_SIDES = 48;
/** Under this many feet across, a drag places nothing. */
export const MIN_SHAPE_FT = 0.5;

const turn = (p: Ft, deg: number): Ft => {
  const t = (deg * Math.PI) / 180;
  return { x: p.x * Math.cos(t) - p.y * Math.sin(t), y: p.x * Math.sin(t) + p.y * Math.cos(t) };
};

/** The shape dragged from corner `a` to corner `b` (feet), straight with the grid on screen: the canvas turns the plan by `angle` degrees,
 *  so the corners are squared up in the screen's frame. A square keeps its sides equal (the longer drag wins); a circle fills the square
 *  between the corners. `width` and `height` are its sides across and up the screen (a circle's are its diameter); `area` in sq ft. */
export function dragShape(kind: ShapeKind, a: Ft, b: Ft, angle: number): { points: Ft[]; width: number; height: number; area: number } {
  const sa = turn(a, angle);
  const sb = turn(b, angle);
  let dx = sb.x - sa.x;
  let dy = sb.y - sa.y;
  if (kind !== "rectangle") {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * s;
    dy = (dy < 0 ? -1 : 1) * s;
  }
  const width = Math.abs(dx), height = Math.abs(dy);
  let local: Ft[];
  if (kind === "circle") {
    const c = { x: sa.x + dx / 2, y: sa.y + dy / 2 };
    local = Array.from({ length: CIRCLE_SIDES }, (_, i) => {
      const t = (2 * Math.PI * i) / CIRCLE_SIDES;
      return { x: c.x + (width / 2) * Math.cos(t), y: c.y + (width / 2) * Math.sin(t) };
    });
  } else {
    local = [sa, { x: sa.x + dx, y: sa.y }, { x: sa.x + dx, y: sa.y + dy }, { x: sa.x, y: sa.y + dy }];
  }
  const area = kind === "circle" ? Math.PI * (width / 2) ** 2 : width * height;
  return { points: local.map((p) => turn(p, -angle)), width, height, area };
}

/** "16 sq ft", rounded to whole square feet (one decimal under 10). */
export const areaLabel = (sqft: number) => `${sqft < 10 ? Math.round(sqft * 10) / 10 : Math.round(sqft).toLocaleString("en-US")} sq ft`;
