/* The site plan grid editor's edits (D-220): pure functions from one version of the plan to the next, so undo is a stack of versions and
   every tool is tested without a browser. Points stay latitude/longitude; moves and offsets are in feet around the plan's origin
   (convex/crm/lib/sitePlanFeet.ts: x east, y south). Relative imports, so the tests resolve them without the app's `@/` alias. */

import { fromFeet, toFeet, type Ft } from "../../convex/crm/lib/sitePlanFeet";
import type { LatLng } from "../../convex/crm/lib/sitePlanGeo";
import type { Shape } from "../components/site-plan-canvas";
import { snapPoint, type Target } from "./site-plan-snap";
import { fromGridFrame, toGridFrame } from "./site-plan-view";

export type PlanHouse = { points: LatLng[]; source: "osm" | "drawn" } | null;
/** A placed item as `sitePlan.save` takes it (`assetId` is the item list row's id). */
export type PlanItem = { id: string; assetId: string; at: LatLng; rotation: number; place?: string };
/** `entrance`: the house's entrance where someone moved it (D-240); null or absent, it is worked out from the street. */
export type EditDoc = { shapes: Shape[]; house: PlanHouse; items: PlanItem[]; entrance?: { at: LatLng } | null };
/** What Copy keeps: whole items and shapes (never the house). */
export type Clip = { items: PlanItem[]; shapes: Shape[] };

/** The save's limits (convex/crm/sitePlan.ts). */
export const MAX_ITEMS = 2000;
export const MAX_AREAS = 26;
export const MAX_SHAPES = 40;

const uuid = () => crypto.randomUUID();
const wrap = (deg: number) => {
  if (!Number.isFinite(deg)) return 0;
  const d = ((deg % 360) + 360) % 360;
  // -0 and 360 from rounding both read as 0.
  return d >= 360 || Object.is(d, -0) ? 0 : d;
};
const shift = (p: LatLng, d: Ft, origin: LatLng): LatLng => {
  const f = toFeet(p, origin);
  return fromFeet({ x: f.x + d.x, y: f.y + d.y }, origin);
};

/** One new item of `assetId` at each point, unturned, up to the 2,000-item limit. */
export function placeItems(doc: EditDoc, assetId: string, at: LatLng[], newId: () => string = uuid): EditDoc {
  const room = Math.max(0, MAX_ITEMS - doc.items.length);
  if (!room || !at.length) return doc;
  return { ...doc, items: [...doc.items, ...at.slice(0, room).map((p) => ({ id: newId(), assetId, at: p, rotation: 0 }))] };
}

/** Moves the selected items, shapes and house by `d` feet. A moved house becomes a drawn one. */
export function moveSelection(doc: EditDoc, ids: string[], d: Ft, origin: LatLng): EditDoc {
  const sel = new Set(ids);
  if (!sel.size || (d.x === 0 && d.y === 0)) return doc;
  return {
    shapes: doc.shapes.map((s) => (sel.has(s.id) ? { ...s, points: s.points.map((p) => shift(p, d, origin)) } : s)),
    house: doc.house && sel.has("house") ? { points: doc.house.points.map((p) => shift(p, d, origin)), source: "drawn" } : doc.house,
    items: doc.items.map((i) => (sel.has(i.id) ? { ...i, at: shift(i.at, d, origin) } : i)),
  };
}

/** Moves one corner of a shape, or of the house (which then becomes a drawn one). */
export function moveCorner(doc: EditDoc, shapeId: string, index: number, p: LatLng): EditDoc {
  const moved = (points: LatLng[]) => points.map((q, i) => (i === index ? p : q));
  if (shapeId === "house") return doc.house ? { ...doc, house: { points: moved(doc.house.points), source: "drawn" } } : doc;
  return { ...doc, shapes: doc.shapes.map((s) => (s.id === shapeId ? { ...s, points: moved(s.points) } : s)) };
}

