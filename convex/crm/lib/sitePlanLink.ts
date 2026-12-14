/* How the site plan's areas reach a visit's worksheet (D-173, phase 1). An area given a service and a location on the plan becomes an area
   (A, B, C) of that location on every visit that can still be edited; saving the visit keeps it, so an older visit never changes when the
   plan does. The plan says where an area is, never how big: sizes are measured on site. Pure TypeScript. */

import { canonicalService, services } from "../../shared/discovery";
import { areaLetter, type VisitAreaInput, type VisitSection } from "./visitData";

/** A plan area as the worksheet needs it. */
export type PlanArea = { id: string; name: string; service: string; location: string };

const key = (service: string, location: string) => `${canonicalService(service)}|${location.trim().replace(/\s+/g, " ").toLowerCase()}`;

/** Services a plan area may be given: every one measured by area. Lighting is counted by the piece, so it has no areas (as on the worksheet). */
export const planServices: readonly string[] = (services as readonly string[]).filter((s) => s !== "Low Voltage Lighting");

/** Whether a plan area can join a worksheet: one of those services, and a location. */
export const joins = (a: PlanArea) => a.location.trim() !== "" && planServices.includes(canonicalService(a.service));

const kept = (s: VisitSection) => s.photoIds.length > 0 || s.size !== null || s.length !== null || s.width !== null;

export function withPlanAreas(areas: VisitAreaInput[], plan: PlanArea[]): VisitAreaInput[] {
  const live = plan.filter(joins);
  const where = new Map(live.map((p) => [p.id, key(p.service, p.location)]));
  const byId = new Map(live.map((p) => [p.id, p]));
  const placed = new Set<string>();

  // Areas already linked: kept where their plan area still is, moved or dropped otherwise.
  const out = areas.map((a) => {
    const here = key(a.service, a.label);
    const sections: VisitSection[] = [];
    for (const s of a.sections ?? []) {
      if (!s.planShapeId) {
        sections.push(s);
        continue;
      }
      const p = byId.get(s.planShapeId);
      if (p && where.get(p.id) === here && !placed.has(p.id)) {
        placed.add(p.id);
        sections.push(s.name.trim() === "" && p.name.trim() !== "" ? { ...s, name: p.name.trim() } : s);
      } else if (kept(s)) {
        // Measured or photographed: it stays here as an ordinary area, so nothing is lost.
        const { planShapeId: _gone, ...rest } = s;
        sections.push(rest);
      }
      // An empty area whose plan area moved or went away is dropped; the move adds it again below.
    }
    return { ...a, sections: a.sections ? sections : undefined };
  });

  for (const p of live) {
    if (placed.has(p.id)) continue;
    const section: VisitSection = { id: p.id, name: p.name.trim(), length: null, width: null, size: null, photoIds: [], planShapeId: p.id };
    const at = out.findIndex((a) => key(a.service, a.label) === where.get(p.id));
    if (at < 0) {
      out.push({ id: `plan-${p.id}`, label: p.location.trim(), service: canonicalService(p.service), installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [], sections: [section] });
      continue;
    }
    const a = out[at];
    // A location with no areas of its own holds the customer form's estimate; the plan's areas replace it.
    out[at] = a.sections ? { ...a, sections: [...a.sections, section] } : { ...a, length: null, width: null, quantity: null, sections: [section] };
  }
  return out;
}

/** The letter each plan area has on a worksheet (A, B, C by position in its location), once merged into it. */
export function worksheetLetters(areas: VisitAreaInput[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of areas) (a.sections ?? []).forEach((s, i) => { if (s.planShapeId) out[s.planShapeId] = areaLetter(i); });
  return out;
}

/** Each plan area's letter: A, B, C within its location, as on the worksheet; areas not on a worksheet yet are lettered among themselves. */
export function planLetters(plan: PlanArea[]): Record<string, string> {
  const counts = new Map<string, number>();
  const out: Record<string, string> = {};
  for (const p of plan) {
    const k = joins(p) ? key(p.service, p.location) : "";
    const n = counts.get(k) ?? 0;
    counts.set(k, n + 1);
    out[p.id] = areaLetter(n);
  }
  return out;
}

/** What each plan area is called (user, 2026-12-04: no names): "Front Yard A" once it is on a worksheet, else "Area A". `worksheet` holds the
    worksheet's letters where known (`worksheetLetters`); the others are counted on the plan. A location's only area is just the location
    ("House", user 2026-12-04), unless the worksheet already has areas there, when its letter (D) says which. */
export function areaLabels(plan: PlanArea[], worksheet: Record<string, string> = {}): Record<string, string> {
  const own = planLetters(plan);
  const many = new Map<string, number>();
  for (const p of plan.filter(joins)) many.set(key(p.service, p.location), (many.get(key(p.service, p.location)) ?? 0) + 1);
  return Object.fromEntries(plan.map((p) => {
    if (!joins(p)) return [p.id, `Area ${own[p.id]}`];
    const letter = worksheet[p.id] ?? own[p.id];
    const alone = many.get(key(p.service, p.location)) === 1 && letter === "A";
    return [p.id, alone ? p.location.trim() : `${p.location.trim()} ${letter}`];
  }));
}

/** The plan areas a worksheet really holds, at the service and location the plan gives them now. An approved visit takes no new areas, so
 *  an area given a location after the approval is on no worksheet until a follow-up visit is booked. */
export function onWorksheet(areas: VisitAreaInput[], plan: PlanArea[]): string[] {
  const where = new Map(plan.filter(joins).map((p) => [p.id, key(p.service, p.location)]));
  const out: string[] = [];
  for (const a of areas) for (const s of a.sections ?? []) if (s.planShapeId && where.get(s.planShapeId) === key(a.service, a.label)) out.push(s.planShapeId);
  return out;
}

/** A location the worksheet only names after its service or installation type ("Decomposite Granite", "Deluxe product") has no place name. */
/** A location with no name. Any name a location has is offered, even one that is its installation type ("Budget Friendly"): new locations
 *  are left blank until someone names them (D-227), so a name on the visit is one a person saw and kept. */
const unnamed = (a: VisitAreaInput) => a.label.trim() === "";

/** What a plan area may be given (user, 2026-12-07): only the services on the visit, and for a service whose locations have place names
 *  (Front Yard, Back Yard) only those names. A location the site plan made itself is not one of them, so a service with no place name of
 *  its own keeps a typed name. */
export function planChoices(areas: VisitAreaInput[]): { services: string[]; locations: { service: string; label: string }[] } {
  const on = new Set(areas.map((a) => canonicalService(a.service)));
  const seen = new Set<string>();
  const locations: { service: string; label: string }[] = [];
  for (const a of areas) {
    if (a.id.startsWith("plan-") || unnamed(a) || !planServices.includes(canonicalService(a.service))) continue;
    const k = key(a.service, a.label);
    if (seen.has(k)) continue;
    seen.add(k);
    locations.push({ service: canonicalService(a.service), label: a.label.trim() });
  }
  return { services: planServices.filter((s) => on.has(s)), locations };
}
