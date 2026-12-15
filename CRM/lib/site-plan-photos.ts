/* The Site plan tab's photo places (D-230): where photos are taken and AI pictures made, moved there from the Visit tab. Each location of the
   visit the plan writes to, and each of its areas A, B, C, is one place with its photos and AI pictures; a plan area's own place shows in
   its card, the others under "Not on the plan". The photos stay stored on the visit worksheet. Pure TypeScript, so it can be tested. */

import { areaLetter } from "../../convex/crm/lib/visitData";
import { countMeasured } from "./visit-drafts";

/** A location as `sitePlan.pictures` gives it. */
export type PlaceArea<P, A> = {
  id: string; label: string; service: string; installType: string; product: string; photos: P[]; aiPictures: A[];
  sections: { id: string; name: string; photos: P[]; aiPictures: A[]; planShapeId?: string }[];
};

export type Place<P, A> = {
  /** "loc1~s1", or "loc1" for the location's own photos. */
  key: string;
  areaId: string;
  /** The area A, B, C, or null for the location's own photos. */
  sectionId: string | null;
  /** The location's name, "Location 2" when it has none (as on the Visit tab). */
  location: string;
  /** The area's letter on the worksheet, or null for a location with no areas of its own. */
  letter: string | null;
  /** "Front Yard · Area A". */
  title: string;
  service: string;
  product: string;
  planShapeId: string | null;
  photos: P[];
  pictures: A[];
};

export const placeKey = (areaId: string, sectionId: string | null) => (sectionId === null ? areaId : `${areaId}~${sectionId}`);

/** Every place of the visit, in the worksheet's order. A location measured as a whole (lighting) and one saved before it had areas (its one
 *  area A is shown by the server, its photos are the location's own) are one place with no letter; any other location has one place per
 *  area, and its own photos as one more place when it has some. */
export function photoPlaces<P, A>(areas: PlaceArea<P, A>[]): Place<P, A>[] {
  const out: Place<P, A>[] = [];
  const seen = new Map<string, number>();
  for (const a of areas) {
    const n = (seen.get(a.service) ?? 0) + 1;
    seen.set(a.service, n);
    const location = a.label.trim() || `Location ${n}`;
    const base = { areaId: a.id, location, service: a.service, product: a.product };
    const own = (title: string, pictures: A[]) => ({ ...base, key: placeKey(a.id, null), sectionId: null, letter: null, title, planShapeId: null, photos: a.photos, pictures });
    const onlyA = a.sections.length === 1 && a.sections[0].id === "A" && !a.sections[0].planShapeId;
    if (countMeasured(a.service, a.installType) || onlyA || a.sections.length === 0) {
      out.push(own(location, [...a.aiPictures, ...a.sections.flatMap((s) => (onlyA ? s.aiPictures : []))]));
      // Areas a whole-location service still holds from before keep their photos where they can be seen.
      if (!onlyA) a.sections.forEach((s, i) => { if (s.photos.length || s.aiPictures.length) out.push(section(s, i)); });
      continue;
    }
    a.sections.forEach((s, i) => out.push(section(s, i)));
    if (a.photos.length || a.aiPictures.length) out.push(own(`${location} · Other photos`, a.aiPictures));

    function section(s: PlaceArea<P, A>["sections"][number], i: number): Place<P, A> {
      const letter = areaLetter(i);
      return { ...base, key: placeKey(a.id, s.id), sectionId: s.id, letter, title: `${location} · Area ${letter}`, planShapeId: s.planShapeId ?? null, photos: s.photos, pictures: s.aiPictures };
    }
  }
  return out;
}

/** The places of the plan's areas, by plan area, and the rest ("Not on the plan"): areas drawn on no plan, a location's own photos, and
 *  services the plan cannot hold (lighting). */
export function placesByPlan<T extends { planShapeId: string | null }>(places: T[], planIds: string[]) {
  const ids = new Set(planIds);
  const byShape: Record<string, T> = {};
  const rest: T[] = [];
  for (const p of places) {
    if (p.planShapeId && ids.has(p.planShapeId) && !byShape[p.planShapeId]) byShape[p.planShapeId] = p;
    else rest.push(p);
  }
  return { byShape, rest };
}

/** The Visit tab's link to a location ("loc1") or area ("loc1~s1") on the Site plan tab. */
export const sitePlanHref = (projectId: string, areaId: string, sectionId: string | null) =>
  `/opportunities/${projectId}?tab=siteplan&place=${encodeURIComponent(placeKey(areaId, sectionId)).replace(/%7E/gi, "~")}`;

/** What the Site plan tab opens for the `place` it was sent to: a plan area's card, or a place in the list. A whole location opens its
 *  first plan area, else its first place. Null when it is not there. */
export function placeFor<T extends { key: string; areaId: string; planShapeId: string | null }>(places: T[], planIds: string[], place: string | null): { shape: string } | { key: string } | null {
  if (!place) return null;
  const onPlan = (p: T) => p.planShapeId !== null && planIds.includes(p.planShapeId);
  const hits = place.includes("~") ? places.filter((p) => p.key === place) : places.filter((p) => p.areaId === place);
  const hit = hits.find(onPlan) ?? hits[0];
  if (!hit) return null;
  return onPlan(hit) ? { shape: hit.planShapeId! } : { key: hit.key };
}
