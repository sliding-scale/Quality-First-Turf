"use client";

/* The site plan's grid canvas (D-220), view only: the property drawn to scale in feet on a grid of 1, 5 and 10 ft lines, with smooth zoom
   and pan, North up or squared to the lot. Everything on the ground is drawn in feet (convex/crm/lib/sitePlanFeet.ts) inside one group
   that the view moves, turns and scales; text, the scale bar and the north arrow are drawn in screen pixels so they keep their size.
   The editing tools (Task 8) sit on top through `overlay` (feet), `screenOverlay` (pixels) and the pointer callbacks; this file only
   reports presses and moves its own view. The plan is still stored as latitude and longitude. */

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { areaSqFt, centroid, lotSides, type LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { fromFeet, planOrigin, referenceCorner, toFeet, type Ft } from "@/convex/crm/lib/sitePlanFeet";
import { isLight, type AssetKind } from "@/convex/crm/lib/sitePlanAssetStarter";
import { lightSize } from "@/lib/sheet-fit";
import { fillFor } from "@/lib/site-plan-fills";
import { useCoarsePointer } from "@/lib/pipeline";
import { readSession, writeSession } from "@/lib/store";
import {
  MAX_SCALE,
  MIN_SCALE,
  feetLabel,
  fitView,
  ftToScreen,
  gridSteps,
  lerpView,
  panBy,
  parseView,
  scaleBar,
  screenToFt,
  squareToLot,
  toGridFrame,
  zoomAt,
  type View,
} from "@/lib/site-plan-view";
import { FillPatterns, type Shape } from "./site-plan-canvas";
import { EntranceMark, PlanSymbol } from "./site-plan-symbols";

/** The parts of a plan the canvas draws (`api.crm.sitePlan.get`'s `plan` fits). */
export type GridPlan = {
  center: LatLng;
  parcel: { points: LatLng[]; county?: string; apn?: string } | null;
  house: { points: LatLng[] } | null;
  shapes: Shape[];
  lots?: { points: LatLng[]; apn?: string }[];
  buildings?: LatLng[][];
  streets?: { name: string; points: LatLng[] }[];
  /** The property's entrance (D-240): where it is and the way into the property, in degrees (0 east, 90 south). */
  entrance?: { at: LatLng; angle: number } | null;
};
export type GridItem = { id: string; assetId: string; at: LatLng; rotation: number; place?: string };
/** A row of the item list (`api.crm.sitePlanAssets.list` fits). Inactive rows still draw. */
export type GridAsset = { _id: string; kind: AssetKind; symbol: string; color: string; spread: number };

/** Everything an overlay or a pointer handler needs to work in the canvas's coordinates. */
export type GridGeom = {
  /** The feet plane's 0,0 (the lot's middle, else the located point). */
  origin: LatLng;
  /** The lot's reference corner in feet: the grid runs through it, and typed positions count from it. */
  corner: Ft;
  view: View;
  /** The canvas size in screen pixels. */
  w: number;
  h: number;
  /** Feet in one screen pixel: multiply a pixel size by it to draw in feet at a constant screen size. */
  k: number;
  toFt(p: LatLng): Ft;
  toLatLng(q: Ft): LatLng;
  toScreen(q: Ft): Ft;
};

export type GridPointerHandler = (at: Ft, e: ReactPointerEvent<SVGSVGElement>, view: View, geom: GridGeom) => void;

export type GridCanvasProps = {
  plan: GridPlan;
  /** The placed items, passed apart from the plan so an editor can show its own unsaved copy. */
  items: GridItem[];
  assets: GridAsset[];
  /** Null until the canvas has measured itself: it then fits the property and reports that view through `onView`. */
  view: View | null;
  onView(v: View): void;
  /** Selected item ids, shape ids or "house": drawn highlighted, and a selected area shows its drawn lengths. */
  selection?: string[];
  /** Each area's name on the map, such as "Front Yard A"; else the area's own name or location. */
  labels?: Record<string, string>;
  /** Drawn in feet, inside the view's group, above the items. A function gets the geometry. */
  overlay?: ReactNode | ((g: GridGeom) => ReactNode);
  /** Drawn in screen pixels above everything (labels for a shape being drawn, guides). */
  screenOverlay?: ReactNode | ((g: GridGeom) => ReactNode);
  /** HTML laid over the canvas inside its frame, after the view's own buttons (the Missing box and the area pop-up, D-232). */
  layer?: ReactNode | ((g: GridGeom) => ReactNode);
  /** Called for each primary press (not a space-bar or middle-button pan, not a second finger). Call `e.preventDefault()` to claim the
   *  press: its moves and its release then come to you and the canvas does not pan. Moves and releases are captured by the svg, so their
   *  `e.target` is the svg: hit-test (`closest("[data-item],[data-shape]")`) on the press, not later. Mouse back/forward buttons are ignored. */
  onPointerDown?: GridPointerHandler;
  /** A claimed press's moves, and with a mouse every hover move (`e.buttons` is 0). */
  onPointerMove?: GridPointerHandler;
  /** A claimed press's release, and a tap (under 6 px of movement) on an unclaimed press. */
  onPointerUp?: GridPointerHandler;
  /** A claimed press ended without a release: a second finger turned it into a pinch, or the browser cancelled it. */
  onPointerCancel?(): void;
  /** An unclaimed press drags the view (default true). With `panOnEmpty={false}` an unclaimed press is treated as a hover: its moves go to
   *  `onPointerMove` and its release does not fire `onPointerUp` (no tap). */
  panOnEmpty?: boolean;
  showNeighbours: boolean;
  onShowNeighbours(on: boolean): void;
  /** Extra buttons for the toolbar column, below the view's own. */
  toolbar?: ReactNode;
  className?: string;
};

/** A tap that wobbles a few pixels is still a tap. */
const TAP = 6;
const GLIDE_MS = 200;
const BUTTON_ZOOM = 1.5;

type Pt = { x: number; y: number };
type Gesture =
  | { kind: "pan"; id: number; x: number; y: number; from: View; moved: boolean; tap: boolean }
  | { kind: "pinch"; from: View; mid: Pt; dist: number }
  | { kind: "claimed"; id: number }
  | null;

const path = (pts: Ft[], closed: boolean) => (pts.length ? pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ") + (closed ? " Z" : "") : "");
const call = <T,>(v: ReactNode | ((g: T) => ReactNode), g: T): ReactNode => (typeof v === "function" ? (v as (g: T) => ReactNode)(g) : v);
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Space belongs to a focused control (a button's activation, a field's typing), not to the canvas's pan. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("button, [role=button], input, select, textarea") !== null);

/** The view of one plan, kept for this browser tab (sessionStorage) so going back to the plan finds it where it was. Use it under a
 *  client-only parent (the Site plan tab draws after its query), and give the canvas a `key` per plan. */
export function useGridView(planKey: string): [View | null, (v: View) => void] {
  const key = `sp-grid-view:${planKey}`;
  const [view, setView] = useState<View | null>(() => parseView(readSession(key)));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The view not yet written, so leaving the plan mid-pan still keeps it. */
  const pending = useRef<{ key: string; view: View } | null>(null);
  useEffect(() => {
    const t = timer;
    const p = pending;
    return () => {
      if (t.current) clearTimeout(t.current);
      if (p.current) writeSession(p.current.key, JSON.stringify(p.current.view));
      p.current = null;
    };
  }, []);
  const set = useCallback((v: View) => {
    setView(v);
    // A pan sends a view every frame; storage is written once it settles.
    pending.current = { key, view: v };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      writeSession(key, JSON.stringify(v));
      pending.current = null;
    }, 250);
  }, [key]);
  return [view, set];
}

