/* A visit's unsaved edits kept in the browser, so a reload does not lose them (follows D-225). One localStorage value per visit holds the
   worksheet's drafts, add-ons and site answers, with the base they were made on: the visit's saves. A draft made before someone else saved
   is dropped, not restored over the newer save. Photos are kept by storage id only: an address made in the browser (blob:) dies on reload,
   so after a restore the addresses are fetched again. The site plan reads the same drafts, so a service added on the Visit tab can be
   picked there before the visit is saved. Pure TypeScript, so it can be tested. */

import { canonicalService } from "../../convex/shared/discovery";
import type { Id } from "../../convex/_generated/dataModel";
import type { SiteAnswer } from "../../convex/crm/lib/siteServices";
import { locationRenames, planChoices, planServices, renamePlan, withPlanAreas, type PlanArea } from "../../convex/crm/lib/sitePlanLink";
import type { VisitSection } from "../../convex/crm/lib/visitData";
import { asInput, type Draft, type Photo, type SectionDraft } from "./visit-drafts";

export type AddOnDraft = { question: string; name: string; quantity: string };
export type DraftState = { areas: Draft[]; addOns: AddOnDraft[]; siteAnswers: SiteAnswer[] };
export type StoredDraft = { base: string; state: DraftState };

export const draftPrefix = (opportunityId: string) => `visitDraft:${opportunityId}:`;
export const draftKey = (opportunityId: string, eventId: string) => `${draftPrefix(opportunityId)}${eventId}`;

/** What a draft was made on: the visit's saves. Any save of the worksheet (by anyone), completing or approving it changes it. Adding or
 *  taking off a photo on the Site plan tab does not (D-230): the draft takes the saved photos instead (`withSavedPhotos`). */
export const visitBase = (v: { editCount: number; completedAt: number | null; approvedAt: number | null }) =>
  `${v.editCount}|${v.completedAt ?? ""}|${v.approvedAt ?? ""}`;

const idsOnly = (photos: Photo[]) => photos.map((x) => ({ id: x.id, url: "" }));

/** The value kept for a draft: photos by id only. */
export function packDraft(state: DraftState, base: string): string {
  const areas = state.areas.map((a) => ({ ...a, photos: idsOnly(a.photos), sections: a.sections.map((s) => ({ ...s, photos: idsOnly(s.photos) })) }));
  return JSON.stringify({ v: 1, base, areas, addOns: state.addOns, siteAnswers: state.siteAnswers });
}

/** A kept draft, or null for a missing, broken or unknown value. Its photos have no address yet (""). */
export function readDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as { v?: unknown; base?: unknown; areas?: unknown; addOns?: unknown; siteAnswers?: unknown };
    if (d?.v !== 1 || typeof d.base !== "string" || !Array.isArray(d.areas) || !Array.isArray(d.addOns) || !Array.isArray(d.siteAnswers)) return null;
    const ok = (d.areas as Draft[]).every((a) => a && typeof a.id === "string" && Array.isArray(a.photos) && Array.isArray(a.sections));
    if (!ok) return null;
    return { base: d.base, state: { areas: fillPhotoUrls(d.areas as Draft[], new Map()), addOns: d.addOns as AddOnDraft[], siteAnswers: d.siteAnswers as SiteAnswer[] } };
  } catch {
    return null;
  }
}

/** What to do with a kept draft when the visit opens: restore it, drop it as made before a newer save, or nothing. */
export function restoreDecision(raw: string | null, base: string): { kind: "none" } | { kind: "stale" } | { kind: "restore"; state: DraftState } {
  const d = readDraft(raw);
  if (!d) return { kind: "none" };
  return d.base === base ? { kind: "restore", state: d.state } : { kind: "stale" };
}

const allPhotos = (areas: Draft[]) => areas.flatMap((a) => [...a.photos, ...a.sections.flatMap((s) => s.photos)]);

/** The photos with no address that `known` does not have either. */
export function missingPhotoIds(areas: Draft[], known: Map<string, string | null>): Id<"_storage">[] {
  return [...new Set(allPhotos(areas).filter((x) => !x.url && !known.has(x.id)).map((x) => x.id))];
}

/** Each photo with its address from `urls`; one whose file is gone (null) is dropped; one not looked up yet keeps "". */
export function fillPhotoUrls(areas: Draft[], urls: Map<string, string | null>): Draft[] {
  const fill = (photos: Photo[]) => photos.flatMap((x) => {
    if (x.url) return [x];
    const url = urls.get(x.id);
    if (url === null) return [];
    return [{ id: x.id, url: url ?? "" }];
  });
  return areas.map((a) => ({ ...a, photos: fill(a.photos), sections: a.sections.map((s) => ({ ...s, photos: fill(s.photos) })) }));
}