/** Turns the selected items by `deg` (clockwise), kept in [0, 360). */
export function rotateItems(doc: EditDoc, ids: string[], deg: number): EditDoc {
  const sel = new Set(ids);
  return { ...doc, items: doc.items.map((i) => (sel.has(i.id) ? { ...i, rotation: wrap(i.rotation + deg) } : i)) };
}

/** Sets the selected items' rotation (typed or from the handle), kept in [0, 360). */
export function setItemRotation(doc: EditDoc, ids: string[], deg: number): EditDoc {
  const sel = new Set(ids);
  return { ...doc, items: doc.items.map((i) => (sel.has(i.id) ? { ...i, rotation: wrap(deg) } : i)) };
}

/** Removes the selected items and shapes, and the house if it is selected. */
export function deleteSelection(doc: EditDoc, ids: string[]): EditDoc {
  const sel = new Set(ids);
  return {
    shapes: doc.shapes.filter((s) => !sel.has(s.id)),
    house: sel.has("house") ? null : doc.house,
    items: doc.items.filter((i) => !sel.has(i.id)),
  };
}

/** Copies of the clipboard's items and shapes, moved by `offset` feet, with new ids; within the save's limits (26 areas, 40 shapes,
 *  2,000 items). Returns the new ids, which become the selection. */
export function pasteCopies(doc: EditDoc, clip: Clip, offset: Ft, origin: LatLng, newId: () => string = uuid): { doc: EditDoc; ids: string[] } {
  const ids: string[] = [];
  const shapes = [...doc.shapes];
  for (const s of clip.shapes) {
    if (shapes.length >= MAX_SHAPES) break;
    if (s.kind === "area" && shapes.filter((x) => x.kind === "area").length >= MAX_AREAS) continue;
    const id = newId();
    ids.push(id);
    shapes.push({ ...s, id, points: s.points.map((p) => shift(p, offset, origin)) });
  }
  const items = [...doc.items];
  for (const i of clip.items) {
    if (items.length >= MAX_ITEMS) break;
    const id = newId();
    ids.push(id);
    items.push({ ...i, id, at: shift(i.at, offset, origin) });
  }
  return { doc: { ...doc, shapes, items }, ids };
}

/** The selected items and shapes (never the house), as a clipboard. */
export function copySelection(doc: EditDoc, ids: string[]): Clip {
  const sel = new Set(ids);
  return { items: doc.items.filter((i) => sel.has(i.id)), shapes: doc.shapes.filter((s) => sel.has(s.id)) };
}

/** Copies of the selection `offset` feet away (1 ft east and south by default). */
export function duplicate(doc: EditDoc, ids: string[], offset: Ft = { x: 1, y: 1 }, origin: LatLng, newId: () => string = uuid): { doc: EditDoc; ids: string[] } {
  return pasteCopies(doc, copySelection(doc, ids), offset, origin, newId);
}

/** An item's own place, chosen by hand for an item outside every area; null clears it. */
export function setItemPlace(doc: EditDoc, id: string, place: string | null): EditDoc {
  return {
    ...doc,
    items: doc.items.map((i) => {
      if (i.id !== id) return i;
      const rest = { ...i };
      delete rest.place;
      return place ? { ...rest, place } : rest;
    }),
  };
}

/** An item's position in feet from the lot's reference corner (x east, y south), as the panel shows and types it. */
export function itemPosition(item: PlanItem, origin: LatLng, corner: Ft): Ft {
  const f = toFeet(item.at, origin);
  return { x: f.x - corner.x, y: f.y - corner.y };
}

export function setItemPosition(doc: EditDoc, id: string, rel: Ft, origin: LatLng, corner: Ft): EditDoc {
  const at = fromFeet({ x: corner.x + rel.x, y: corner.y + rel.y }, origin);
  return { ...doc, items: doc.items.map((i) => (i.id === id ? { ...i, at } : i)) };
}

/** What a point can snap to: the corners and sides of the lot, the house and the shapes, and the other items' centres; leaving out
 *  whatever is being moved (`skip`: shape and item ids, "house"). In feet. */