export function GridCanvas(props: GridCanvasProps) {
  const { plan, items, assets, view, onView, selection, showNeighbours } = props;
  const frame = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<"" | "grab" | "panning">("");
  const coarse = useCoarsePointer();

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The plan in feet. Recomputed when the plan changes, not when the view moves.
  const origin = useMemo(() => planOrigin(plan), [plan]);
  const corner = useMemo(() => referenceCorner(plan.parcel?.points ?? null, origin), [plan.parcel, origin]);
  const feet = useMemo(() => {
    const f = (pts: LatLng[]) => pts.map((p) => toFeet(p, origin));
    return {
      parcel: plan.parcel ? f(plan.parcel.points) : null,
      house: plan.house ? f(plan.house.points) : null,
      shapes: plan.shapes.map((s) => ({ s, pts: f(s.points) })),
      lots: (plan.lots ?? []).map((l) => f(l.points)),
      buildings: (plan.buildings ?? []).map(f),
      streets: (plan.streets ?? []).map((s) => ({ name: s.name, pts: f(s.points) })),
    };
  }, [plan, origin]);
  const assetMap = useMemo(() => new Map(assets.map((a) => [a._id, a])), [assets]);
  const placed = useMemo(
    () =>
      items
        .flatMap((it) => {
          const a = assetMap.get(it.assetId);
          return a ? [{ it, a, at: toFeet(it.at, origin), light: isLight(a.kind) }] : [];
        })
        // Big trees first, so shrubs and lights sit on top of them (as the sheet).
        .sort((p, q) => Number(p.light) - Number(q.light) || q.a.spread - p.a.spread),
    [items, assetMap, origin],
  );
  /** Everything Fit property frames: the lot, the house, the drawing and the items. */
  const fitPoints = useMemo(
    () => [...(feet.parcel ?? []), ...(feet.house ?? []), ...feet.shapes.flatMap((s) => s.pts), ...placed.map((p) => p.at)],
    [feet, placed],
  );

  // The latest values, for the native listeners and the glide.
  const live = useRef({ view, size, onView });
  useEffect(() => { live.current = { view, size, onView }; });

  // The first view: fit the property once the canvas has a size.
  const { w, h } = size;
  useEffect(() => {
    if (!view && w > 0 && h > 0) onView(fitView(fitPoints, w, h));
  }, [view, w, h, fitPoints, onView]);

  // The buttons glide to their view in 200 ms (none under reduced motion); any press or wheel stops the glide.
  const glideFrame = useRef(0);
  const stopGlide = () => cancelAnimationFrame(glideFrame.current);
  useEffect(() => () => cancelAnimationFrame(glideFrame.current), []);
  function glide(to: View) {
    stopGlide();
    const from = live.current.view;
    if (!from || calm()) return onView(to);
    let start = -1;
    const step = (now: number) => {
      if (start < 0) start = now;
      const t = Math.min(1, (now - start) / GLIDE_MS);
      live.current.onView(lerpView(from, to, 1 - (1 - t) ** 3));
      if (t < 1) glideFrame.current = requestAnimationFrame(step);
    };
    glideFrame.current = requestAnimationFrame(step);
  }

  const mounted = !!view && w > 0;
  // Wheel and trackpad pinch zoom at the pointer. A native listener, as React's wheel listener cannot stop the page scrolling.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const { view: v, size: s, onView: set } = live.current;
      if (!v) return;
      e.preventDefault();
      cancelAnimationFrame(glideFrame.current);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * s.h : e.deltaY;
      // A trackpad pinch arrives as a wheel with ctrlKey and small deltas.
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
      const r = el.getBoundingClientRect();
      const next = zoomAt(v, s.w, s.h, e.clientX - r.left, e.clientY - r.top, factor);
      // Several wheel events can arrive before React renders: each builds on the last, so no zoom step is lost.
      live.current.view = next;
      set(next);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [mounted]);

  // Space + drag pans with a mouse, while the pointer is over the canvas and no field has focus.
  const space = useRef(false);
  const hover = useRef(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !hover.current || typing(e.target)) return;
      e.preventDefault();
      if (!space.current) { space.current = true; setMode((m) => m || "grab"); }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      space.current = false;
      setMode((m) => (m === "grab" ? "" : m));
    };
    const blur = () => { space.current = false; setMode(""); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const k = view ? 1 / view.scale : 1;
  const geom: GridGeom | null = view && w > 0
    ? { origin, corner, view, w, h, k, toFt: (p) => toFeet(p, origin), toLatLng: (q) => fromFeet(q, origin), toScreen: (q) => ftToScreen(view, w, h, q) }
    : null;

  // Presses: one finger or the mouse goes to the caller or pans; a second finger pinches (zoom and pan together).
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<Gesture>(null);
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pair = () => {
    const [a, b] = [...pointers.current.values()];
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  function down(e: ReactPointerEvent<SVGSVGElement>) {
    if (!view || !geom) return;
    stopGlide();
    // The right button is for the browser; back/forward (3, 4) and beyond are not presses on the plan.
    if (e.button > 2 || (e.pointerType === "mouse" && e.button === 2)) return;
    // The middle button pans here, not Chrome's autoscroll.
    if (e.button === 1) e.preventDefault();
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      if (gesture.current?.kind === "claimed") props.onPointerCancel?.();
      gesture.current = { kind: "pinch", from: view, ...pair() };
      setMode("panning");
      return;
    }
    if (pointers.current.size > 2) return;
    const at = screenToFt(view, w, h, p.x, p.y);
    if (space.current || e.button === 1) {
      gesture.current = { kind: "pan", id: e.pointerId, x: p.x, y: p.y, from: view, moved: false, tap: false };
      return;
    }
    props.onPointerDown?.(at, e, view, geom);
    if (e.defaultPrevented) gesture.current = { kind: "claimed", id: e.pointerId };
    else if (props.panOnEmpty !== false) gesture.current = { kind: "pan", id: e.pointerId, x: p.x, y: p.y, from: view, moved: false, tap: true };
    else gesture.current = null;
  }

  function move(e: ReactPointerEvent<SVGSVGElement>) {
    if (!view || !geom) return;
    const p = local(e);
    const at = screenToFt(view, w, h, p.x, p.y);
    if (readout.current) {
      const r = { x: at.x - corner.x, y: at.y - corner.y };
      readout.current.textContent = `${r.x < 0 ? "W" : "E"} ${feetLabel(Math.abs(r.x))} · ${r.y < 0 ? "N" : "S"} ${feetLabel(Math.abs(r.y))}`;
    }
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const now = pair();
      onView(panBy(zoomAt(g.from, w, h, g.mid.x, g.mid.y, now.dist / g.dist), now.mid.x - g.mid.x, now.mid.y - g.mid.y));
      return;
    }
    if (g?.kind === "pan" && g.id === e.pointerId) {
      const dx = p.x - g.x;
      const dy = p.y - g.y;
      if (!g.moved && Math.hypot(dx, dy) < TAP) return;
      if (!g.moved) { g.moved = true; setMode("panning"); }
      onView(panBy(g.from, dx, dy));
      return;
    }
    if (!g || (g.kind === "claimed" && g.id === e.pointerId)) props.onPointerMove?.(at, e, view, geom);
  }

  function up(e: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      // Lifting one finger of a pinch ends it; the other does not start a pan with a jump.
      if (pointers.current.size === 0) { gesture.current = null; setMode(space.current ? "grab" : ""); }
      return;
    }
    if (!g || !("id" in g) || g.id !== e.pointerId) return;
    gesture.current = null;
    setMode(space.current ? "grab" : "");
    if (!view || !geom) return;
    const p = local(e);
    const at = screenToFt(view, w, h, p.x, p.y);
    if (g.kind === "claimed" || (g.kind === "pan" && g.tap && !g.moved)) props.onPointerUp?.(at, e, view, geom);
  }

  /** A pointer gone without a release: the browser cancelled it, or its capture was lost. A lost capture also follows every normal
   *  release; that pointer is already gone from `pointers`, so nothing happens twice. */
  function cancel(e: ReactPointerEvent<SVGSVGElement>) {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (g?.kind === "claimed" && g.id === e.pointerId) props.onPointerCancel?.();
    if ((g && "id" in g && g.id === e.pointerId) || pointers.current.size === 0) { gesture.current = null; setMode(space.current ? "grab" : ""); }
  }

  const selKey = (selection ?? []).join("\n");
  const lotFt = feet.parcel;
  const squared = lotFt ? squareToLot(lotFt) : 0;
  const near = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180) < 0.05;

  return (
    <div className={`spg${props.className ? ` ${props.className}` : ""}`}>
      <div className={`spg-frame${coarse ? " coarse" : ""}`} ref={frame}>
        {!view || !geom ? (
          <div className="spg-wait" role="status" aria-busy="true"><span className="sr">Loading…</span><span className="sk" /></div>
        ) : (
          <svg
            ref={svg}
            className={`spg-svg${mode ? ` ${mode}` : ""}`}
            width={w}
            height={h}
            viewBox={`0 0 ${w} ${h}`}
            role="img"
            aria-label="Site plan drawn to scale on a grid in feet"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onPointerEnter={() => { hover.current = true; }}
            onPointerLeave={() => { hover.current = false; if (readout.current) readout.current.textContent = ""; }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <rect className="spg-paper" width={w} height={h} data-ground="" />
            <g transform={`translate(${w / 2} ${h / 2}) rotate(${view.angle}) scale(${view.scale}) translate(${-view.cx} ${-view.cy})`}>
              <Ground feet={feet} k={k} selKey={selKey} neighbours={showNeighbours} />
            </g>
            <Grid view={view} w={w} h={h} corner={corner} />
            <g transform={`translate(${w / 2} ${h / 2}) rotate(${view.angle}) scale(${view.scale}) translate(${-view.cx} ${-view.cy})`}>
              <Items placed={placed} k={k} selKey={selKey} hitPx={coarse ? 22 : 12} />
              {call(props.overlay, geom)}
            </g>
            <Labels plan={plan} feet={feet} geom={geom} selKey={selKey} labels={props.labels} neighbours={showNeighbours} />
            {plan.entrance && (() => {
              const s = geom.toScreen(toFeet(plan.entrance.at, origin));
              return <EntranceMark x={s.x} y={s.y} angle={plan.entrance.angle + view.angle} k={1} on={selKey.split("\n").includes("entrance")} />;
            })()}
            <ScaleBar view={view} w={w} h={h} corner={corner} />
            {call(props.screenOverlay, geom)}
          </svg>
        )}
        {view && geom && (
          <>
            <div className="spg-tools" role="toolbar" aria-label="View">
              <button type="button" aria-label="Zoom in" title="Zoom in" disabled={view.scale >= MAX_SCALE} onClick={() => glide(zoomAt(view, w, h, w / 2, h / 2, BUTTON_ZOOM))}>+</button>
              <button type="button" aria-label="Zoom out" title="Zoom out" disabled={view.scale <= MIN_SCALE} onClick={() => glide(zoomAt(view, w, h, w / 2, h / 2, 1 / BUTTON_ZOOM))}>−</button>
              <button type="button" aria-label="Fit property" title="Fit property" onClick={() => glide(fitView(fitPoints, w, h, view.angle))}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /></svg>
              </button>
              <button type="button" aria-label="Square to lot" title="Square to lot" disabled={!lotFt || near(view.angle, squared)} onClick={() => glide({ ...view, angle: squared })}>
                {/* The lot, tilted, with a turning arrow (D-220 item 11). */}
                <svg className="spg-squarelot" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9.1 16.4 12.5 13 21.9 3.6 18.5Z" /><path d="M12.5 2.8a8.5 8.5 0 0 1 8.3 5.4M21.4 4.4l-.6 3.8-3.7-1.2" /></svg>
              </button>
              <button type="button" aria-label="North up" title="North up" disabled={near(view.angle, 0)} onClick={() => glide({ ...view, angle: 0 })}>
                {/* A compass needle, its north half filled, with an N (D-220 item 11). */}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 3.5 14.5 12 11 20.5 7.5 12Z" /><path d="M11 3.5 14.5 12h-7Z" fill="currentColor" /><path d="M17 8.5v-5l3.5 5v-5" /></svg>
              </button>
              <button type="button" className="spg-toggle" aria-pressed={showNeighbours} aria-label="Neighbours" title={showNeighbours ? "Hide neighbours" : "Show neighbours"} onClick={() => props.onShowNeighbours(!showNeighbours)}>
                {/* Two houses side by side (D-220 item 11). */}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12.5 6.5 8l4.5 4.5V19H2Z" /><path d="M13 12.5 17.5 8l4.5 4.5V19H13Z" /><path d="M5 19v-3.5h3V19M16 19v-3.5h3V19" /></svg>
              </button>
              {props.toolbar}
            </div>
            <div className="spg-north" aria-hidden="true">
              <svg viewBox="-20 -20 40 40" style={{ transform: `rotate(${view.angle}deg)` }}>
                <path className="spg-north-arrow" d="M0 -15 6 6 0 2 -6 6Z" />
                <text y={15} textAnchor="middle">N</text>
              </svg>
            </div>
            <div className="spg-foot">
              <span className="spg-readout" ref={readout} title="Pointer position from the lot's reference corner" />
            </div>
            {call(props.layer, geom)}
          </>
        )}
      </div>
    </div>
  );
}

