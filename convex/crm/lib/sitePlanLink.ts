/* How the site plan's areas reach a visit's worksheet (D-173, phase 1). An area given a service and a location on the plan becomes an area
   (A, B, C) of that location on every visit that can still be edited; saving the visit keeps it, so an older visit never changes when the
   plan does. The plan says where an area is, never how big: sizes are measured on site. Pure TypeScript. */

import { canonicalService, services } from "../../shared/discovery";
import { areaLetter, type VisitAreaInput, type VisitSection } from "./visitData";

/** A plan area as the worksheet needs it. `visitPlace` ("loc1~s1"): the visit's area it was drawn for from the site plan's Missing box
 *  (D-232), so it becomes that area instead of a new one. */
export type PlanArea = { id: string; name: string; service: string; location: string; visitPlace?: string };

/** A stored plan shape as a plan area. */
export const toPlanArea = (s: { id: string; name?: string; service?: string; location?: string; visitPlace?: string }): PlanArea => ({
  id: s.id, name: s.name ?? "", service: s.service ?? "", location: s.location ?? "", ...(s.visitPlace ? { visitPlace: s.visitPlace } : {}),
});

const key = (service: string, location: string) => `${canonicalService(service)}|${location.trim().replace(/\s+/g, " ").toLowerCase()}`;

/** Services a plan area may be given: every one measured by area. Lighting is counted by the piece, so it has no areas (as on the worksheet). */
export const planServices: readonly string[] = (services as readonly string[]).filter((s) => s !== "Low Voltage Lighting");

/** Whether a plan area can join a worksheet: one of those services, and a location. */
export const joins = (a: PlanArea) => a.location.trim() !== "" && planServices.includes(canonicalService(a.service));

/** A location the plan made ("plan-…") with the same service and name as one of the visit's own (one renamed to it, D-234) is folded into
 *  that one, so the worksheet never shows the same location twice. Its areas keep their order after the visit's own. */
function foldPlanLocations(areas: VisitAreaInput[]): VisitAreaInput[] {
  const own = (a: VisitAreaInput) => !a.id.startsWith("plan-");
  const target = (a: VisitAreaInput) => areas.find((b) => own(b) && b.sections !== undefined && key(b.service, b.label) === key(a.service, a.label));
  if (!areas.some((a) => !own(a) && target(a))) return areas;
  const extra = new Map<string, VisitSection[]>();
  const out: VisitAreaInput[] = [];
  for (const a of areas) {
    const t = own(a) ? undefined : target(a);
    if (t) extra.set(t.id, [...(extra.get(t.id) ?? []), ...(a.sections ?? [])]);
    else out.push(a);
  }
  return out.map((a) => (extra.has(a.id) ? { ...a, sections: [...a.sections!, ...extra.get(a.id)!] } : a));
}

const kept = (s: VisitSection) => s.photoIds.length > 0 || s.size !== null || s.length !== null || s.width !== null;

