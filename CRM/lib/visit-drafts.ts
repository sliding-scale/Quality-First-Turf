/* The visit worksheet's drafts (D-172): what the screen edits, and what it sends when saved. Pure TypeScript, so it can be tested. */

import type { Id } from "../../convex/_generated/dataModel";
import { lengthByWidth, sectionSize, type VisitAreaInput } from "../../convex/crm/lib/visitData";
import { grassService, grassUsesLinearFeet } from "../../convex/shared/discovery";
export type Photo = { id: Id<"_storage">; url: string };
export type SectionDraft = { id: string; name: string; length: string; width: string; size: string; photos: Photo[]; planShapeId?: string };
export type Draft = {
  id: string; label: string; service: string; installType: string; product: string; length: string; width: string; quantity: string; notes: string; photos: Photo[];
  sections: SectionDraft[];
};
export type ServerArea = {
  id: string; label: string; service: string; installType: string; product: string; length: number | null; width: number | null; quantity: number | null; notes: string;
  photos: Photo[]; sections: { id: string; name: string; length: number | null; width: number | null; size: number | null; photos: Photo[]; planShapeId?: string }[];
};

/** Digits and one decimal point, so a wrong character never lands (D-038). */
export const cleanNumber = (s: string) => s.replace(/[^\d.]/g, "").replace(/^(\d*\.?\d*).*$/, "$1");
const toNumber = (s: string): number | null => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
export const newId = (p = "a") => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const text = (n: number | null) => (n === null ? "" : String(n));

/** How a location's areas are measured (user, 2026-12-04): each service its own way, so an area shows only that measure.
 *  `area`: L x W = sq ft. `length`: one length in lin ft. `count`: a quantity per area. `location`: one Quantity for the whole location and
 *  no areas A, B, C (lighting, sold by the piece or the foot; grass repair and replacement). */
export type Measure = "area" | "length" | "count" | "location";
const BY_LENGTH = new Set(["Underground", "Retaining Walls", "Planter Walls"]);
const BY_COUNT = new Set(["Fire Pits", "Bar & Bbq", "Irrigation", "Planting"]);
export function measureOf(a: { service: string; installType: string; product: string }): Measure {
  if (a.service === "Low Voltage Lighting") return "location";
  if (a.service === grassService && (a.installType === "Artificial Grass Repair" || a.installType === "Artificial Grass Replacement")) return "location";
  if (BY_LENGTH.has(a.service) || (a.service === grassService && grassUsesLinearFeet(a.installType, a.product))) return "length";
  if (BY_COUNT.has(a.service)) return "count";
  return "area";
}

/** Measured for the whole location: one Quantity field and no areas A, B, C. */
export const countMeasured = (service: string, installType: string) => measureOf({ service, installType, product: "" }) === "location";

/** Measured along its length (Underground, walls, a turf strip): each area is one length, with no width. */
export const linearMeasured = (a: { service: string; installType: string; product: string }) => measureOf(a) === "length";

/** Each area counted (fire pits, plants): one Quantity per area. */
export const countedAreas = (a: { service: string; installType: string; product: string }) => measureOf(a) === "count";

export const toDrafts = (areas: ServerArea[]): Draft[] =>
  areas.map((a) => ({
    ...a, length: text(a.length), width: text(a.width),
    // A counted location saved with only L x W keeps that size as its quantity, as the quote read it.
    quantity: text(a.quantity ?? (countMeasured(a.service, a.installType) && a.length !== null && a.width !== null ? lengthByWidth(a.length, a.width) : null)),
    // A size worked out from L x W is shown, not typed, so it stays blank here.
    sections: a.sections.map((s) => ({ id: s.id, name: s.name, length: text(s.length), width: text(s.width), size: s.length !== null && s.width !== null ? "" : text(s.size), photos: s.photos, ...(s.planShapeId ? { planShapeId: s.planShapeId } : {}) })),
  }));