type Feet = {
  parcel: Ft[] | null;
  house: Ft[] | null;
  shapes: { s: Shape; pts: Ft[] }[];
  lots: Ft[][];
  buildings: Ft[][];
  streets: { name: string; pts: Ft[] }[];
};

/** The neighbours (faint, when shown), the lot, the areas with their material fills, the driveway, the property line and the house. Drawn
 *  in feet; stroke widths in `k` (feet per screen pixel) so they keep their screen size. Kept apart so a pan does not redraw it. */
const Ground = memo(function Ground({ feet, k, selKey, neighbours }: { feet: Feet; k: number; selKey: string; neighbours: boolean }) {
  const sel = new Set(selKey ? selKey.split("\n") : []);
  return (
    <>
      <FillPatterns k={k} prefix="spg-" />
      {neighbours && (
        <g className="spg-neighbours">
          {feet.lots.map((l, i) => <path key={`l${i}`} className="spg-nlot" d={path(l, true)} strokeWidth={1.2 * k} />)}
          {feet.buildings.map((b, i) => <path key={`b${i}`} className="spg-nbuilding" d={path(b, true)} strokeWidth={1 * k} />)}
          {feet.streets.map((s, i) => <path key={`s${i}`} className="spg-nstreet" d={path(s.pts, false)} strokeWidth={1 * k} />)}
        </g>
      )}
      {feet.parcel && <path className="spg-parcel" d={path(feet.parcel, true)} strokeWidth={2.5 * k} />}
      {feet.shapes.map(({ s, pts }) => {
        const fill = s.kind === "area" && s.closed ? fillFor(s.service) : null;
        const on = sel.has(s.id);
        return (
          <g key={s.id} className="spg-shapebox">
            <path
              className={`spg-shape ${s.kind}${s.closed ? "" : " open"}${on ? " on" : ""}`}
              d={path(pts, s.closed)}
              strokeWidth={(on ? 2.5 : 1.5) * k}
              strokeDasharray={s.kind === "property" ? `${8 * k} ${6 * k}` : undefined}
              style={fill ? { fill: `url(#spg-${fill})`, fillOpacity: 1 } : undefined}
            />
            {/* A wide invisible line makes a thin outline easy to hit with a finger. */}
            <path className="spg-hit" d={path(pts, s.closed)} data-shape={s.id} strokeWidth={18 * k} style={{ pointerEvents: s.closed && s.kind !== "property" ? "all" : "stroke" }} />
          </g>
        );
      })}
      {feet.house && <path className={`spg-house${sel.has("house") ? " on" : ""}`} d={path(feet.house, true)} data-shape="house" strokeWidth={(sel.has("house") ? 2.5 : 1.5) * k} />}
    </>
  );
});

