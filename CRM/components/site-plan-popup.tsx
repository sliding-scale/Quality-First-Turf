"use client";

/* On the site plan grid (D-232): the translucent "Missing" box over the canvas's top left corner, listing the visit's locations and areas no
   plan area is yet, and the pop-up that opens beside an area tapped on the plan (its letter and name, Service, Location, status, photos,
   Generate with AI, Delete) or for an entry of the Missing box (its photos, and Draw this area). On a phone the pop-up is a sheet along the
   canvas's bottom. Both animate in and out (D-037); a closing pop-up stays mounted until its exit ends. */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { serviceLabel } from "@/convex/shared/discovery";
import { missingGroups, popupSpot } from "@/lib/site-plan-missing";
import type { Shape } from "./site-plan-canvas";
import { AreaFields, AreaTag, areaState, waitNote, type SitePlanData } from "./site-plan-shared";
import { AreaPhotos, PlacePhotos, usePhotosLoading, type PhotoPlace } from "./site-plan-photos";
import { Icon } from "./icon";
import { SitePlanMissingSkeleton } from "./skeletons";

/** Under this canvas width the pop-up is a sheet along the bottom. */
const SHEET_BELOW = 560;
const EXIT_MS = 160;

/** Keeps the last value shown for the length of the exit animation after it goes (D-037). */
export function useLeaving(value: string | null): { shown: string | null; leaving: boolean } {
  const [last, setLast] = useState<string | null>(value);
  if (value !== null && value !== last) setLast(value);
  useEffect(() => {
    if (value !== null || last === null) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setLast(null), still ? 0 : EXIT_MS);
    return () => clearTimeout(t);
  }, [value, last]);
  return { shown: value ?? last, leaving: value === null && last !== null };
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/** The pop-up's frame: placed beside `anchor` (an area's box on screen, or the Missing box), inside the canvas; closes on Esc. */
export function PlanPopup({ frame, anchor, leaving, label, onClose, head, children }: {
  frame: { w: number; h: number };
  anchor: Box | "missing";
  leaving: boolean;
  /** For screen readers: "Area A, Front Yard". */
  label: string;
  onClose(): void;
  head: ReactNode;
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 320, h: 240 });
  const [missingBox, setMissingBox] = useState<Box | null>(null);
  const sheet = frame.w < SHEET_BELOW;
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const watch = new ResizeObserver(() => setSize({ w: node.offsetWidth, h: node.offsetHeight }));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  // The Missing box's place in the canvas, when the pop-up is for one of its entries.
  useLayoutEffect(() => {
    if (anchor !== "missing") return;
    const box = el.current?.parentElement?.querySelector<HTMLElement>(".spm");
    const next = box ? { x0: box.offsetLeft, y0: box.offsetTop, x1: box.offsetLeft + box.offsetWidth, y1: box.offsetTop } : { x0: 0, y0: 10, x1: 10, y1: 10 };
    setMissingBox((b) => (b && b.x0 === next.x0 && b.x1 === next.x1 && b.y0 === next.y0 ? b : next));
  }, [anchor, frame.w, frame.h]);
  const at = anchor === "missing" ? missingBox ?? { x0: 0, y0: 10, x1: 10, y1: 10 } : anchor;
  const spot = popupSpot(at, frame, size);
  return (
    <div
      ref={el}
      className={`spp-pop${sheet ? " sheet" : ""}${leaving ? " out" : ""}`}
      style={sheet ? undefined : { left: spot.left, top: spot.top }}
      role="dialog"
      aria-label={label}
      inert={leaving}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="spp-pophead">
        {head}
        <button type="button" className="icon-btn spp-close" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
      </div>
      <div className="spp-popbody">{children}</div>
    </div>
  );
}

/** The pop-up's heading: the letter, the name and the service. */
function Head({ letter, name, sub }: { letter: string | null; name: string; sub: string }) {
  return (
    <>
      {letter ? <span className="sp-letter" aria-hidden="true">{letter}</span> : <span className="sp-letter spp-noletter" aria-hidden="true"><Icon name="pin" size={16} /></span>}
      <span className="sp-areatitle"><b>{name}</b><small>{sub}</small></span>
    </>
  );
}

