"use client";

/* The site plan's picture (D-171, D-173, D-182), drawn like a county assessor's map on white paper: every lot of the neighbourhood with its
   parcel number, the customer's lot highlighted with its side lengths, the buildings and the street names, and on top the areas, driveway
   and property line the salesperson marks. One SVG in Web Mercator pixels. It only reports taps, drags and selections; site-plan-tab.tsx
   owns the plan. */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { centroid, fromWorldPx, lengthFt, lotSides, worldPx, type LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { freehandOutline, type Pt } from "@/lib/freehand";
import { pxPerFoot, lightSize, SHEET_ZOOM } from "@/lib/sheet-fit";
import { FILLS } from "@/lib/site-plan-fills";
import { PlanSymbol } from "./site-plan-symbols";

export type Shape = { id: string; kind: "area" | "driveway" | "property"; name?: string; service?: string; location?: string; /** The visit's area it was drawn for (D-232). */ visitPlace?: string; points: LatLng[]; closed: boolean };

export const MIN_ZOOM = 18;
export const MAX_ZOOM = 21;
/** Move the map, draw an area corner by corner (user, 2026-12-03), or draw one freehand (user, 2026-12-04). Move the pin was removed. */
export type Tool = "move" | "area" | "free";

/** The picture is this many map pixels across at every zoom, so zooming in shows less ground. */
const SPAN = 512;

type Press =
  | { kind: "map"; x: number; y: number; from: LatLng; moved: boolean; shape: string | null; first: boolean }
  | { kind: "corner"; shape: string; index: number; x: number; y: number; moved: boolean }
  | { kind: "stroke" };

export function SitePlanCanvas(props: {
  center: LatLng;
  zoom: number;
  house: LatLng[] | null;
  /** The county's lot, and whose map it came from. */
  parcel: { points: LatLng[]; county: string; apn?: string } | null;
  /** The neighbourhood: the other lots, the other buildings, the named streets. */
  lots: { points: LatLng[]; apn?: string }[];
  buildings: LatLng[][];
  streets: { name: string; points: LatLng[] }[];
  shapes: Shape[];
  /** What each area is called on the map, such as "Front Yard A". */
  labels: Record<string, string>;
  /** The plan sheet (D-218): each area's material texture (a pattern id from lib/site-plan-fills.ts) and its measured size in square feet. */
  fills?: Record<string, string>;
  sizes?: Record<string, number>;
  /** Items placed on the grid canvas (D-220), drawn faintly here: not selectable, not editable. `spread` is in feet. */
  ghosts?: { id: string; symbol: string; color: string; spread: number; light: boolean; at: LatLng; rotation: number }[];
  /** A shape's id, "house", or nothing. */
  selected: string | null;
  draft: LatLng[];
  tool: Tool;
  editable: boolean;
  onTap(p: LatLng): void;
  onCloseDraft(): void;
  /** A freehand area, already thinned to its corners. */
  onStroke?(points: LatLng[]): void;
  onDragStart(): void;
  onDragCorner(shapeId: string, index: number, p: LatLng): void;
  onSelect(id: string | null): void;
  onZoom(z: number): void;
}) {
  const { center, zoom, house, parcel, lots, buildings, streets, shapes, labels, selected, draft, tool, editable } = props;
  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<Press | null>(null);
  /** The freehand line being traced, in the picture's units. */
  const [stroke, setStroke] = useState<Pt[]>([]);
  // The map opens on the customer's lot; the located point is often on the street in front of it.
  const middle = parcel ? centroid(parcel.points) : center;
  const [view, setView] = useState(middle);
  const [seen, setSeen] = useState(middle);
  const [width, setWidth] = useState(SPAN);
  if (seen.lat !== middle.lat || seen.lng !== middle.lng) {
    setSeen(middle);
    setView(middle);
  }
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth || SPAN));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  /** One screen pixel, in the picture's units: handles and labels keep their size on every screen. */
  const k = SPAN / width;
  /** Map pixels in one foot of ground here (pxPerFoot is for the sheet's zoom 22). */
  const ftPx = pxPerFoot(center.lat) / 2 ** (SHEET_ZOOM - zoom);
  const c = worldPx(view, zoom);
  const ox = c.x - SPAN / 2;
  const oy = c.y - SPAN / 2;
  const px = (p: LatLng) => {
    const w = worldPx(p, zoom);
    return { x: w.x - ox, y: w.y - oy };
  };
  const path = (points: LatLng[], closed: boolean) =>
    points.map((p, i) => `${i ? "L" : "M"}${px(p).x.toFixed(1)} ${px(p).y.toFixed(1)}`).join(" ") + (closed ? " Z" : "");
  const local = (e: ReactPointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * SPAN) / r.width, y: ((e.clientY - r.top) * SPAN) / r.width };
  };
  const toLatLng = (q: Pt) => fromWorldPx({ x: ox + q.x, y: oy + q.y }, zoom);
  const at = (e: ReactPointerEvent) => toLatLng(local(e));

  function down(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    const d = (e.target as Element).closest<SVGElement>("[data-corner],[data-shape],[data-first]")?.dataset;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "free" && editable) {
      press.current = { kind: "stroke" };
      setStroke([local(e)]);
    } else if (d?.corner !== undefined && d.shape && tool === "move" && editable) {
      press.current = { kind: "corner", shape: d.shape, index: Number(d.corner), x: e.clientX, y: e.clientY, moved: false };
    } else {
      press.current = { kind: "map", x: e.clientX, y: e.clientY, from: view, moved: false, shape: d?.shape ?? null, first: d?.first !== undefined };
    }
  }
  function move(e: ReactPointerEvent) {
    const p = press.current;
    if (!p) return;
    if (p.kind === "stroke") {
      // A point every few screen pixels is enough to follow the hand.
      const q = local(e);
      return setStroke((s) => (s.length && Math.hypot(q.x - s.at(-1)!.x, q.y - s.at(-1)!.y) < 3 * k ? s : [...s, q]));
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    // A tap that wobbles a few pixels is still a tap.
    if (!p.moved && Math.hypot(dx, dy) < 6) return;
    if (p.kind === "corner") {
      if (!p.moved) props.onDragStart();
      p.moved = true;
      return props.onDragCorner(p.shape, p.index, at(e));
    }
    p.moved = true;
    const from = worldPx(p.from, zoom);
    setView(fromWorldPx({ x: from.x - dx * k, y: from.y - dy * k }, zoom));
  }
  function up(e: ReactPointerEvent) {
    const p = press.current;
    press.current = null;
    if (p?.kind === "stroke") {
      // Thinned to within 3 screen pixels; a tap or a scribble under 12 pixels across draws nothing.
      const outline = freehandOutline(stroke, 3 * k, 200, 12 * k);
      setStroke([]);
      if (outline.length) props.onStroke?.(outline.map(toLatLng));
      return;
    }
    if (!p || p.kind === "corner" || p.moved) return;
    if (tool === "move") props.onSelect(p.shape);
    else if (p.first) props.onCloseDraft();
    else props.onTap(at(e));
  }

  const areas = shapes.filter((s) => s.kind === "area");
  const outline = selected === "house" ? (house ? { id: "house", points: house } : null) : (shapes.find((s) => s.id === selected) ?? null);
  const label = (key: string, p: LatLng, text: string) => {
    const q = px(p);
    return <text key={key} className="sp-label" x={q.x} y={q.y} fontSize={13 * k} strokeWidth={3 * k}>{text}</text>;
  };
  const inView = (q: { x: number; y: number }) => q.x > -40 && q.x < SPAN + 40 && q.y > -40 && q.y < SPAN + 40;
  /** Text along a line from a to b, kept upright, as the county map writes lengths and street names; centred on `at`, else halfway. */
  const along = (key: string, a: LatLng, b: LatLng, text: string, cls: string, size: number, at?: LatLng) => {
    const p = px(a);
    const q = px(b);
    const mid = at ? px(at) : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    if (!inView(mid)) return null;
    let angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    return <text key={key} className={cls} x={mid.x} y={mid.y} fontSize={size * k} strokeWidth={3 * k} transform={`rotate(${angle.toFixed(1)} ${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`}>{text}</text>;
  };
  /** Each side of the customer's lot, in feet, where a side is long enough to label. */
  const sides = parcel ? lotSides(parcel.points, true).map((s, i) => (s.feet >= 8 ? along(`side${i}`, s.from, s.to, `${Math.round(s.feet)}'`, "sp-dim", 12, s.at) : null)) : [];
  /** A street's name on its longest stretch. */
  const streetName = (s: { name: string; points: LatLng[] }, i: number) => {
    let best = 0;
    for (let j = 1; j < s.points.length; j++) if (lengthFt([s.points[j - 1], s.points[j]], false) > lengthFt([s.points[best], s.points[best + 1] ?? s.points[best]], false)) best = j - 1;
    return along(`street${i}`, s.points[best], s.points[best + 1] ?? s.points[best], s.name, "sp-street", 12);
  };

  return (
    <div className="sp-map">
      <div className="sp-frame">
        <svg
          ref={svg}
          className={`sp-svg${tool === "move" ? "" : " drawing"}`}
          viewBox={`0 0 ${SPAN} ${SPAN}`}
          role="img"
          aria-label="Map of the property with the drawn site plan"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => { press.current = null; setStroke([]); }}
        >
          {/* Plain white, like a printed plan (client, 2026-12-07, D-182); the rect is what a drag on empty ground lands on. */}
          <rect className="sp-paper" width={SPAN} height={SPAN} />
          {props.fills && <FillPatterns k={k} />}
          {lots.map((l, i) => <path key={`lot${i}`} className="sp-lot" d={path(l.points, true)} strokeWidth={1.5 * k} />)}
          {buildings.map((b, i) => <path key={`bld${i}`} className="sp-building" d={path(b, true)} strokeWidth={1.2 * k} />)}
          {parcel && <path className="sp-parcel" d={path(parcel.points, true)} strokeWidth={3 * k} />}
          {house && <path className={`sp-house${selected === "house" ? " on" : ""}`} d={path(house, true)} data-shape="house" strokeWidth={2 * k} />}
          {shapes.map((s) => (
            <g key={s.id}>
              <path
                className={`sp-shape ${s.kind}${s.closed ? "" : " open"}${selected === s.id ? " on" : ""}${props.fills ? " sheet" : ""}`} d={path(s.points, s.closed)}
                strokeWidth={(selected === s.id ? 3 : 2) * k} strokeDasharray={s.kind === "property" ? `${8 * k} ${6 * k}` : undefined}
                style={props.fills && s.kind === "area" ? { fill: props.fills[s.id] ? `url(#${props.fills[s.id]})` : "none", fillOpacity: 1 } : undefined}
              />
              {/* A wide invisible line makes a thin outline easy to hit with a finger. */}
              <path className="sp-hit" d={path(s.points, s.closed)} data-shape={s.id} strokeWidth={18 * k} style={{ pointerEvents: s.closed && s.kind !== "property" ? "all" : "stroke" }} />
            </g>
          ))}
          {props.ghosts && props.ghosts.length > 0 && (
            <g className="sp-ghosts" pointerEvents="none" aria-hidden="true">
              {props.ghosts.map((g) => {
                const q = px(g.at);
                return <PlanSymbol key={g.id} symbol={g.symbol} color={g.color} size={g.light ? lightSize(ftPx, k) : g.spread * ftPx} rotation={g.rotation} x={q.x} y={q.y} faint />;
              })}
            </g>
          )}
          <g className="sp-labels">
            {/* On a phone at the widest zoom the neighbours' numbers would crowd the plan, so they show from the next zoom in. */}
            {(width >= 500 || zoom > MIN_ZOOM + 1) && lots.map((l, i) => {
              const q = px(centroid(l.points));
              return l.apn && inView(q) ? <text key={`apn${i}`} className="sp-apn" x={q.x} y={q.y} fontSize={10 * k} strokeWidth={2.5 * k}>{l.apn}</text> : null;
            })}
            {parcel?.apn && label("apn", centroid(parcel.points), parcel.apn)}
            {sides}
            {streets.map(streetName)}
            {areas.map((s) => label(s.id, centroid(s.points), labels[s.id] ?? ""))}
            {props.sizes && areas.map((s) => {
              const size = props.sizes?.[s.id];
              if (!size) return null;
              const q = px(centroid(s.points));
              return <text key={`size${s.id}`} className="sp-label sp-size" x={q.x} y={q.y + 15 * k} fontSize={11 * k} strokeWidth={3 * k}>{`AREA = ${Math.round(size).toLocaleString("en-US")} SF`}</text>;
            })}
            {shapes.filter((s) => s.kind === "driveway").map((s) => label(s.id, centroid(s.points), "Driveway"))}
          </g>
          {draft.length > 0 && (
            <g>
              <path className="sp-draft" d={path(draft, false)} strokeWidth={2.5 * k} />
              {draft.map((p, i) => <circle key={i} className="sp-dot" cx={px(p).x} cy={px(p).y} r={(i === 0 ? 8 : 5) * k} strokeWidth={2 * k} />)}
              {draft.length > 1 && <circle className="sp-grab" cx={px(draft[0]).x} cy={px(draft[0]).y} r={22 * k} data-first="" />}
            </g>
          )}
          {stroke.length > 1 && <path className="sp-draft" d={stroke.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(" ")} strokeWidth={2.5 * k} />}
          {editable && tool === "move" && outline?.points.map((p, i) => (
            <g key={i} data-shape={outline.id} data-corner={i} className="sp-corner">
              <circle className="sp-grab" cx={px(p).x} cy={px(p).y} r={22 * k} />
              <circle className="sp-dot" cx={px(p).x} cy={px(p).y} r={7 * k} strokeWidth={2 * k} />
            </g>
          ))}
        </svg>
        <div className="sp-zoom">
          <button type="button" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => props.onZoom(zoom + 1)}>+</button>
          <button type="button" aria-label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => props.onZoom(zoom - 1)}>−</button>
        </div>
      </div>
      <p className="sp-credit">{["Buildings and streets © OpenStreetMap contributors", parcel && `Lot lines: ${parcel.county} GIS`].filter(Boolean).join(" · ")}</p>
    </div>
  );
}