type Placed = { it: GridItem; a: GridAsset; at: Ft; light: boolean };

/** The placed items at their real spread; lights and transformers at 1 ft, never under 8 screen pixels (D-220). Each carries
 *  `data-item` and a round hit area of at least `hitPx` screen pixels for a finger. */
const Items = memo(function Items({ placed, k, selKey, hitPx }: { placed: Placed[]; k: number; selKey: string; hitPx: number }) {
  const sel = new Set(selKey ? selKey.split("\n") : []);
  return (
    <g className="spg-items">
      {placed.map(({ it, a, at, light }) => {
        const size = light ? lightSize(1, k) : a.spread;
        const on = sel.has(it.id);
        return (
          <g key={it.id} className={`spg-item${on ? " on" : ""}`} data-item={it.id}>
            <circle className="spg-itemhit" cx={at.x} cy={at.y} r={Math.max(size / 2, hitPx * k)} />
            <PlanSymbol symbol={a.symbol} color={a.color} size={size} rotation={it.rotation} x={at.x} y={at.y} />
            {on && <circle className="spg-ring" cx={at.x} cy={at.y} r={size / 2 + 4 * k} strokeWidth={2 * k} />}
          </g>
        );
      })}
    </g>
  );
});

/** The grid: a line every 1 ft, stronger every 5 ft, darkest every 10 ft; lines closer than 6 screen pixels are left out. It runs through
 *  the lot's reference corner and is level with the screen, so it turns with the view when squared to the lot. */