export function snapTargets(doc: EditDoc, parcel: LatLng[] | null, origin: LatLng, skip: Set<string> = new Set()): Target {
  const corners: Ft[] = [];
  const edges: [Ft, Ft][] = [];
  const add = (points: LatLng[], closed: boolean) => {
    const f = points.map((p) => toFeet(p, origin));
    corners.push(...f);
    for (let i = 0; i + 1 < f.length; i++) edges.push([f[i], f[i + 1]]);
    if (closed && f.length > 2) edges.push([f[f.length - 1], f[0]]);
  };
  if (parcel?.length) add(parcel, true);
  if (doc.house && !skip.has("house")) add(doc.house.points, true);
  for (const s of doc.shapes) if (!skip.has(s.id)) add(s.points, s.closed);
  const centres = doc.items.filter((i) => !skip.has(i.id)).map((i) => toFeet(i.at, origin));
  return { corners, edges, centres };
}

/** Snaps a point (feet) in the grid as drawn: level with the screen at the view's `angle`, through the reference `corner`. Corners and
 *  sides win over the grid; other items' centres line up with a guide. */
export function snapInGrid(
  p: Ft,
  t: Target,
  o: { tolerance: number; grid: number; on: boolean; angle: number; corner: Ft },
): { at: Ft; guide: { from: Ft; to: Ft } | null } {
  if (!o.on) return { at: p, guide: null };
  const into = (q: Ft) => toGridFrame(q, o.angle, o.corner);
  const back = (q: Ft) => fromGridFrame(q, o.angle, o.corner);
  const r = snapPoint(
    into(p),
    { corners: t.corners.map(into), edges: t.edges.map(([a, b]) => [into(a), into(b)] as [Ft, Ft]), centres: t.centres.map(into) },
    o,
  );
  return { at: back(r.at), guide: r.guide && { from: back(r.guide.from), to: back(r.guide.to) } };
}

/** The items (by their centre) and shapes (every corner) inside a box, in whatever plane `project` maps points to (screen pixels). */
export function idsInBox(doc: EditDoc, box: { x0: number; y0: number; x1: number; y1: number }, project: (p: LatLng) => Ft): string[] {
  const [x0, x1] = box.x0 < box.x1 ? [box.x0, box.x1] : [box.x1, box.x0];
  const [y0, y1] = box.y0 < box.y1 ? [box.y0, box.y1] : [box.y1, box.y0];
  const inside = (p: LatLng) => {
    const q = project(p);
    return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
  };
  return [
    ...doc.shapes.filter((s) => s.points.length > 0 && s.points.every(inside)).map((s) => s.id),
    ...doc.items.filter((i) => inside(i.at)).map((i) => i.id),
  ];
}

/** The plan without the copies of items that are no longer in the business's item list (`known`: every row's id, active or inactive), and
 *  how many were dropped. The save refuses an item it cannot find, so without this one deleted row would stop every later save. The plan
 *  comes back as the same object when nothing is dropped. */
export function withKnownItems(doc: EditDoc, known: Set<string>): { doc: EditDoc; dropped: number } {
  const items = doc.items.filter((i) => known.has(i.assetId));
  return items.length === doc.items.length ? { doc, dropped: 0 } : { doc: { ...doc, items }, dropped: doc.items.length - items.length };
}

/** Every point a move of the selection carries, in feet: the selected shapes' and house's corners and the selected items' centres. What
 *  `limitMove` keeps inside the lot. */
export function selectionPoints(doc: EditDoc, ids: string[], origin: LatLng): Ft[] {
  const sel = new Set(ids);
  const out: Ft[] = [];
  for (const s of doc.shapes) if (sel.has(s.id)) for (const p of s.points) out.push(toFeet(p, origin));
  if (doc.house && sel.has("house")) for (const p of doc.house.points) out.push(toFeet(p, origin));
  for (const i of doc.items) if (sel.has(i.id)) out.push(toFeet(i.at, origin));
  return out;
}

/** Clear everything (D-220): every area, driveway, property line and placed item goes; the house stays (the lot is not in the doc). */
export function clearPlan(doc: EditDoc): EditDoc {
  return { shapes: [], house: doc.house, items: [] };
}