/** The material textures of the plan sheet (D-218), one SVG pattern per entry of FILLS, sized in screen pixels like the labels. Each sheet
 *  page draws its own at its own scale, so `prefix` keeps their ids apart (D-219). */
export function FillPatterns({ k, prefix = "" }: { k: number; prefix?: string }) {
  const n = 10 * k;
  return (
    <defs>
      {FILLS.map((f) => (
        <pattern key={f.id} id={prefix + f.id} patternUnits="userSpaceOnUse" width={n} height={n}>
          <rect width={n} height={n} fill={f.ground} />
          {f.kind === "strokes" && <path d={`M${2 * k} ${7 * k}l${1 * k} ${-3 * k}M${6 * k} ${4 * k}l${1 * k} ${-3 * k}M${4 * k} ${10 * k}l${1 * k} ${-3 * k}`} stroke={f.color} strokeWidth={1 * k} />}
          {f.kind === "dots" && <g fill={f.color}><circle cx={2.5 * k} cy={2.5 * k} r={1.2 * k} /><circle cx={7.5 * k} cy={7.5 * k} r={1.2 * k} /></g>}
          {f.kind === "speckle" && <g fill={f.color}><circle cx={2 * k} cy={3 * k} r={0.6 * k} /><circle cx={6 * k} cy={1.5 * k} r={0.6 * k} /><circle cx={8 * k} cy={6 * k} r={0.6 * k} /><circle cx={3.5 * k} cy={8 * k} r={0.6 * k} /></g>}
          {f.kind === "bricks" && <path d={`M0 ${0.5 * k}H${n}M0 ${5 * k}H${n}M${0.5 * k} 0V${5 * k}M${5 * k} ${5 * k}V${n}`} stroke={f.color} strokeWidth={0.8 * k} fill="none" />}
          {f.kind === "flat" && <rect width={n} height={n} fill={f.color} fillOpacity={0.35} />}
          {f.kind === "circles" && <circle cx={5 * k} cy={5 * k} r={3 * k} fill="none" stroke={f.color} strokeWidth={0.9 * k} />}
          {f.kind === "hatch" && <path d={`M0 ${n}L${n} 0`} stroke={f.color} strokeWidth={0.8 * k} />}
        </pattern>
      ))}
    </defs>
  );
}