function Grid({ view, w, h, corner }: { view: View; w: number; h: number; corner: Ft }) {
  const steps = gridSteps(view.scale);
  if (!steps.length) return null;
  const c = toGridFrame({ x: view.cx, y: view.cy }, view.angle, corner);
  const hw = w / 2 / view.scale;
  const hh = h / 2 / view.scale;
  const step = steps[0];
  const d: Record<number, string> = { 1: "", 5: "", 10: "" };
  const weight = (n: number) => (n % 10 === 0 ? 10 : n % 5 === 0 ? 5 : 1);
  for (let n = Math.ceil((c.x - hw) / step) * step; n <= c.x + hw; n += step) d[weight(Math.round(n))] += `M${n} ${c.y - hh}V${c.y + hh}`;
  for (let n = Math.ceil((c.y - hh) / step) * step; n <= c.y + hh; n += step) d[weight(Math.round(n))] += `M${c.x - hw} ${n}H${c.x + hw}`;
  const k = 1 / view.scale;
  return (
    <g className="spg-grid" transform={`translate(${w / 2} ${h / 2}) scale(${view.scale}) translate(${-c.x} ${-c.y})`} aria-hidden="true">
      {d[1] && <path className="g1" d={d[1]} strokeWidth={k} />}
      {d[5] && <path className="g5" d={d[5]} strokeWidth={k} />}
      {d[10] && <path className="g10" d={d[10]} strokeWidth={1.25 * k} />}
    </g>
  );
}

