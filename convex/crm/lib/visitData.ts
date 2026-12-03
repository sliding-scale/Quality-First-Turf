/* The site visit kept in the CRM (D-114): one row per project with its work areas (name, service, size, notes, photos) and notes. A project
   made from the customer form starts from that form's work areas; once someone saves a visit here, this row is what the quote pre-fill and
   the takeoff read. The forms' own rows are only ever read, never changed. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";

/** The soil answers Underground is priced by; its locations keep one where others keep a product. */
export const soils = ["Standard soil", "Rocky or clay soil"] as const;
export const MAX_AREAS = 30;
export const MAX_PHOTOS = 20;
export const MAX_NOTES = 3000;
export const MAX_LABEL = 80;
export const MAX_AREA_NOTES = 2000;
/** Areas A to Z in one location (D-172). */
export const MAX_SECTIONS = 26;

/** One area (A, B, C...) of a location: its own size and photos. The letter is its position, not stored. */
export type VisitSection = { id: string; name: string; length: number | null; width: number | null; size: number | null; photoIds: Id<"_storage">[]; planShapeId?: string };

export type VisitAreaInput = {
  id: string;
  label: string;
  service: string;
  installType: string;
  /** The turf or putting product picked for this area (D-162). */
  product?: string;
  length: number | null;
  width: number | null;
  quantity: number | null;
  notes: string;
  photoIds: Id<"_storage">[];
  /** Areas A, B, C (D-172). With any, `quantity` is their total and `length`/`width` are null. */
  sections?: VisitSection[];
};

/** "A" for the first area, "B" for the second, up to "Z". */
export const areaLetter = (index: number) => String.fromCharCode(65 + index);

/** L x W as a size, to 2 decimal places. An area too small for that stays as it is, never 0. */
export const lengthByWidth = (length: number, width: number) => {
  const size = Number((length * width).toPrecision(12));
  return Math.round(size * 100) / 100 || size;
};

/** An area's size: L x W when both are given, else the size typed. */
export const sectionSize = (s: { length: number | null; width: number | null; size: number | null }) =>
  s.length !== null && s.width !== null ? lengthByWidth(s.length, s.width) : s.size;

/** The location as stored: each area keeps its worked-out size, and with areas, the location's quantity is their total (null when none has a size) and it has no length or width of its own. */
export function withSectionTotals(a: VisitAreaInput): VisitAreaInput {
  if (!a.sections || a.sections.length === 0) {
    const { sections: _none, ...rest } = a;
    return rest;
  }
  const sections = a.sections.map((s) => ({ ...s, name: s.name.trim(), size: sectionSize(s) }));
  const sizes = sections.map((s) => s.size).filter((n): n is number => n !== null);
  return { ...a, sections, length: null, width: null, quantity: sizes.length ? Number(sizes.reduce((x, y) => x + y, 0).toPrecision(12)) : null };
}

/** The location's own photos, then its areas', each once. */
export function allPhotoIds(a: { photoIds: Id<"_storage">[]; sections?: { photoIds: Id<"_storage">[] }[] }): Id<"_storage">[] {
  const out: Id<"_storage">[] = [];
  for (const id of [...a.photoIds, ...(a.sections ?? []).flatMap((s) => s.photoIds)]) if (!out.includes(id)) out.push(id);
  return out;
}

/** The areas to show: the location's own, or for one saved before areas existed, a single area A with its size (its photos stay on the
 *  location). */
export function sectionsOf(a: VisitAreaInput): VisitSection[] {
  if (a.sections && a.sections.length > 0) return a.sections;
  // A typed total beside an L x W (an odd shape) is what the quote used, so it stays the area's size.
  const typed = a.quantity !== null && a.quantity > 0 && (a.length === null || a.width === null || lengthByWidth(a.length, a.width) !== a.quantity);
  return [typed
    ? { id: "A", name: "", length: null, width: null, size: a.quantity, photoIds: [] }
    : { id: "A", name: "", length: a.length, width: a.width, size: sectionSize({ length: a.length, width: a.width, size: a.quantity }), photoIds: [] }];
}

const positive = (n: number) => Number.isFinite(n) && n > 0 && n <= 100000;