export function withPlanAreas(given: VisitAreaInput[], plan: PlanArea[]): VisitAreaInput[] {
  const areas = foldPlanLocations(given);
  const live = plan.filter(joins);
  const where = new Map(live.map((p) => [p.id, key(p.service, p.location)]));
  const byId = new Map(live.map((p) => [p.id, p]));
  const placed = new Set<string>();
  /** Areas whose plan area moved to another location: they go with it, photos and sizes included (D-234). */
  const carried = new Map<string, VisitSection>();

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
      } else if (p && !placed.has(p.id) && !carried.has(p.id)) {
        // Moved to another location on the plan: it is taken there below, with what was measured and photographed (D-234; before, a copy
        // with the photos stayed behind and showed as missing).
        carried.set(p.id, s);
      } else if (kept(s)) {
        // Its plan area went away, but it was measured or photographed: it stays here as an ordinary area, so nothing is lost.
        const { planShapeId: _gone, ...rest } = s;
        sections.push(rest);
      }
      // An empty area whose plan area went away is dropped.
    }
    return { ...a, sections: a.sections ? sections : undefined };
  });

  for (const p of live) {
    if (placed.has(p.id)) continue;
    const section: VisitSection = carried.get(p.id) ?? { id: p.id, name: p.name.trim(), length: null, width: null, size: null, photoIds: [], planShapeId: p.id };
    const at = out.findIndex((a) => key(a.service, a.label) === where.get(p.id));
    if (at < 0) {
      out.push({ id: `plan-${p.id}`, label: p.location.trim(), service: canonicalService(p.service), installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [], sections: [section] });
      continue;
    }
    const a = out[at];
    // Drawn for one of this location's areas (D-232): that area takes it, when no plan area has it yet.
    const [forArea, forSection] = (p.visitPlace ?? "").split("~");
    const claim = forSection && a.id === forArea && !carried.has(p.id) ?(a.sections ?? []).findIndex((s) => s.id === forSection && !s.planShapeId) : -1;
    if (claim >= 0) {
      const s = a.sections![claim];
      const sections = [...a.sections!];
      sections[claim] = { ...s, name: s.name.trim() === "" && p.name.trim() !== "" ? p.name.trim() : s.name, planShapeId: p.id };
      out[at] = { ...a, sections };
      continue;
    }
    // An empty area of that location (nothing named, measured or photographed, no plan area yet: what Add area and Add another location
    // make) is taken by the plan area before a new one is added, so it does not stay behind as missing (D-234).
    const blank = (a.sections ?? []).findIndex((s) => !s.planShapeId && s.name.trim() === "" && !kept(s));
    if (blank >= 0) {
      const sections = [...a.sections!];
      sections[blank] = carried.get(p.id) ?? { ...sections[blank], name: p.name.trim(), planShapeId: p.id };
      out[at] = { ...a, sections };
      continue;
    }
    // A location with no areas of its own holds the customer form's estimate; the plan's areas replace it.
    out[at] = a.sections ? { ...a, sections: [...a.sections, section] } : { ...a, length: null, width: null, quantity: null, sections: [section] };
  }
  return out;
}

/** The locations `next` renames from `prev` (D-234): the same location (by id, same service) under another name. Keyed by the old service
 *  and name, to the new name. A rename to a blank name, or away from a name another location of `next` still has, is not one. */
export function locationRenames(prev: VisitAreaInput[], next: VisitAreaInput[]): Map<string, string> {
  const out = new Map<string, string>();
  const stillThere = new Set(next.map((n) => key(n.service, n.label)));
  for (const n of next) {
    const p = prev.find((x) => x.id === n.id);
    if (!p || canonicalService(p.service) !== canonicalService(n.service) || p.label.trim() === "" || n.label.trim() === "") continue;
    const from = key(p.service, p.label);
    if (from === key(n.service, n.label) || stillThere.has(from)) continue;
    out.set(from, n.label.trim().replace(/\s+/g, " "));
  }
  return out;
}

/** The plan areas with those renames applied, so a location renamed on the Visit tab keeps its plan areas (D-234). */
export function renamePlan(plan: PlanArea[], renames: Map<string, string>): PlanArea[] {
  if (renames.size === 0) return plan;
  return plan.map((p) => {
    const to = joins(p) ? renames.get(key(p.service, p.location)) : undefined;
    return to === undefined ? p : { ...p, location: to };
  });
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

/** Each worksheet area (location and section) that is a plan area, at the service and location the plan gives it now (D-233): how an AI
 *  picture, stored by its visit location and area, finds its plan area for the sheet. */
export function planSections(areas: VisitAreaInput[], plan: PlanArea[]): { areaId: string; sectionId: string; planShapeId: string }[] {
  const where = new Map(plan.filter(joins).map((p) => [p.id, key(p.service, p.location)]));
  const out: { areaId: string; sectionId: string; planShapeId: string }[] = [];
  for (const a of areas) for (const s of a.sections ?? []) if (s.planShapeId && where.get(s.planShapeId) === key(a.service, a.label)) out.push({ areaId: a.id, sectionId: s.id, planShapeId: s.planShapeId });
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

/** What a newly drawn area starts with (D-234), so it joins the worksheet at once where there is no choice to make: the visit's service when
 *  it has only one, and that service's location when it has only one place name. Nothing with no visit (`services` null). */
export function planDefaults(choices: { services: string[] | null; locations: { service: string; label: string }[] }): { service?: string; location?: string } {
  if (!choices.services || choices.services.length !== 1) return {};
  const service = choices.services[0];
  const names = [...new Set(choices.locations.filter((l) => canonicalService(l.service) === canonicalService(service)).map((l) => l.label.trim()))];
  return names.length === 1 ? { service, location: names[0] } : { service };
}