/** Text along a screen line from a to b, kept upright. */
function along(key: string, a: Pt, b: Pt, at: Pt, text: string, cls: string) {
  let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return <text key={key} className={cls} x={at.x} y={at.y} transform={`rotate(${angle.toFixed(1)} ${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>{text}</text>;
}

/** A shape's side lengths as drawn, in screen pixels, each marked "≈" (the drawing never sets a size: D-173, D-218). Sides under 36 screen
 *  pixels are left unlabelled. For the editor's shape being drawn too. */
export function DrawnSides({ points, closed, geom, prefix = "d" }: { points: Ft[]; closed: boolean; geom: GridGeom; prefix?: string }) {
  const n = closed ? points.length : points.length - 1;
  const out: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const ft = Math.hypot(b.x - a.x, b.y - a.y);
    const p = geom.toScreen(a);
    const q = geom.toScreen(b);
    if (Math.hypot(q.x - p.x, q.y - p.y) < 36) continue;
    // Set off the line by 10 px so the text does not sit on the outline.
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const at = { x: (p.x + q.x) / 2 + ((q.y - p.y) / len) * 10, y: (p.y + q.y) / 2 - ((q.x - p.x) / len) * 10 };
    out.push(along(`${prefix}${i}`, p, q, at, `≈ ${feetLabel(ft)}`, "spg-label spg-drawn"));
  }
  return <>{out}</>;
}

/** Everything written on the plan, in screen pixels: the lot's side lengths, the areas' names (a selected area also its drawn lengths and
 *  size), the driveway, the street names with the neighbours, and the reference corner. */
function Labels({ plan, feet, geom, selKey, labels, neighbours }: { plan: GridPlan; feet: Feet; geom: GridGeom; selKey: string; labels?: Record<string, string>; neighbours: boolean }) {
  const { w, h } = geom;
  const sel = new Set(selKey ? selKey.split("\n") : []);
  const s = (p: LatLng) => geom.toScreen(geom.toFt(p));
  const inView = (q: Pt) => q.x > -40 && q.x < w + 40 && q.y > -40 && q.y < h + 40;
  const out: ReactNode[] = [];
  if (neighbours) {
    feet.streets.forEach((st, i) => {
      if (st.pts.length < 2) return;
      let best = 0;
      for (let j = 1; j < st.pts.length - 1; j++) {
        const len = (m: number) => Math.hypot(st.pts[m + 1].x - st.pts[m].x, st.pts[m + 1].y - st.pts[m].y);
        if (len(j) > len(best)) best = j;
      }
      const p = geom.toScreen(st.pts[best]);
      const q = geom.toScreen(st.pts[best + 1]);
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      if (inView(mid)) out.push(along(`st${i}`, p, q, mid, st.name, "spg-label spg-street"));
    });
  }
  if (plan.parcel) {
    lotSides(plan.parcel.points, true).forEach((side, i) => {
      const p = s(side.from);
      const q = s(side.to);
      const at = s(side.at);
      if (side.feet < 8 || Math.hypot(q.x - p.x, q.y - p.y) < 40 || !inView(at)) return;
      out.push(along(`side${i}`, p, q, at, `${Math.round(side.feet)}'`, "spg-label spg-dim"));
    });
  }
  feet.shapes.forEach(({ s: sh, pts }) => {
    if (sh.kind === "property" || pts.length === 0) return;
    const c = s(centroid(sh.points));
    const name = sh.kind === "driveway" ? "Driveway" : (labels?.[sh.id] ?? sh.name ?? sh.location ?? "");
    const on = sel.has(sh.id) && sh.kind === "area";
    if (name && inView(c)) out.push(<text key={`n${sh.id}`} className="spg-label" x={c.x} y={c.y}>{name}</text>);
    if (on) {
      out.push(<DrawnSides key={`ds${sh.id}`} points={pts} closed={sh.closed} geom={geom} prefix={`${sh.id}-`} />);
      if (sh.closed && pts.length >= 3 && inView(c)) {
        out.push(<text key={`a${sh.id}`} className="spg-label spg-drawn" x={c.x} y={c.y + (name ? 16 : 0)}>{`≈ ${Math.round(areaSqFt(sh.points)).toLocaleString("en-US")} sq ft drawn`}</text>);
      }
    }
  });
  const rc = geom.toScreen(geom.corner);
  return (
    <g className="spg-labels" aria-hidden="true">
      {out}
      {inView(rc) && (
        <g className="spg-corner" transform={`translate(${rc.x} ${rc.y})`}>
          <title>Reference corner: positions are measured from here</title>
          <circle r={5} />
          <path d="M-9 0H9M0 -9V9" />
        </g>
      )}
    </g>
  );
}

/** The scale bar, bottom left, lying on the grid (user, 2026-12-13): it starts on a grid line, is a whole number of the squares drawn, has a
 *  tick at every grid line it crosses, and is labelled with its length only ("20 ft"). It follows the grid as the view pans, zooms and turns. */
function ScaleBar({ view, w, h, corner }: { view: View; w: number; h: number; corner: Ft }) {
  const b = scaleBar(view, w, h, corner);
  const last = b.ticks.length - 1;
  const ticks = b.ticks.map((t, i) => `M${t} ${b.y}V${b.y - (i === 0 || i === last ? 9 : 5)}`).join("");
  return (
    <g className="spg-scale" aria-hidden="true">
      <path className="spg-scale-halo" d={`M${b.x0} ${b.y}H${b.x1}${ticks}`} />
      <path className="spg-scale-bar" d={`M${b.x0} ${b.y}H${b.x1}`} />
      <path className="spg-scale-ticks" d={ticks} />
      <text className="spg-label spg-scale-label" x={b.x0} y={b.y - 17}>{`${b.feet} ft`}</text>
    </g>
  );
}