/** A plan area's pop-up: Service and Location for people who can edit, its status, its photos and Generate with AI, and Delete. */
export function AreaPopup({ data, shapes, shape, letter, label, editable, frame, anchor, leaving, onClose, onEdit, onPatch, onRemove }: {
  data: SitePlanData;
  shapes: Shape[];
  shape: Shape;
  letter: string;
  label: string;
  editable: boolean;
  frame: { w: number; h: number };
  anchor: Box;
  leaving: boolean;
  onClose(): void;
  onEdit(): void;
  onPatch(id: string, p: Partial<Shape>): void;
  onRemove(id: string): void;
}) {
  const st = areaState(data, shape);
  return (
    <PlanPopup frame={frame} anchor={anchor} leaving={leaving} label={`Area ${letter}, ${label}`} onClose={onClose}
      head={<Head letter={letter} name={label} sub={shape.service ? serviceLabel(shape.service) : "No service yet"} />}>
      <AreaTag data={data} shape={shape} />
      {st.ready && !st.linked && !data.openVisit && <p className="sp-wait">{waitNote(data)}</p>}
      {editable && <AreaFields data={data} shapes={shapes} shape={shape} name={letter} onEdit={onEdit} onPatch={onPatch} />}
      <AreaPhotos shapeId={shape.id} ready={st.ready} />
      {editable && <button type="button" className="linkbtn sp-del" onClick={() => onRemove(shape.id)}>Delete area {letter}</button>}
    </PlanPopup>
  );
}

/** A Missing entry's pop-up (D-232): its photos and Generate with AI, and Draw this area, which starts the Area tool with its service and
 *  location set. A place the plan cannot hold (lighting, a location's other photos) only has its photos. */
export function PlacePopup({ place, kind, canDraw, drawNote, frame, leaving, onClose, onDraw }: {
  place: PhotoPlace;
  kind: "missing" | "photos";
  canDraw: boolean;
  /** Why it cannot be drawn, when it cannot. */
  drawNote: string | null;
  frame: { w: number; h: number };
  leaving: boolean;
  onClose(): void;
  onDraw(): void;
}) {
  return (
    <PlanPopup frame={frame} anchor="missing" leaving={leaving} label={place.title} onClose={onClose}
      head={<Head letter={place.letter} name={place.title} sub={serviceLabel(place.service)} />}>
      <p className="muted spp-popnote">{kind === "missing" ? "Not on the site plan yet." : "Photos only: the site plan has no areas for this."}</p>
      {kind === "missing" && canDraw && (
        <button type="button" className="btn small primary spp-draw" onClick={onDraw}><Icon name="plus" size={16} /> Draw this area</button>
      )}
      {kind === "missing" && !canDraw && drawNote && <p className="muted spp-popnote">{drawNote}</p>}
      <PlacePhotos place={place} />
    </PlanPopup>
  );
}

/** The Missing box (D-232): translucent, over the canvas's top left corner, collapsible. Hidden when there is nothing to list. */
export function MissingBox({ missing, photosOnly, opened, onOpen }: {
  missing: PhotoPlace[];
  photosOnly: PhotoPlace[];
  /** The entry whose pop-up is open. */
  opened: string | null;
  onOpen(key: string): void;
}) {
  const loading = usePhotosLoading();
  /** Opened or folded by hand; until then it is open while something is missing (or an entry was opened). */
  const [open, setOpen] = useState<boolean | null>(null);
  if (loading) return <SitePlanMissingSkeleton />;
  if (missing.length === 0 && photosOnly.length === 0) return null;
  const nothing = missing.length === 0;
  // With nothing missing the box starts folded: it then only holds the photos-only places.
  const isOpen = open ?? (!nothing || opened !== null);
  const row = (p: PhotoPlace, text: ReactNode) => (
    <li key={p.key}>
      <button type="button" className={`spm-row${opened === p.key ? " on" : ""}`} aria-pressed={opened === p.key} onClick={() => onOpen(p.key)}>
        {p.letter ? <span className="spm-letter" aria-hidden="true">{p.letter}</span> : <span className="spm-letter spm-whole" aria-hidden="true" />}
        <span className="spm-text">{text}</span>
        {p.photos.length + p.pictures.length > 0 && <span className="spm-n" title="Photos and AI pictures">{p.photos.length + p.pictures.length}<span className="sr"> photos</span></span>}
      </button>
    </li>
  );
  return (
    <section className={`spm sp-in${isOpen ? " open" : ""}`} aria-label="Missing from the site plan" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="spm-head" aria-expanded={isOpen} aria-controls="spm-body" onClick={() => setOpen(!isOpen)}>
        <span>{nothing ? "Nothing missing" : "Missing"}</span>
        {!nothing && <span className="spm-count">{missing.length}<span className="sr"> not on the plan</span></span>}
        <svg className="spm-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
      </button>
      <div className="spm-body" id="spm-body" inert={!isOpen}>
        <div className="spm-inner">
          {missingGroups(missing).map((g) => (
            <div key={g.areaId} className="spm-group">
              <h4>{g.location}<small>{serviceLabel(g.service)}</small></h4>
              <ul>{g.places.map((p) => row(p, p.letter ? `Area ${p.letter}` : "Whole location"))}</ul>
            </div>
          ))}
          {photosOnly.length > 0 && (
            <div className="spm-group">
              <h4>Photos only<small>Not drawn on a plan</small></h4>
              <ul>{photosOnly.map((p) => row(p, <>{p.title}<small>{serviceLabel(p.service)}</small></>))}</ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