/** The first thing wrong with a visit, in words for the person who typed it, or null when it can be saved. */
export function checkVisit(v: { notes: string; areas: VisitAreaInput[] }): string | null {
  if (v.notes.length > MAX_NOTES) return "The visit notes are too long.";
  if (v.areas.length > MAX_AREAS) return `A visit can have up to ${MAX_AREAS} locations.`;
  const seen = new Set<string>();
  for (const a of v.areas) {
    if (seen.has(a.id)) return "A location is listed twice.";
    seen.add(a.id);
    if (a.label.trim() === "") return "Name every location.";
    if (a.label.length > MAX_LABEL) return `A location's name can be up to ${MAX_LABEL} characters.`;
    if (a.notes.length > MAX_AREA_NOTES) return "A location's notes are too long.";
    if ((a.product ?? "").length > MAX_LABEL) return "A location's product name is too long.";
    if (a.photoIds.length > MAX_PHOTOS) return `A location can have up to ${MAX_PHOTOS} photos.`;
    if (a.length !== null && !positive(a.length)) return "Length must be more than 0.";
    if (a.width !== null && !positive(a.width)) return "Width must be more than 0.";
    if ((a.length === null) !== (a.width === null)) return "Enter both length and width, or neither.";
    if (a.quantity !== null && !positive(a.quantity)) return "Quantity must be more than 0.";
    const sections = a.sections ?? [];
    if (sections.length > MAX_SECTIONS) return `A location can have up to ${MAX_SECTIONS} areas.`;
    const ids = new Set<string>();
    for (const [i, s] of sections.entries()) {
      const name = `Area ${areaLetter(i)}`;
      if (ids.has(s.id)) return "An area is listed twice.";
      ids.add(s.id);
      if (s.name.length > MAX_LABEL) return `${name}'s name can be up to ${MAX_LABEL} characters.`;
      if (s.photoIds.length > MAX_PHOTOS) return `${name} can have up to ${MAX_PHOTOS} photos.`;
      if (s.length !== null && !positive(s.length)) return `${name}: length must be more than 0.`;
      if (s.width !== null && !positive(s.width)) return `${name}: width must be more than 0.`;
      if ((s.length === null) !== (s.width === null)) return `${name}: enter both length and width, or neither.`;
      if (s.size !== null && !positive(s.size)) return `${name}: size must be more than 0.`;
    }
  }
  return null;
}

export const visitRowOf = (ctx: QueryCtx, opportunityId: Id<"opportunities">) =>
  ctx.db.query("opportunityVisits").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).unique();

export type ReadArea = {
  label: string; length: number | null; width: number | null; quantity: number | null; notes: string; service?: string; installType?: string; product?: string; photoIds: Id<"_storage">[];
  /** Areas A, B, C with their measurements, for the takeoff's perimeter (D-172). */
  sections?: { length: number | null; width: number | null; size: number | null }[];
};

/** A visit's work areas as the quote planner and the takeoff read them. */
export const readAreas = (areas: VisitAreaInput[]): ReadArea[] =>
  areas.map((a) => ({ label: a.label, length: a.length, width: a.width, quantity: a.quantity, notes: a.notes, service: a.service || undefined, installType: a.installType || undefined, product: a.product || undefined, photoIds: allPhotoIds(a),
    ...(a.sections && a.sections.length > 0 ? { sections: a.sections.map((s) => ({ length: s.length, width: s.width, size: s.size })) } : {}) }));

/** The project's work areas: the CRM visit if one was saved, otherwise the customer form's. Null when neither exists. */
export async function workAreasOf(ctx: QueryCtx, o: Doc<"opportunities">): Promise<ReadArea[] | null> {
  const row = await visitRowOf(ctx, o._id);
  if (row !== null) return readAreas(row.areas);
  if (!o.sourceProjectId) return null;
  const projectId = o.sourceProjectId;
  const rows = await ctx.db.query("workAreas").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(100);
  return rows.map((a) => ({ label: a.label, length: a.length, width: a.width, quantity: a.quantity, notes: a.notes, service: a.service, installType: a.installType, photoIds: a.photoIds }));
}
