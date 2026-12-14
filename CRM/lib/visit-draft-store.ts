/* A visit's unsaved edits kept in the browser, so a reload does not lose them (follows D-225). One localStorage value per visit holds the
   worksheet's drafts, add-ons and site answers, with the base they were made on: the visit's saves. A draft made before someone else saved
   is dropped, not restored over the newer save. Photos are kept by storage id only: an address made in the browser (blob:) dies on reload,
   so after a restore the addresses are fetched again. The site plan reads the same drafts, so a service added on the Visit tab can be
   picked there before the visit is saved. Pure TypeScript, so it can be tested. */

import { canonicalService } from "../../convex/shared/discovery";
import type { Id } from "../../convex/_generated/dataModel";
import type { SiteAnswer } from "../../convex/crm/lib/siteServices";
import { planChoices, planServices } from "../../convex/crm/lib/sitePlanLink";
import { asInput, type Draft, type Photo } from "./visit-drafts";

export type AddOnDraft = { question: string; name: string; quantity: string };
export type DraftState = { areas: Draft[]; addOns: AddOnDraft[]; siteAnswers: SiteAnswer[] };
export type StoredDraft = { base: string; state: DraftState };

export const draftPrefix = (opportunityId: string) => `visitDraft:${opportunityId}:`;
export const draftKey = (opportunityId: string, eventId: string) => `${draftPrefix(opportunityId)}${eventId}`;

/** What a draft was made on: the visit's saves. Any save (by anyone), completing or approving it changes it. */
export const visitBase = (v: { saveCount: number; completedAt: number | null; approvedAt: number | null }) =>
  `${v.saveCount}|${v.completedAt ?? ""}|${v.approvedAt ?? ""}`;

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

/** Photos that reached the saved visit while this screen had unsaved edits (added straight to the visit, D-226): each one new in `after`
 *  (against `before`, the saved visit the screen last saw) joins the same location or area of the draft, so a later Save keeps it. A photo
 *  the draft took out before stays out; one whose place is not in the draft is left to the saved visit. The same array when nothing joins. */
export function mergeNewPhotos(local: Draft[], before: Draft[], after: Draft[]): Draft[] {
  const had = new Set(allPhotos(before).map((x) => x.id));
  const fresh = (photos: Photo[], into: Photo[]) => photos.filter((x) => !had.has(x.id) && !into.some((y) => y.id === x.id));
  let changed = false;
  const out = local.map((a) => {
    const src = after.find((x) => x.id === a.id);
    if (!src) return a;
    const own = fresh(src.photos, a.photos);
    const sections = a.sections.map((s) => {
      const add = fresh(src.sections.find((x) => x.id === s.id)?.photos ?? [], s.photos);
      if (add.length === 0) return s;
      changed = true;
      return { ...s, photos: [...s.photos, ...add] };
    });
    if (own.length) changed = true;
    return own.length || sections.some((s, i) => s !== a.sections[i]) ? { ...a, photos: [...a.photos, ...own], sections } : a;
  });
  return changed ? out : local;
}