type Choices = { services: string[] | null; locations: { service: string; label: string }[] };
const placeKey = (l: { service: string; label: string }) => `${canonicalService(l.service)}|${l.label.trim().replace(/\s+/g, " ").toLowerCase()}`;

/** The site plan's services and place names (D-185) with those on the project's unsaved visit drafts added, without duplicates. With no
 *  visit yet (`services` null) every service stays on offer. */
export function withDraftChoices<T extends Choices>(saved: T, drafts: Draft[][]): T {
  if (drafts.length === 0) return saved;
  const extra = planChoices(drafts.flat().map(asInput));
  const on = new Set([...(saved.services ?? []), ...extra.services]);
  const services = saved.services === null ? null : planServices.filter((s) => on.has(s));
  const seen = new Set(saved.locations.map(placeKey));
  const locations = [...saved.locations];
  for (const l of extra.locations) if (!seen.has(placeKey(l))) { seen.add(placeKey(l)); locations.push(l); }
  return { ...saved, services, locations };
}

/** The draft with the site plan's areas in it (D-234), as the server joins them into a saved worksheet: an area drawn on the plan since the
 *  draft started is added to its location (a location renamed in the draft keeps its plan areas), one moved goes with it, and an empty one
 *  taken off the plan leaves. Everything typed in the draft stays. `saved` is what the visit last saved, to tell a renamed location. The same
 *  array when nothing changes. */
export function withPlanDraft(local: Draft[], plan: PlanArea[], saved: Draft[]): Draft[] {
  const input = local.map(asInput);
  const merged = withPlanAreas(input, renamePlan(plan, locationRenames(saved.map(asInput), input)));
  let changed = merged.length !== local.length;
  // A section may have changed location (moved on the plan, or a location folded into one renamed to its name): found wherever it was.
  const allSections = new Map(local.flatMap((x) => x.sections.filter((s) => s.planShapeId).map((s) => [s.id, s] as const)));
  const out = merged.map((m, i) => {
    const a = local.find((x) => x.id === m.id);
    const sectionOf = (ms: VisitSection): SectionDraft => {
      const s = a?.sections.find((x) => x.id === ms.id) ?? allSections.get(ms.id);
      const link = ms.planShapeId ? { planShapeId: ms.planShapeId } : {};
      if (!s) return { id: ms.id, name: ms.name, length: "", width: "", size: "", photos: [], ...link };
      if (s.planShapeId === ms.planShapeId && s.name.trim() === ms.name) return s;
      const { planShapeId: _old, ...rest } = s;
      return { ...rest, name: s.name.trim() === ms.name ? s.name : ms.name, ...link };
    };
    if (!a) {
      changed = true;
      return { id: m.id, label: m.label, service: m.service, installType: m.installType, product: m.product ?? "", length: "", width: "", quantity: "", notes: m.notes, photos: [], sections: (m.sections ?? []).map(sectionOf) };
    }
    if (local[i] !== a) changed = true;
    // A counted service has no areas to join (asInput leaves them out): its draft stays as it is.
    if (m.sections === undefined) return a;
    const sections = m.sections.map(sectionOf);
    if (sections.length === a.sections.length && sections.every((s, j) => s === a.sections[j])) return a;
    changed = true;
    return { ...a, sections };
  });
  return changed ? out : local;
}

/** The draft with the saved visit's photos (D-230): photos are added and taken off on the Site plan tab, straight on the saved visit, never in
 *  the Visit tab's draft. Each location and area of the draft takes the photos the saved visit has for it, so a later Save neither puts back
 *  a photo removed there nor drops one added there after the draft started. A location or area not saved yet has none. Everything else in
 *  the draft stays. The same array when nothing changes. */
export function withSavedPhotos(local: Draft[], saved: Draft[]): Draft[] {
  const same = (a: Photo[], b: Photo[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.url === b[i].url);
  let changed = false;
  // An area is found by its own id in any location: one moved on the site plan, or folded into a renamed location, keeps its photos (D-234).
  const savedSections = new Map(saved.flatMap((x) => x.sections.filter((s) => s.planShapeId).map((s) => [s.id, s] as const)));
  const out = local.map((a) => {
    const src = saved.find((x) => x.id === a.id);
    const own = src?.photos ?? [];
    const sections = a.sections.map((s) => {
      const photos = (src?.sections.find((x) => x.id === s.id) ?? (s.planShapeId ? savedSections.get(s.id) : undefined))?.photos ?? [];
      if (same(s.photos, photos)) return s;
      changed = true;
      return { ...s, photos };
    });
    const ownSame = same(a.photos, own);
    if (!ownSame) changed = true;
    return ownSame && sections.every((s, i) => s === a.sections[i]) ? a : { ...a, photos: own, sections };
  });
  return changed ? out : local;
}