export function asInput(d: Draft): VisitAreaInput {
  const own = { id: d.id, label: d.label, service: d.service, installType: d.installType, product: d.product, notes: d.notes, photoIds: d.photos.map((p) => p.id) };
  if (countMeasured(d.service, d.installType)) {
    // Areas are hidden for a counted service: their photos move to the location, and their total fills an empty quantity.
    const photoIds = [...new Set([...own.photoIds, ...d.sections.flatMap((s) => s.photos.map((p) => p.id))])];
    const sizes = d.sections.map(sizeOf).filter((n): n is number => n !== null);
    const quantity = toNumber(d.quantity) ?? (sizes.length ? addUp(sizes) : null);
    return { ...own, photoIds, length: null, width: null, quantity };
  }
  const linear = linearMeasured(d);
  const counted = countedAreas(d);
  return {
    ...own, length: null, width: null, quantity: null,
    sections: d.sections.map((s) => {
      const link = s.planShapeId ? { planShapeId: s.planShapeId } : {};
      const both = toNumber(s.length) !== null && toNumber(s.width) !== null;
      // A length run has one number; an area measured L x W sends no size of its own, so it matches what the server stores.
      if (counted) return { id: s.id, name: s.name.trim(), length: null, width: null, size: toNumber(s.size), photoIds: s.photos.map((p) => p.id), ...link };
      if (linear) return { id: s.id, name: s.name.trim(), length: null, width: null, size: toNumber(s.size) ?? toNumber(s.length), photoIds: s.photos.map((p) => p.id), ...link };
      return { id: s.id, name: s.name.trim(), length: toNumber(s.length), width: toNumber(s.width), size: both ? null : toNumber(s.size), photoIds: s.photos.map((p) => p.id), ...link };
    }),
  };
}

/** A new location of a service, with one empty area A. */
export const newLocation = (service: string): Draft => ({
  id: newId(), label: "", service, installType: "", product: "", length: "", width: "", quantity: "", notes: "", photos: [],
  sections: [{ id: newId("s"), name: "", length: "", width: "", size: "", photos: [] }],
});


export function sizeOf(s: SectionDraft) { return sectionSize({ length: toNumber(s.length), width: toNumber(s.width), size: toNumber(s.size) }); }
/** An area's size in its location's measure: a length or a count is the one number typed, never L x W. */
export function areaSize(a: Draft, s: SectionDraft): number | null {
  const m = measureOf(a);
  if (m === "count") return toNumber(s.size);
  if (m === "length") return toNumber(s.size) ?? toNumber(s.length);
  return sizeOf(s);
}
/** The unit after a number: none for a count ("Total 3"). */
export const unitOf = (a: Draft) => ({ location: "total", length: "lin ft", count: "", area: "sq ft" })[measureOf(a)];
/** Sizes added without floating-point tails. */
export const addUp = (sizes: number[]) => Number(sizes.reduce((x, y) => x + y, 0).toPrecision(12));
/** The location's total, or null when nothing has a size. */
export function locationTotal(a: Draft): number | null {
  if (countMeasured(a.service, a.installType)) return toNumber(a.quantity);
  const sizes = a.sections.map((s) => areaSize(a, s)).filter((n): n is number => n !== null);
  return sizes.length ? addUp(sizes) : null;
}

/** A number typed that is not above 0. */
export const badNumber = (v: string) => v.trim() !== "" && !(Number(v) > 0);
/** What is wrong with an area's fields, for the red state on submit (D-035): only one of L and W, or a 0. */
export function sectionFaults(a: Draft, s: SectionDraft) {
  if (linearMeasured(a) || countedAreas(a)) return { length: false, width: false, size: badNumber(s.size) };
  const pair = (s.length.trim() === "") !== (s.width.trim() === "");
  return { length: pair || badNumber(s.length), width: pair || badNumber(s.width), size: badNumber(s.size) };
}
export const badSection = (a: Draft, s: SectionDraft) => { const f = sectionFaults(a, s); return f.length || f.width || f.size; };
/** The id of an area's field on the page, unique across visits. */
export const fieldId = (visitId: string, areaId: string, sectionId: string, field: string) => `vs-${visitId}-${areaId}-${sectionId}-${field}`;

/** The promise's answer, or an error with `message` if none comes within `ms`. A Convex call made while the connection is down waits until it
 *  returns, so an upload needs a limit of its own. */
export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

/** Where an upload is showing: `<location id>:<area id, or blank for the location>`. */
export type Upload = { key: string; busy: boolean; error: string };
