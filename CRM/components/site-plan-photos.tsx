"use client";

/* Photos and AI pictures on the Site plan tab (D-230, moved from the Visit tab): each plan area has that area's photo strip, Add photos
   and Generate with AI (in the grid's area pop-up, D-232; in the old Sketch's area cards), and the visit's locations and areas not drawn on
   the plan have theirs too (the grid's Missing box, D-232; "Not on the plan" under the old Sketch or with no plan). Photos go straight onto
   the saved visit worksheet (addPhotos, removePhoto), so no Save is needed and quotes read them as before. Rights as D-226: the pipeline's
   editors and the project's salesperson, also on an approved visit. */

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Image from "next/image";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MAX_PHOTOS } from "@/convex/crm/lib/visitData";
import { serviceLabel } from "@/convex/shared/discovery";
import { aiTag } from "@/lib/ai-picture";
import { clock, failure } from "@/lib/pipeline";
import { photoPlaces, placesByPlan, type Place } from "@/lib/site-plan-photos";
import { withTimeout } from "@/lib/visit-drafts";
import { AiPictureDialog, useShowOnSheet, type AiPic } from "./ai-picture-dialog";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { SitePlanPhotosSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

export type PicturesData = NonNullable<FunctionReturnType<typeof api.crm.sitePlan.pictures>>;
type Photo = PicturesData["areas"][number]["photos"][number];
export type PhotoPlace = Place<Photo, AiPic>;

type Ctx = {
  data: PicturesData;
  places: PhotoPlace[];
  projectId: Id<"opportunities">;
  businessId: Id<"businesses">;
  /** The place the Visit tab's link pointed at (D-230): a place under "Not on the plan", or a plan area. */
  focusKey: string | null;
  focusShape: string | null;
};

const PhotosContext = createContext<Ctx | "loading" | null>(null);

/** The Site plan's photos, or null where there is no visit to take them for, while they load, or outside the Site plan tab. */
export function usePlanPhotos() {
  const c = useContext(PhotosContext);
  return c === "loading" ? null : c;
}

/** Whether the photos are still loading (their places show a skeleton, D-034). */
export const usePhotosLoading = () => useContext(PhotosContext) === "loading";

/** Gives the Site plan tab its visit's photo places. `data` undefined (loading) or null (no visit) leaves the photo sections out. */
export function PlanPhotosProvider({ projectId, businessId, data, focusKey, focusShape, children }: {
  projectId: Id<"opportunities">;
  businessId: Id<"businesses">;
  data: PicturesData | null | undefined;
  focusKey: string | null;
  focusShape: string | null;
  children: ReactNode;
}) {
  const value = data === undefined ? "loading" : data ? { data, places: photoPlaces(data.areas), projectId, businessId, focusKey, focusShape } : null;
  return <PhotosContext.Provider value={value}>{children}</PhotosContext.Provider>;
}

/** Scrolls the element with this id into view once, when it is first there (the place the Visit tab's link opens, D-230). */
export function useScrollOnce(elementId: string | null) {
  const done = useRef(false);
  useEffect(() => {
    if (!elementId || done.current) return;
    const el = document.getElementById(elementId);
    if (!el) return;
    done.current = true;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  });
}

/** A plan area's photo section, in its card or pop-up: its place on the visit, or why it has none yet. Null with no visit. */
export function AreaPhotos({ shapeId, ready }: { shapeId: string; ready: boolean }) {
  const ctx = usePlanPhotos();
  const loading = usePhotosLoading();
  if (loading) return <SitePlanPhotosSkeleton />;
  if (!ctx) return null;
  const place = ctx.places.find((p) => p.planShapeId === shapeId);
  if (!place) {
    return (
      <p className="muted spp-none">
        {ready ? "Photos can be added once this area is on a visit." : "Give this area a service and location, then photos can be added."}
      </p>
    );
  }
  return <PlacePhotos place={place} />;
}

/** "Not on the plan": the visit's locations and areas that no plan area is (D-230), each with its photos, so no place for photos is lost. */
export function NotOnPlan({ planIds }: { planIds: string[] }) {
  const ctx = usePlanPhotos();
  useScrollOnce(ctx?.focusKey ? `spp-${ctx.focusKey}` : null);
  if (!ctx) return null;
  const { rest } = placesByPlan(ctx.places, planIds);
  if (rest.length === 0) return null;
  const groups = [...new Set(rest.map((p) => p.areaId))].map((areaId) => rest.filter((p) => p.areaId === areaId));
  return (
    <section className="card sp-list spp-off" aria-labelledby="spp-off-h">
      <h3 id="spp-off-h">Not on the plan</h3>
      <p className="muted sp-note">{ctx.data.name}: the locations and areas no plan area is. Their photos are taken here.</p>
      {groups.map((list) => (
        <div key={list[0].areaId} id={`spp-${list[0].areaId}`} className="spp-loc">
          <h4>{list[0].location}<small>{serviceLabel(list[0].service)}</small></h4>
          {list.map((p) => (
            <div key={p.key} id={`spp-${p.key}`} className={`spp-place${ctx.focusKey === p.key ? " on" : ""}`}>
              {(p.letter || list.length > 1) && <p className="spp-title">{p.letter ? <><span className="sp-letter" aria-hidden="true">{p.letter}</span>Area {p.letter}</> : "Other photos"}</p>}
              <PlacePhotos place={p} />
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

/** One place's photos and AI pictures, with Add photos, removing a photo, Generate with AI and deleting an AI picture. */
export function PlacePhotos({ place }: { place: PhotoPlace }) {
  const ctx = usePlanPhotos()!;
  const { data, projectId, businessId } = ctx;
  const { toast } = useUI();
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const addPhotos = useMutation(api.crm.opportunityVisit.addPhotos);
  const removePhoto = useMutation(api.crm.opportunityVisit.removePhoto);
  const removeAi = useMutation(api.crm.aiPictures.remove);
  const sheet = useShowOnSheet(projectId);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<{ id: Id<"_storage">; n: number } | null>(null);
  const [deletingAi, setDeletingAi] = useState<AiPic | null>(null);
  const [ai, setAi] = useState<{ pictureId: string | null } | null>(null);
  const can = data.canAddPhotos;
  const where = place.sectionId === null ? {} : { sectionId: place.sectionId };
  const full = place.photos.length >= MAX_PHOTOS;

  async function upload(list: File[]) {
    setError("");
    if (place.photos.length + list.length > MAX_PHOTOS) { setError(`${place.sectionId === null ? "A location" : "An area"} can have up to ${MAX_PHOTOS} photos.`); return; }
    setBusy(true);
    const offline = "The photo could not be sent. Check your connection and try again.";
    try {
      const ids: Id<"_storage">[] = [];
      for (const f of list) {
        if (!f.type.startsWith("image/")) throw new Error("A photo has to be an image.");
        const url = await withTimeout(makeUrl({}), 20_000, offline);
        const res = await withTimeout(fetch(url, { method: "POST", headers: { "Content-Type": f.type }, body: f }), 90_000, offline).catch(() => { throw new Error(offline); });
        if (!res.ok) throw new Error("A photo could not be uploaded.");
        ids.push(((await res.json()) as { storageId: Id<"_storage"> }).storageId);
      }
      await withTimeout(addPhotos({ id: projectId, eventId: data.eventId, areaId: place.areaId, ...where, photoIds: ids, now: clock() }), 30_000, offline);
      toast(`${ids.length === 1 ? "Photo" : `${ids.length} photos`} added to ${place.title}.`);
    } catch (e) {
      setError(failure(e, e instanceof Error ? e.message : "A photo could not be added."));
    } finally {
      setBusy(false);
    }
  }

  const tag = (p: AiPic) => aiTag(p.grassName, place.letter);
  /** A plan area's pictures can go on its sheet page (D-233); the one that does is named under the strip. */
  const onPlan = place.planShapeId !== null;
  const onSheet = onPlan ? place.pictures.find((p) => p.sheet !== undefined) ?? null : null;
  const empty = place.photos.length === 0 && place.pictures.length === 0;
  return (
    <div className="spp">
      {empty && !can ? <p className="muted spp-none">No photos yet.</p> : (
        <div className="vz-photos">
          {place.photos.map((p, j) => (
            <span key={p.id} className="vz-photo">
              <a href={p.url} target="_blank" rel="noreferrer" className="spp-open"><Image src={p.url} alt={`${place.title} photo ${j + 1}`} width={120} height={90} unoptimized /></a>
              {can && <button type="button" aria-label={`Remove ${place.title} photo ${j + 1}`} onClick={() => setRemoving({ id: p.id, n: j + 1 })}><Icon name="x" size={14} /></button>}
            </span>
          ))}
          {place.pictures.map((p) => (
            <span key={p.id} className="vz-photo ai">
              {can ? (
                <button type="button" className="ag-open" aria-label={`Open ${tag(p)} of ${place.title}`} onClick={() => setAi({ pictureId: p.id })}>
                  <Image src={p.url} alt="" width={120} height={90} unoptimized />
                </button>
              ) : (
                <a href={p.url} target="_blank" rel="noreferrer" className="spp-open"><Image src={p.url} alt={`${tag(p)} of ${place.title}`} width={120} height={90} unoptimized /></a>
              )}
              <span className="ag-tag" aria-hidden="true">{tag(p)}</span>
              {can && onPlan && (
                <button type="button" className={`ag-sheet${p.sheet === "chosen" ? " on" : ""}`} aria-pressed={p.sheet === "chosen"} disabled={sheet.busy !== null}
                  aria-label={`Show ${tag(p)} on the sheet`} title={p.sheet === "chosen" ? "On the sheet. Tap to go back to the newest picture." : "Show on sheet"}
                  onClick={() => void sheet.toggle(p, tag(p), p.sheet !== "chosen")}>
                  <Icon name="file" size={14} />
                </button>
              )}
              {can && <button type="button" aria-label={`Delete ${tag(p)} of ${place.title}`} onClick={() => setDeletingAi(p)}><Icon name="x" size={14} /></button>}
            </span>
          ))}
          {busy && <span className="vz-photo sk vs-uploading" role="status">Uploading…</span>}
          {can && (
            <button type="button" className="vz-add" aria-label={`Add photos of ${place.title}`} disabled={busy || full} onClick={() => picker.current?.click()}>
              <Icon name="image" size={22} /><span>Add photos</span>
            </button>
          )}
          <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void upload(files); }} />
        </div>
      )}
      {onSheet && (
        <p className="muted spp-onsheet"><Icon name="file" size={14} /> On the sheet: {tag(onSheet)}{onSheet.sheet === "newest" ? " (the newest)" : ""}</p>
      )}
      {error && <div className="vz-err" role="alert">{error}</div>}
      {can && place.photos.length > 0 && (
        <button type="button" className="btn small ag-showbtn" onClick={() => setAi({ pictureId: null })}>
          <Icon name="image" size={16} /> Generate with AI<span className="sr"> of {place.title}</span>
        </button>
      )}
      {ai && (
        <AiPictureDialog
          projectId={projectId}
          businessId={businessId}
          eventId={data.eventId}
          areaId={place.areaId}
          sectionId={place.sectionId}
          letter={place.letter}
          title={place.title}
          product={place.product}
          photos={place.photos}
          pictures={place.pictures}
          startPhotoId={null}
          startPictureId={ai.pictureId}
          onSheet={onPlan}
          onClose={() => setAi(null)}
        />
      )}
      {removing && (
        <ConfirmDelete
          title="Remove photo"
          note={`This takes photo ${removing.n} off ${place.title}. AI pictures made from it stay.`}
          confirmLabel="Remove"
          doneMessage="Photo removed."
          failMessage="The photo could not be removed. Try again."
          action={() => removePhoto({ id: projectId, eventId: data.eventId, areaId: place.areaId, ...where, photoId: removing.id, now: clock() })}
          onClose={() => setRemoving(null)}
        />
      )}
      {deletingAi && (
        <ConfirmDelete
          title="Delete AI picture"
          note={`This deletes the ${tag(deletingAi)} picture. The photo it was made from stays.`}
          doneMessage="AI picture deleted."
          failMessage="The picture could not be deleted. Try again."
          action={() => removeAi({ id: deletingAi.id })}
          onClose={() => setDeletingAi(null)}
        />
      )}
    </div>
  );
}
