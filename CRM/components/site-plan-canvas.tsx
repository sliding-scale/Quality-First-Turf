"use client";

/* The site plan's picture (D-171, D-173), drawn like a county assessor's map: the aerial photo, every lot of the neighbourhood with its
   parcel number, the customer's lot highlighted with its side lengths, the buildings and the street names, and on top the areas, driveway
   and property line the salesperson marks. One SVG in Web Mercator pixels. It only reports taps, drags and selections; site-plan-tab.tsx
   owns the plan. */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { centroid, fromWorldPx, lengthFt, lotSides, TILE, worldPx, type LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { freehandOutline, type Pt } from "@/lib/freehand";

export type Shape = { id: string; kind: "area" | "driveway" | "property"; name?: string; service?: string; location?: string; points: LatLng[]; closed: boolean };

/** The aerial photo under the lot lines (user, 2026-12-03, D-173). A placeholder (Esri) until our Google key exists; never stored. */
const SATELLITE = true;
export const MIN_ZOOM = 18;
export const MAX_ZOOM = 21;
/** Move the map, draw an area corner by corner (user, 2026-12-03), or draw one freehand (user, 2026-12-04). Move the pin was removed. */
export type Tool = "move" | "area" | "free";

/** The picture is this many map pixels across at every zoom, so zooming in shows less ground. */
const SPAN = 512;
const IMAGERY_ZOOM = 19;
const tileUrl = (z: number, x: number, y: number) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

function tiles(ox: number, oy: number, zoom: number) {
  const tz = Math.min(zoom, IMAGERY_ZOOM);
  const size = TILE * 2 ** (zoom - tz);
  const out: { key: string; href: string; x: number; y: number; size: number }[] = [];
  for (let x = Math.floor(ox / size); x * size < ox + SPAN; x++) {
    for (let y = Math.floor(oy / size); y * size < oy + SPAN; y++) {
      out.push({ key: `${tz}/${x}/${y}`, href: tileUrl(tz, x, y), x: x * size - ox, y: y * size - oy, size });
    }
  }
  return out;
}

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
          aria-label="Satellite view of the property with the drawn site plan"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => { press.current = null; setStroke([]); }}
        >
          <defs>
            <pattern id="sp-grid" width={TILE / 8} height={TILE / 8} patternUnits="userSpaceOnUse" x={-ox % (TILE / 8)} y={-oy % (TILE / 8)}>
              <path d={`M ${TILE / 8} 0 L 0 0 0 ${TILE / 8}`} className="sp-gridline" strokeWidth={k} />
            </pattern>
          </defs>
          {SATELLITE ? tiles(ox, oy, zoom).map((t) => <image key={t.key} href={t.href} x={t.x} y={t.y} width={t.size + 0.5} height={t.size + 0.5} />) : <rect width={SPAN} height={SPAN} fill="url(#sp-grid)" />}
          {lots.map((l, i) => <path key={`lot${i}`} className="sp-lot" d={path(l.points, true)} strokeWidth={1.5 * k} />)}
          {buildings.map((b, i) => <path key={`bld${i}`} className="sp-building" d={path(b, true)} strokeWidth={1.2 * k} />)}
          {parcel && <path className="sp-parcel" d={path(parcel.points, true)} strokeWidth={3 * k} />}
          {house && <path className={`sp-house${selected === "house" ? " on" : ""}`} d={path(house, true)} data-shape="house" strokeWidth={2 * k} />}
          {shapes.map((s) => (
            <g key={s.id}>
              <path className={`sp-shape ${s.kind}${s.closed ? "" : " open"}${selected === s.id ? " on" : ""}`} d={path(s.points, s.closed)} strokeWidth={(selected === s.id ? 3 : 2) * k} strokeDasharray={s.kind === "property" ? `${8 * k} ${6 * k}` : undefined} />
              {/* A wide invisible line makes a thin outline easy to hit with a finger. */}
              <path className="sp-hit" d={path(s.points, s.closed)} data-shape={s.id} strokeWidth={18 * k} style={{ pointerEvents: s.closed && s.kind !== "property" ? "all" : "stroke" }} />
            </g>
          ))}
          <g className="sp-labels">
            {/* On a phone at the widest zoom the neighbours' numbers would cover the photo, so they show from the next zoom in. */}
            {(width >= 500 || zoom > MIN_ZOOM + 1) && lots.map((l, i) => {
              const q = px(centroid(l.points));
              return l.apn && inView(q) ? <text key={`apn${i}`} className="sp-apn" x={q.x} y={q.y} fontSize={10 * k} strokeWidth={2.5 * k}>{l.apn}</text> : null;
            })}
            {parcel?.apn && label("apn", centroid(parcel.points), parcel.apn)}
            {sides}
            {streets.map(streetName)}
            {areas.map((s) => label(s.id, centroid(s.points), labels[s.id] ?? ""))}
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
      <p className="sp-credit">{[SATELLITE && "Imagery © Esri", "Buildings and streets © OpenStreetMap contributors", parcel && `Lot lines: ${parcel.county} GIS`].filter(Boolean).join(" · ")}</p>
    </div>
  );
}
