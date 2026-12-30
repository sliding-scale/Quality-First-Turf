"use client";

/* The Site plan tab's Plan view (D-220): the grid canvas with its editing tools. Areas are drawn (corner by corner or freehand) and
   reshaped, the house too, and items from the business's item list are placed from the panel (pick, then tap; or drag one onto the plan):
   snapping (grid, corners and sides, lined-up centres), nudging, typed position and rotation, copy and paste, box select, undo and redo,
   and Clear everything. Nothing is drawn, placed or moved outside the lot line (lib/site-plan-bounds.ts). Everything saves itself
   with the drawing (`sitePlan.save` with `items`); the plan's stored map zoom is sent back unchanged, as the grid's own view lives in the
   browser. The canvas (site-plan-grid.tsx) draws and pans; this file decides what a press does. Pure edits are in lib/site-plan-edit.ts.
   Over the canvas (D-232): the Missing box of the visit's places no plan area is, and the pop-up of the area tapped (or of a Missing entry,
   whose Draw this area starts the Area tool with its service and location set). */

import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { isLight } from "@/convex/crm/lib/sitePlanAssetStarter";
import { canonicalService } from "@/convex/shared/discovery";
import { fromFeet, planOrigin, referenceCorner, toFeet, type Ft } from "@/convex/crm/lib/sitePlanFeet";
import type { LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { contains } from "@/convex/crm/lib/sitePlanSources";
import { freehandOutline } from "@/lib/freehand";
import { clock, useCoarsePointer } from "@/lib/pipeline";
import { lightSize } from "@/lib/sheet-fit";
import { clampToLot, insideLot, limitMove } from "@/lib/site-plan-bounds";
import {
  MAX_AREAS,
  MAX_ITEMS,
  MAX_SHAPES,
  clearPlan,
  copySelection,
  deleteSelection,
  duplicate,
  idsInBox,
  moveCorner,
  moveSelection,
  pasteCopies,
  placeItems,
  selectionPoints,
  setItemPlace,
  setItemPosition,
  setItemRotation,
  snapInGrid,
  snapTargets,
  withKnownItems,
  type Clip,
  type EditDoc,
} from "@/lib/site-plan-edit";
import { missingPlaces } from "@/lib/site-plan-missing";
import { cleanSpacing, edgeRow, nearestSide, parseSpacing, rowPoints, MAX_SPACING } from "@/lib/site-plan-row";
import { areaLabel, dragShape, MIN_SHAPE_FT, SHAPE_NAME, type ShapeKind } from "@/lib/site-plan-shapes";
import { sameDrawing } from "@/lib/site-plan-same";
import { nudgeStep, rotateSnap, type Target } from "@/lib/site-plan-snap";
import { feetLabel, fromGridFrame, panBy, screenToFt, type View } from "@/lib/site-plan-view";
import type { Shape } from "./site-plan-canvas";
import { DrawnSides, GridCanvas, useGridView, type GridAsset, type GridGeom } from "./site-plan-grid";
import { Icon } from "./icon";
import type { CategoryLike } from "@/lib/site-plan-groups";
import { GridPanel, type PanelAsset } from "./site-plan-grid-panel";
import { planDefaults } from "@/convex/crm/lib/sitePlanLink";
import { entranceOutline, nearestOnOutline, planEntrance } from "@/convex/crm/lib/sitePlanEntrance";
import { PlanShell, planNames, useAutosave, withLiveLinks, type SitePlanData, type SitePlanPlan } from "./site-plan-shared";
import { usePlanPhotos, type PhotoPlace } from "./site-plan-photos";
import { AreaPopup, MissingBox, PlacePopup, useLeaving } from "./site-plan-popup";
import { ConfirmDelete } from "./confirm-delete";
import { PlanSymbol } from "./site-plan-symbols";
import { SitePlanSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

/** The toolbar's tools, and "item": placing the item picked in the panel (it has no toolbar button since the user's changes, D-220).
 *  "row": the picked item in a row at a set spacing, dragged or along a side of an area (D-229). */
/** "shape": a square, rectangle or circle of a typed size, placed with one tap (D-235). */
export type GridTool = "select" | "area" | "free" | "item" | "row" | "shape";

/** The letter keys. */
const KEYS: Partial<Record<string, GridTool>> = { v: "select", a: "area", f: "free", r: "row", s: "shape" };
const HINT: Record<GridTool, string> = {
  select: "Tap to select, Shift to add; drag to move. Drag empty ground to look around; Shift + drag (or a long press) selects with a box.",
  area: "Tap each corner of the area, then tap the first corner, Finish, or press Enter.",
  free: "Hold down and trace around the area. Let go to close it.",
  item: "Tap where the item goes; tap again for another. Esc or Select ends it.",
  row: "Drag where the row goes, or tap a side of an area to plant along it. Esc or Select ends it.",
  shape: "Press where one corner goes and drag to size it. Esc or Select ends it.",
};
/** The shapes' icons in their pop-up (D-239). */
const SHAPE_ICON: Record<ShapeKind, ReactNode> = {
  square: <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="0.5" /></svg>,
  rectangle: <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="6" width="15" height="8" rx="0.5" /></svg>,
  circle: <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" /></svg>,
};
/** The ways of drawing an area behind the one Draw button (D-238), with their icons, names and keys. */
const DRAW_TOOLS: GridTool[] = ["area", "free", "shape"];
const DRAW_NAME: Partial<Record<GridTool, string>> = { area: "Corners", free: "Freehand", shape: "Shape" };
const DRAW_KEY: Partial<Record<GridTool, string>> = { area: "A", free: "F", shape: "S" };
const DRAW_ICON: Partial<Record<GridTool, ReactNode>> = {
  area: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6l7-3 5 6-3 8-9-2Z" /><circle cx="4" cy="6" r="1.4" /><circle cx="11" cy="3" r="1.4" /><circle cx="16" cy="9" r="1.4" /></svg>,
  free: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 13c2-6 5-8 6-5s-1 6 2 6 3-6 6-8" /></svg>,
  shape: <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="8" height="8" rx="0.5" /><circle cx="13" cy="13" r="4.5" /></svg>,
};
/** The last spacing typed for each item, for this browser tab (D-229). */
const SPACING_KEY = "sp-row-spacing";
const readSpacings = (): Record<string, string> => {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(SPACING_KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
};
/** A spread as the spacing field shows it: 2.5, not 2.50. */
const spacingText = (ft: number) => String(Math.round(ft * 100) / 100);
/** Most dots a row preview draws; the placed row itself is only held to the plan's limit. */
const PREVIEW_MAX = 400;
const LONG_PRESS = 450;
/** Under this many screen pixels a press has not moved. */
const STILL = 4;

type Box = { a: Ft; b: Ft };
type Hit = { item?: string; shape?: string; corner?: number; rotate?: string; first?: boolean; entrance?: boolean };
type Press =
  | { kind: "move"; ids: string[]; start: EditDoc; pts: Ft[]; anchor: Ft; from: Ft; sx: number; sy: number; targets: Target; moved: boolean; solo: string | null }
  | { kind: "corner"; shape: string; index: number; start: EditDoc; targets: Target; moved: boolean }
  | { kind: "rotate"; id: string; start: EditDoc; centre: Ft; moved: boolean }
  | { kind: "stroke" }
  | { kind: "touch"; sx: number; sy: number; view: View; a: Ft }
  | { kind: "pan"; sx: number; sy: number; view: View }
  | { kind: "box"; add: boolean }
  | { kind: "row"; a: Ft; sx: number; sy: number; moved: boolean }
  | { kind: "shape"; a: Ft; sx: number; sy: number; moved: boolean }
  | { kind: "entrance"; start: EditDoc; moved: boolean };

const docOf = (p: SitePlanPlan): EditDoc => ({ shapes: p.shapes, house: p.house, items: p.items, entrance: p.entrance?.moved ? { at: p.entrance.at } : null });
const uuid = () => crypto.randomUUID();
/** Space and letters belong to a focused field or control, not to the canvas. */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.closest("input, select, textarea") !== null);

/** `focus`: the area the Visit tab's Site plan link opens (D-230), selected to start with so its pop-up is open. */
type Props = { id: Id<"opportunities">; businessId: Id<"businesses">; data: SitePlanData; plan: SitePlanPlan; busy: boolean; onLocate: () => void; trouble: ReactNode; focus?: string | null };

/** Waits for the item list (the canvas draws items from it), and starts a business's list the first time, as Settings does. */
export function GridEditor(props: Props) {
  const assets = useQuery(api.crm.sitePlanAssets.list, { businessId: props.businessId });
  // The panel's headings (D-262); until they load, the starting ones stand in.
  const categories = useQuery(api.crm.sitePlanCategories.list, { businessId: props.businessId });
  const seed = useMutation(api.crm.sitePlanAssets.ensureStarter);
  const seeding = useRef(false);
  const editable = props.data.canEdit;
  useEffect(() => {
    if (!editable || assets === undefined || assets.length > 0 || seeding.current) return;
    seeding.current = true;
    seed({ businessId: props.businessId, now: clock() }).catch(() => { seeding.current = false; });
  }, [assets, editable, seed, props.businessId]);
  if (assets === undefined) return <SitePlanSkeleton />;
  return <Editor {...props} assets={assets} categories={categories ?? []} />;
}

function Editor({ id, data: saved, plan, busy, onLocate, trouble, assets, categories, focus }: Props & { assets: PanelAsset[]; categories: CategoryLike[] }) {
  const save = useMutation(api.crm.sitePlan.save);
  const { toast } = useUI();
  const editable = saved.canEdit;
  const [doc, setDoc] = useState<EditDoc>(() => docOf(plan));
  // Letters and "On the worksheet" follow the shapes on screen, not the last save (D-234).
  const data = useMemo(() => withLiveLinks(saved, doc.shapes), [saved, doc.shapes]);
  const [seen, setSeen] = useState(plan.updatedAt);
  const [past, setPast] = useState<EditDoc[]>([]);
  const [future, setFuture] = useState<EditDoc[]>([]);
  const [sel, setSel] = useState<string[]>(() => (focus ? [focus] : []));
  const [tool, setTool] = useState<GridTool>("select");
  /** The item being placed (picked in the panel). */
  const [assetId, setAssetId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Ft[]>([]);
  const [stroke, setStroke] = useState<Ft[]>([]);
  const [hover, setHover] = useState<Ft | null>(null);
  const [guide, setGuide] = useState<{ from: Ft; to: Ft } | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [clearing, setClearing] = useState(false);
  const [snapOn, setSnapOn] = useState(true);
  // Shown from the start, so the plan plainly belongs to its street (Sal took the bare lot for a demo plan, D-259).
  const [neighbours, setNeighbours] = useState(true);
  /** Choosing the property's lot among the neighbours' (D-259): null when not choosing; `index` is the lot tapped, if any. */
  const [lotPick, setLotPick] = useState<{ index: number | null } | null>(null);
  const [lotBusy, setLotBusy] = useState(false);
  const confirmLot = useMutation(api.crm.sitePlan.confirmLot);
  const chooseLot = useMutation(api.crm.sitePlan.chooseLot);
  const [view, setView] = useGridView(id);
  const coarse = useCoarsePointer();
  const stage = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const downHit = useRef<Hit>({});
  const longPress = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [clip, setClip] = useState<Clip | null>(null);
  /** The Row tool (D-229): the line being dragged, the area side under the mouse, the typed spacings by item, both ends, the red field. */
  const [row, setRow] = useState<{ a: Ft; b: Ft } | null>(null);
  const [rowSide, setRowSide] = useState<{ a: Ft; b: Ft } | null>(null);
  const [spacings, setSpacings] = useState<Record<string, string>>(readSpacings);
  const [bothEnds, setBothEnds] = useState(false);
  const [spacingBad, setSpacingBad] = useState(false);
  const spacingInput = useRef<HTMLInputElement>(null);
  /** The Shape tool (D-239): the shape picked, the one being dragged from corner to corner, and the shapes' own pop-up. */
  const [shapeKind, setShapeKind] = useState<ShapeKind>("square");
  const [shapeDrag, setShapeDrag] = useState<{ a: Ft; b: Ft } | null>(null);
  const [shapeMenu, setShapeMenu] = useState(false);
  /** The Draw button's menu (D-238): open, on its way out, or shut; and the way of drawing its button shows. */
  const [drawMenu, setDrawMenu] = useState<"open" | "closing" | null>(null);
  const [lastDraw, setLastDraw] = useState<GridTool>("area");
  const drawRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (drawMenu !== "open") return;
    const away = (e: PointerEvent) => { if (!drawRef.current?.contains(e.target as Node)) setDrawMenu("closing"); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setDrawMenu("closing"); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc, true); };
  }, [drawMenu]);
  // The shapes' pop-up closes with the Draw menu.
  if (shapeMenu && drawMenu !== "open") setShapeMenu(false);
  /** The visit's photo places (D-230) and the Missing entry whose pop-up is open (D-232): the Visit tab's link may open one. */
  const photoCtx = usePlanPhotos();
  const [missingOpen, setMissingOpen] = useState<string | null>(() => photoCtx?.focusKey ?? null);
  /** Draw this area (D-232): the next area drawn gets this service and location, and becomes that area of the visit. */
  const [drawFor, setDrawFor] = useState<{ service: string; location: string; visitPlace?: string; title: string } | null>(null);

  // An item deleted from the list (Settings) while this plan holds copies of it: the save would refuse the whole plan, so its copies are
  // left out of the save (the canvas does not draw them either), with one notice. Every row of the list counts, active or inactive.
  const known = useMemo(() => new Set(assets.map((a) => a._id as string)), [assets]);
  const droppedNotice = useRef(false);
  const { status, queue, flush } = useAutosave<EditDoc>((queued) => {
    const { doc: next, dropped } = withKnownItems(queued, known);
    if (dropped > 0 && !droppedNotice.current) {
      droppedNotice.current = true;
      toast("An item was removed from the list, so its copies were taken off the plan.");
    }
    return save({ id, shapes: next.shapes, house: next.house, zoom: plan.zoom, items: next.items.map((i) => ({ ...i, assetId: i.assetId as Id<"sitePlanAssets"> })), entrance: next.entrance ?? null });
  });

  // Someone else's change (or Locate again, or the old Sketch) is taken once nothing of ours is waiting to be saved.
  if (seen !== plan.updatedAt && status === "saved") {
    setSeen(plan.updatedAt);
    if (!sameDrawing(docOf(plan), doc)) {
      setDoc(docOf(plan));
      setPast([]);
      setFuture([]);
      setSel([]);
      setDraft([]);
    }
  }

  const origin = useMemo(() => planOrigin(plan), [plan]);
  const corner = useMemo(() => referenceCorner(plan.parcel?.points ?? null, origin), [plan.parcel, origin]);
  const parcel = plan.parcel?.points ?? null;
  /** The lot in feet: nothing is drawn, placed or moved past it (D-220). Fewer than 3 points is no limit. */
  const lot = useMemo(() => (parcel ?? []).map((p) => toFeet(p, origin)), [parcel, origin]);
  const inLot = (p: Ft) => clampToLot(p, lot);
  // The entrance (D-240) follows the drawing as it is edited: the house moved or redrawn, or the entrance dragged.
  const gridPlan = useMemo(
    () => ({ ...plan, shapes: doc.shapes, house: doc.house, entrance: planEntrance({ center: plan.center, address: data.address, house: doc.house, parcel: plan.parcel, streets: plan.streets, entrance: doc.entrance }) }),
    [plan, doc.shapes, doc.house, doc.entrance, data.address],
  );
  const targets = useMemo(() => snapTargets(doc, parcel, origin), [doc, parcel, origin]);
  const assetMap = useMemo(() => new Map(assets.map((a) => [a._id as string, a])), [assets]);
  const { labels, letters } = planNames(data, doc.shapes);
  const ft = (p: LatLng) => toFeet(p, origin);

  function change(next: EditDoc) {
    setDoc(next);
    if (editable) queue(next);
  }
  const remember = (from: EditDoc = doc) => {
    setPast((p) => [...p.slice(-49), from]);
    setFuture([]);
  };
  function edit(next: EditDoc) {
    if (next === doc) return;
    remember();
    change(next);
  }
  const keep = (ids: string[], d: EditDoc) => ids.filter((i) => (i === "house" ? !!d.house : d.items.some((x) => x.id === i) || d.shapes.some((s) => s.id === i)));
  function undo() {
    if (draft.length) return setDraft(draft.slice(0, -1));
    const back = past.at(-1);
    if (!back) return;
    setPast(past.slice(0, -1));
    setFuture((f) => [doc, ...f].slice(0, 50));
    setSel((s) => keep(s, back));
    change(back);
  }
  function redo() {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast((p) => [...p.slice(-49), doc]);
    setSel((s) => keep(s, next));
    change(next);
  }

  function clearDrafts() {
    setDraft([]);
    setStroke([]);
    setHover(null);
    setRow(null);
    setRowSide(null);
  }
  function pick(t: GridTool) {
    setTool(t);
    clearDrafts();
    if (t !== "select") setSel([]);
    if (t !== "area" && t !== "free") setDrawFor(null);
    if (t !== "select") setMissingOpen(null);
  }
  /** Picks an item to place; tapping the picked one again puts it down (back to Select, nothing picked), as Esc does. */
  function pickAsset(a: string) {
    // With the Row tool on, picking an item changes what the row plants; the tool stays.
    if (tool === "row") {
      setAssetId(a);
      setSpacingBad(false);
      return;
    }
    if (tool === "item" && assetId === a) {
      setAssetId(null);
      return pick("select");
    }
    setAssetId(a);
    if (tool !== "item") pick("item");
  }

  /** Snaps a point in feet, unless snapping is off or Alt/Option is held. */
  function snap(p: Ft, alt: boolean, t: Target = targets) {
    if (!view) return { at: p, guide: null };
    return snapInGrid(p, t, { tolerance: 8 / view.scale, grid: view.scale / 12 >= 6 ? 1 / 12 : 1, on: snapOn && !alt, angle: view.angle, corner });
  }

  /** Adds a closed area (the grid draws areas only; the driveway and property line are the old Sketch's). */
  function addArea(points: LatLng[]) {
    if (doc.shapes.length >= MAX_SHAPES) return toast(`A plan can have up to ${MAX_SHAPES} shapes.`);
    if (doc.shapes.filter((s) => s.kind === "area").length >= MAX_AREAS) return toast(`A plan can have up to ${MAX_AREAS} areas.`);
    const shape: Shape = { id: uuid(), kind: "area", points, closed: true, ...(drawFor ? { service: drawFor.service, location: drawFor.location, ...(drawFor.visitPlace ? { visitPlace: drawFor.visitPlace } : {}) } : planDefaults(data)) };
    edit({ ...doc, shapes: [...doc.shapes, shape] });
    setDrawFor(null);
    // A new area is selected so its pop-up opens for its service and location.
    setSel([shape.id]);
    setDraft([]);
    setHover(null);
    setTool("select");
  }
  const canFinish = tool === "area" && draft.length >= 3;
  /** Feet back to latitude/longitude, around the same origin as the canvas. */
  const latLng = (q: Ft) => fromFeet(q, origin);
  function finish() {
    if (!canFinish) return;
    addArea(draft.map(latLng));
  }

  function place(at: LatLng[]) {
    if (!assetId) return toast("Pick an item in the panel first.");
    if (doc.items.length + at.length > MAX_ITEMS) toast(`A plan can have up to ${MAX_ITEMS.toLocaleString("en-US")} items.`);
    const next = placeItems(doc, assetId, at);
    edit(next);
  }

  // ----- The Row tool (D-229) -----
  const pickedAsset = assetId ? assetMap.get(assetId) ?? null : null;
  const spacingNow = assetId ? spacings[assetId] ?? (pickedAsset ? spacingText(pickedAsset.spread) : "") : "";
  const spacingFt = parseSpacing(spacingNow);
  function setSpacing(text: string) {
    if (!assetId) return;
    const next = { ...spacings, [assetId]: cleanSpacing(text) };
    setSpacings(next);
    try { sessionStorage.setItem(SPACING_KEY, JSON.stringify(next)); } catch { /* Private mode: kept for this page only. */ }
    if (spacingBad && parseSpacing(next[assetId]) !== null) setSpacingBad(false);
  }
  /** A spacing that is not a number above 0 turns the field red and takes the focus (D-035). */
  function flagSpacing() {
    setSpacingBad(true);
    setTimeout(() => spacingInput.current?.focus(), 0);
  }
  /** The side of a drawn area within a finger's (or the mouse's) reach of a point, as the row along it: moved inward by half the item's
   *  spread so the plants sit inside the planter. */
  function sideAt(at: Ft): { a: Ft; b: Ft } | null {
    if (!view) return null;
    const polys = doc.shapes.filter((s) => s.kind === "area" && s.closed && s.points.length >= 3).map((s) => s.points.map(ft));
    const hit = nearestSide(polys, at, (coarse ? 22 : 12) / view.scale);
    if (!hit) return null;
    const inset = pickedAsset && !isLight(pickedAsset.kind) ? pickedAsset.spread / 2 : 0.5;
    return edgeRow(polys[hit.poly], hit.index, inset);
  }
  /** Places the row from a to b as ordinary items: one undo step. Points past the lot line are left out and counted. */
  function placeRow(a: Ft, b: Ft) {
    if (!assetId || !pickedAsset) return toast("Pick an item in the panel first.");
    if (spacingFt === null) return flagSpacing();
    const pts = rowPoints(a, b, spacingFt, bothEnds) ?? [];
    const inside = pts.filter((p) => insideLot(p, lot));
    const out = pts.length - inside.length;
    if (!inside.length) return toast("That row is past the lot line, so nothing was placed.");
    const room = Math.max(0, MAX_ITEMS - doc.items.length);
    if (!room) return toast(`A plan can have up to ${MAX_ITEMS.toLocaleString("en-US")} items.`);
    const put = inside.slice(0, room);
    edit(placeItems(doc, assetId, put.map(latLng)));
    const notes = [
      ...(out ? [`${out.toLocaleString("en-US")} left out past the lot line`] : []),
      ...(put.length < inside.length ? [`the plan is full at ${MAX_ITEMS.toLocaleString("en-US")} items`] : []),
    ];
    toast(`${put.length.toLocaleString("en-US")} ${pickedAsset.name} placed${notes.length ? `; ${notes.join("; ")}` : ""}.`);
  }

  function nudge(dx: number, dy: number, step: number) {
    if (!sel.length || !view) return;
    const d = fromGridFrame({ x: dx * step, y: dy * step }, view.angle, { x: 0, y: 0 });
    edit(moveSelection(doc, sel, limitMove(selectionPoints(doc, sel, origin), d, lot), origin));
  }
  /** Copies land 1 ft east and south, or less where that would put a copy past the lot line. */
  function offsetFor(c: Clip): Ft {
    const pts = selectionPoints({ shapes: c.shapes, house: null, items: c.items }, [...c.shapes.map((s) => s.id), ...c.items.map((i) => i.id)], origin);
    return limitMove(pts, { x: 1, y: 1 }, lot);
  }
  function removeSelection() {
    if (!sel.length) return;
    edit(deleteSelection(doc, sel));
    setSel([]);
  }
  function dup() {
    if (!sel.length) return;
    const r = duplicate(doc, sel, offsetFor(copySelection(doc, sel)), origin);
    if (!r.ids.length) return toast("The plan is full: no room for copies.");
    edit(r.doc);
    setSel(r.ids);
  }
  function copy() {
    if (!sel.length) return;
    const c = copySelection(doc, sel);
    if (!c.items.length && !c.shapes.length) return;
    setClip(c);
    toast(`Copied ${c.items.length + c.shapes.length}.`);
  }
  function paste() {
    const c = clip;
    if (!c) return;
    const r = pasteCopies(doc, c, offsetFor(c), origin);
    if (!r.ids.length) return toast("The plan is full: no room for copies.");
    edit(r.doc);
    setSel(r.ids);
    // The next paste lands 1 ft further on.
    setClip(copySelection(r.doc, r.ids));
    if (tool !== "select") pick("select");
  }
  /** Clear everything (D-220): one undoable step; the lot line and the house stay. */
  function clearAll() {
    clearDrafts();
    edit(clearPlan(doc));
    setSel([]);
  }
  const areaCount = doc.shapes.filter((s) => s.kind === "area").length;
  const otherCount = doc.shapes.length - areaCount;

  // ----- Presses -----
  function hitOf(target: EventTarget | null): Hit {
    const el = target instanceof Element ? target.closest<SVGElement>("[data-corner],[data-rotate],[data-first],[data-item],[data-shape],[data-entrance]") : null;
    const d = el?.dataset;
    if (!d) return {};
    return {
      item: d.item,
      shape: d.shape,
      corner: d.corner !== undefined ? Number(d.corner) : undefined,
      rotate: d.rotate,
      first: d.first !== undefined,
      entrance: d.entrance !== undefined,
    };
  }
  /** The corner of a shape (or the house) nearest a point: what a dragged shape snaps by. */
  function nearestCorner(shapeId: string, at: Ft): Ft {
    const pts = (shapeId === "house" ? doc.house?.points : doc.shapes.find((s) => s.id === shapeId)?.points) ?? [];
    let best = at;
    let d = Infinity;
    for (const p of pts) {
      const f = ft(p);
      const n = Math.hypot(f.x - at.x, f.y - at.y);
      if (n < d) { d = n; best = f; }
    }
    return best;
  }
  function startMove(ids: string[], anchor: Ft, at: Ft, e: { clientX: number; clientY: number }, solo: string | null) {
    press.current = { kind: "move", ids, start: doc, pts: selectionPoints(doc, ids, origin), anchor, from: at, sx: e.clientX, sy: e.clientY, targets: snapTargets(doc, parcel, origin, new Set(ids)), moved: false, solo };
  }

  const onDown = (at: Ft, e: ReactPointerEvent<SVGSVGElement>, v: View, g: GridGeom) => {
    // A claimed press stops the browser's mousedown, so a field typed in keeps its focus and the editor's keys would go to it: let it
    // go (which also applies what was typed).
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== document.body && stage.current?.parentElement?.contains(focused)) focused.blur();
    const hit = hitOf(e.target);
    downHit.current = hit;
    // Choosing a lot: a press drags the view as usual and a tap picks the lot under it (in onUp).
    if (!editable || lotPick) return;
    if (tool === "free") {
      e.preventDefault();
      press.current = { kind: "stroke" };
      setStroke([inLot(at)]);
      return;
    }
    if (tool === "row") {
      // Without an item picked a drag still looks around (and a tap says to pick one); a bad spacing turns red first.
      if (!assetId) return;
      if (spacingFt === null) return flagSpacing();
      e.preventDefault();
      const a = inLot(snap(at, e.altKey).at);
      press.current = { kind: "row", a, sx: e.clientX, sy: e.clientY, moved: false };
      setHover(null);
      return;
    }
    if (tool === "shape") {
      // One corner goes where it is pressed; the drag sizes the shape (D-239).
      e.preventDefault();
      press.current = { kind: "shape", a: inLot(snap(at, e.altKey).at), sx: e.clientX, sy: e.clientY, moved: false };
      setHover(null);
      return;
    }
    if (tool !== "select") return; // The drawing tools work on taps, so a drag still looks around.
    if (hit.entrance) {
      // The entrance is dragged along the lot line (else the house) (D-240).
      e.preventDefault();
      press.current = { kind: "entrance", start: doc, moved: false };
      return;
    }
    if (hit.rotate) {
      e.preventDefault();
      const it = doc.items.find((i) => i.id === hit.rotate);
      if (it) press.current = { kind: "rotate", id: it.id, start: doc, centre: ft(it.at), moved: false };
      return;
    }
    if (hit.corner !== undefined && hit.shape) {
      e.preventDefault();
      const t = snapTargets(doc, parcel, origin, new Set([hit.shape]));
      // The shape's own other corners and sides still count, except those that move with this corner.
      const pts = (hit.shape === "house" ? doc.house?.points : doc.shapes.find((s) => s.id === hit.shape)?.points) ?? [];
      const own = pts.map(ft).filter((_, i) => i !== hit.corner);
      press.current = { kind: "corner", shape: hit.shape, index: hit.corner, start: doc, targets: { ...t, corners: [...t.corners, ...own] }, moved: false };
      return;
    }
    if (hit.item) {
      e.preventDefault();
      const it = doc.items.find((i) => i.id === hit.item);
      if (!it) return;
      const on = sel.includes(it.id);
      if (e.shiftKey) {
        // Shift toggles; the press still drags whatever is then selected.
        const next = on ? sel.filter((s) => s !== it.id) : [...sel, it.id];
        setSel(next);
        if (on) return;
        startMove(next, ft(it.at), at, e, null);
        return;
      }
      const ids = on ? sel : [it.id];
      if (!on) setSel(ids);
      startMove(ids, ft(it.at), at, e, on && sel.length > 1 ? it.id : null);
      return;
    }
    if (hit.shape && sel.includes(hit.shape) && !e.shiftKey) {
      // A selected shape drags; an unselected one is selected by a tap, so a drag across the areas still looks around.
      e.preventDefault();
      startMove(sel, nearestCorner(hit.shape, at), at, e, null);
      return;
    }
    if (hit.shape) return;
    if (e.shiftKey && e.pointerType === "mouse") {
      e.preventDefault();
      press.current = { kind: "box", add: true };
      const s = g.toScreen(at);
      setBox({ a: s, b: s });
      return;
    }
    if (e.pointerType !== "mouse") {
      // A finger on empty ground: a drag looks around, a long press starts a selection box.
      e.preventDefault();
      press.current = { kind: "touch", sx: e.clientX, sy: e.clientY, view: v, a: g.toScreen(at) };
      clearTimeout(longPress.current);
      longPress.current = setTimeout(() => {
        const p = press.current;
        if (p?.kind !== "touch") return;
        press.current = { kind: "box", add: false };
        setBox({ a: p.a, b: p.a });
        navigator.vibrate?.(10);
      }, LONG_PRESS);
    }
  };

  const onMove = (at: Ft, e: ReactPointerEvent<SVGSVGElement>, v: View, g: GridGeom) => {
    const p = press.current;
    if (!p) {
      if (e.buttons === 0 && editable && tool !== "select" && tool !== "free") {
        const side = tool === "row" && assetId ? sideAt(at) : null;
        if (tool === "row") setRowSide(side);
        setHover(side ? null : inLot(snap(at, e.altKey).at));
      }
      return;
    }
    switch (p.kind) {
      case "stroke":
        setStroke((s) => {
          const q = inLot(at);
          return s.length && Math.hypot(q.x - s.at(-1)!.x, q.y - s.at(-1)!.y) < 3 / v.scale ? s : [...s, q];
        });
        return;
      case "move": {
        if (!p.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < STILL) return;
        if (!p.moved) { p.moved = true; remember(p.start); }
        const r = snap({ x: p.anchor.x + at.x - p.from.x, y: p.anchor.y + at.y - p.from.y }, e.altKey, p.targets);
        setGuide(r.guide);
        // Stopped where the first point reaches the lot line, so nothing is bent.
        change(moveSelection(p.start, p.ids, limitMove(p.pts, { x: r.at.x - p.anchor.x, y: r.at.y - p.anchor.y }, lot), origin));
        return;
      }
      case "corner": {
        if (!p.moved) { p.moved = true; remember(p.start); }
        const r = snap(at, e.altKey, p.targets);
        setGuide(r.guide);
        change(moveCorner(p.start, p.shape, p.index, g.toLatLng(inLot(r.at))));
        return;
      }
      case "rotate": {
        if (!p.moved) { p.moved = true; remember(p.start); }
        const deg = (Math.atan2(at.x - p.centre.x, -(at.y - p.centre.y)) * 180) / Math.PI;
        change(setItemRotation(p.start, [p.id], rotateSnap(deg, e.altKey)));
        return;
      }
      case "touch":
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 6) return;
        clearTimeout(longPress.current);
        press.current = { kind: "pan", sx: p.sx, sy: p.sy, view: p.view };
        setView(panBy(p.view, e.clientX - p.sx, e.clientY - p.sy));
        return;
      case "pan":
        setView(panBy(p.view, e.clientX - p.sx, e.clientY - p.sy));
        return;
      case "box":
        setBox((b) => b && { a: b.a, b: g.toScreen(at) });
        return;
      case "entrance": {
        const outline = entranceOutline({ house: p.start.house, parcel: plan.parcel }) ?? [];
        if (outline.length < 3) return;
        if (!p.moved) { p.moved = true; remember(p.start); }
        const on = nearestOnOutline(toFeet(g.toLatLng(at), plan.center), outline.map((q) => toFeet(q, plan.center))).at;
        change({ ...p.start, entrance: { at: fromFeet(on, plan.center) } });
        return;
      }
      case "shape": {
        if (!p.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < STILL) return;
        p.moved = true;
        const r = snap(at, e.altKey);
        setGuide(r.guide);
        setShapeDrag({ a: p.a, b: inLot(r.at) });
        return;
      }
      case "row": {
        if (!p.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < STILL) return;
        p.moved = true;
        setRowSide(null);
        const r = snap(at, e.altKey);
        setGuide(r.guide);
        setRow({ a: p.a, b: inLot(r.at) });
        return;
      }
    }
  };

  const onUp = (at: Ft, e: ReactPointerEvent<SVGSVGElement>, _v: View, g: GridGeom) => {
    const p = press.current;
    press.current = null;
    clearTimeout(longPress.current);
    setGuide(null);
    if (lotPick && !p) {
      const ll = g.toLatLng(at);
      const index = plan.lots.findIndex((l) => contains(l.points, ll));
      if (index < 0) toast("Tap inside one of the grey lots.");
      setLotPick({ index: index < 0 ? lotPick.index : index });
      return;
    }
    if (!editable) {
      // Someone who only views the plan taps an area to see its pop-up and photos (D-230, D-232).
      if (!p) tapSelect(downHit.current.shape, false);
      return;
    }
    if (p) {
      if (p.kind === "stroke") {
        // Thinned to within 3 screen pixels; a tap or a scribble under 12 pixels across draws nothing.
        const outline = freehandOutline(stroke, 3 * g.k, 200, 12 * g.k);
        setStroke([]);
        if (outline.length) addArea(outline.map((q) => g.toLatLng(q)));
      } else if (p.kind === "move" && !p.moved && p.solo) {
        // A click on one of several selected items, without a drag, selects just it.
        setSel([p.solo]);
      } else if (p.kind === "touch") {
        setSel([]);
      } else if (p.kind === "shape") {
        setShapeDrag(null);
        setGuide(null);
        if (!p.moved) return void toast("Press where one corner goes and drag to size the shape.");
        const r = dragShape(shapeKind, p.a, inLot(snap(at, e.altKey).at), view?.angle ?? 0);
        if (r.width < MIN_SHAPE_FT || r.height < MIN_SHAPE_FT) return void toast("Drag further to size the shape.");
        if (!r.points.every((q) => insideLot(q, lot))) return void toast("That shape doesn't fit inside the property line there.");
        addArea(r.points.map(latLng));
      } else if (p.kind === "row") {
        setRow(null);
        if (p.moved) placeRow(p.a, inLot(snap(at, e.altKey).at));
        else {
          // A tap: along the area side under it, else a reminder of how the tool works.
          const side = sideAt(at);
          if (side) placeRow(side.a, side.b);
          else toast("Drag where the row goes, or tap a side of an area.");
        }
      } else if (p.kind === "box" && box) {
        const found = idsInBox(doc, { x0: box.a.x, y0: box.a.y, x1: box.b.x, y1: box.b.y }, (q) => g.toScreen(g.toFt(q)));
        setSel(p.add ? [...new Set([...sel, ...found])] : found);
        setBox(null);
      }
      return;
    }
    // An unclaimed tap.
    const hit = downHit.current;
    const s = inLot(snap(at, e.altKey).at);
    switch (tool) {
      case "select":
        tapSelect(hit.shape, e.shiftKey);
        return;
      case "area":
        if (hit.first) return finish();
        setDraft((d) => (d.length < 200 ? [...d, s] : d));
        return;
      case "item":
        place([latLng(s)]);
        return;
      case "row":
        // Reached only without an item picked: the press was not claimed.
        if (!assetId) toast("Pick an item in the panel first.");
        return;
    }
  };

  /** A tap in the Select tool: an area or the house is selected (Shift adds or takes away), empty ground selects nothing. Either closes a
   *  Missing entry's pop-up (D-232). */
  function tapSelect(shape: string | undefined, shift: boolean) {
    setMissingOpen(null);
    if (shape) setSel(shift ? (sel.includes(shape) ? sel.filter((x) => x !== shape) : [...sel, shape]) : [shape]);
    else if (!shift) setSel([]);
  }

  const onCancel = () => {
    clearTimeout(longPress.current);
    press.current = null;
    setBox(null);
    setStroke([]);
    setRow(null);
    setShapeDrag(null);
    setGuide(null);
  };

  // Drag an item from the panel onto the plan (a mouse).
  function onDrop(e: DragEvent<HTMLDivElement>) {
    const a = e.dataTransfer.getData("application/x-sp-asset");
    const svg = stage.current?.querySelector("svg.spg-svg");
    if (!a || !svg || !view || !editable) return;
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const at = inLot(snap(screenToFt(view, r.width, r.height, e.clientX - r.left, e.clientY - r.top), e.altKey).at);
    setAssetId(a);
    if (tool !== "item") pick("item");
    edit(placeItems(doc, a, [latLng(at)]));
  }

  // ----- Keys -----
  function onKey(e: KeyboardEvent) {
    if (typing(e.target) || document.querySelector(".modal-back")) return;
    // While a lot is being chosen, Esc stops choosing and the drawing keys wait.
    if (lotPick) { if (e.key === "Escape") { e.preventDefault(); setLotPick(null); } return; }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z") { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (mod && k === "y") { e.preventDefault(); return redo(); }
    if (!editable) return;
    if (mod && k === "c") { if (sel.length) { e.preventDefault(); copy(); } return; }
    if (mod && k === "v") { if (clip) { e.preventDefault(); paste(); } return; }
    if (mod && k === "d") { if (sel.length) { e.preventDefault(); dup(); } return; }
    if (mod || (e.altKey && k.length === 1)) return;
    if (e.key === "Escape") {
      if (press.current?.kind === "row") { press.current = null; setGuide(null); return setRow(null); }
      if (draft.length || stroke.length) return clearDrafts();
      if (tool !== "select") return pick("select");
      if (missingOpen) return setMissingOpen(null);
      return setSel([]);
    }
    if (e.key === "Enter" && canFinish) { e.preventDefault(); return finish(); }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (draft.length) { e.preventDefault(); return setDraft(draft.slice(0, -1)); }
      if (sel.length) { e.preventDefault(); removeSelection(); }
      return;
    }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrow) {
      if (!sel.length) return;
      e.preventDefault();
      return nudge(arrow[0], arrow[1], nudgeStep({ shift: e.shiftKey, alt: e.altKey }));
    }
    const t = KEYS[k];
    if (t && !e.shiftKey) pick(t);
  }

  // ----- Drawing on top -----
  const single = sel.length === 1 ? sel[0] : null;
  const selItem = single ? doc.items.find((i) => i.id === single) ?? null : null;
  const selShape = single && tool === "select" ? (single === "house" ? (doc.house ? { id: "house", points: doc.house.points } : null) : doc.shapes.find((s) => s.id === single) ?? null) : null;
  const picked = assetId ? assetMap.get(assetId) ?? null : null;
  const spreadOf = (a: GridAsset | null | undefined, k: number) => (!a ? 1 : isLight(a.kind) ? lightSize(1, k) : a.spread);
  /** The row being dragged, or the area side under the mouse: its line, its plants and "10 ft · 4 plants". */
  const rowPreview = useMemo(() => {
    const line = tool === "row" ? row ?? rowSide : null;
    if (!line || spacingFt === null || !pickedAsset) return null;
    const pts = rowPoints(line.a, line.b, spacingFt, bothEnds) ?? [];
    const plant = !isLight(pickedAsset.kind) && pickedAsset.kind !== "feature";
    const word = plant ? (pts.length === 1 ? "plant" : "plants") : pts.length === 1 ? "item" : "items";
    return { line, pts, label: `${feetLabel(Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y))} · ${pts.length.toLocaleString("en-US")} ${word}` };
  }, [tool, row, rowSide, spacingFt, bothEnds, pickedAsset]);

  /** The shape being dragged, with its sides and area (D-239). */
  const dragged = shapeDrag ? dragShape(shapeKind, shapeDrag.a, shapeDrag.b, view?.angle ?? 0) : null;

  function overlay(g: GridGeom) {
    const k = g.k;
    if (lotPick) {
      // Every lot that can be chosen, outlined; the one tapped, filled.
      return (
        <g>
          {plan.lots.map((l, i) => {
            const pts = l.points.map((p) => g.toFt(p));
            return <path key={`lp${i}`} className={`spge-lotpick${lotPick.index === i ? " on" : ""}`} d={pts.map((p, j) => `${j ? "L" : "M"}${p.x} ${p.y}`).join(" ") + " Z"} strokeWidth={(lotPick.index === i ? 3 : 1.5) * k} />;
          })}
        </g>
      );
    }
    const hitR = (coarse ? 22 : 12) * k;
    const d = (pts: Ft[], closed = false) => pts.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ") + (closed ? " Z" : "");
    const band = tool === "area" && draft.length && hover ? [...draft, hover] : draft;
    const out: ReactNode[] = [];
    if (band.length > 1) out.push(<path key="draft" className="spge-draft" d={d(band)} strokeWidth={2 * k} />);
    draft.forEach((p, i) => out.push(<circle key={`dd${i}`} className="spge-dot" cx={p.x} cy={p.y} r={(i === 0 ? 6 : 4) * k} strokeWidth={2 * k} />));
    if (tool === "area" && draft.length >= 3) out.push(<circle key="first" className="spge-grab" cx={draft[0].x} cy={draft[0].y} r={hitR} data-first="" />);
    if (stroke.length > 1) out.push(<path key="stroke" className="spge-draft" d={d(stroke)} strokeWidth={2 * k} />);
    if (dragged) out.push(<path key="shape" className="spge-draft spge-shapedrag" d={d(dragged.points, true)} strokeWidth={2 * k} />);
    if ((tool === "item" || tool === "row") && hover && picked) out.push(<PlanSymbol key="ghost" symbol={picked.symbol} color={picked.color} size={spreadOf(picked, k)} x={hover.x} y={hover.y} faint />);
    if (rowPreview && picked) {
      out.push(<path key="rowline" className="spge-draft" d={d([rowPreview.line.a, rowPreview.line.b])} strokeWidth={1.5 * k} strokeDasharray={`${5 * k} ${4 * k}`} />);
      rowPreview.pts.slice(0, PREVIEW_MAX).forEach((q, i) => out.push(<PlanSymbol key={`rp${i}`} symbol={picked.symbol} color={picked.color} size={spreadOf(picked, k)} x={q.x} y={q.y} faint />));
    }
    if (selShape) {
      selShape.points.forEach((p, i) => {
        const f = g.toFt(p);
        out.push(
          <g key={`c${i}`} className="spge-corner" data-shape={selShape.id} data-corner={i}>
            <circle className="spge-grab" cx={f.x} cy={f.y} r={hitR} />
            <circle className="spge-dot" cx={f.x} cy={f.y} r={5 * k} strokeWidth={2 * k} />
          </g>,
        );
      });
    }
    if (selItem && tool === "select" && editable) {
      const c = g.toFt(selItem.at);
      const a = assetMap.get(selItem.assetId);
      const r = spreadOf(a, k) / 2 + 22 * k;
      const rad = (selItem.rotation * Math.PI) / 180;
      const h = { x: c.x + r * Math.sin(rad), y: c.y - r * Math.cos(rad) };
      out.push(
        <g key="rot" className="spge-rotate" data-rotate={selItem.id}>
          <path d={`M${c.x} ${c.y}L${h.x} ${h.y}`} strokeWidth={1.5 * k} />
          <circle className="spge-grab" cx={h.x} cy={h.y} r={hitR} />
          <circle className="spge-dot" cx={h.x} cy={h.y} r={6 * k} strokeWidth={2 * k} />
        </g>,
      );
    }
    if (guide) out.push(<path key="guide" className="spge-guide" d={d([guide.from, guide.to])} strokeWidth={1 * k} strokeDasharray={`${4 * k} ${3 * k}`} />);
    return <g className="spge-overlay">{out}</g>;
  }

  function screenOverlay(g: GridGeom) {
    const band = tool === "area" && draft.length && hover ? [...draft, hover] : draft;
    const tag = rowPreview ? g.toScreen(rowPreview.line.b) : null;
    return (
      <g className="spge-screen" aria-hidden="true">
        {band.length > 1 && <DrawnSides points={band} closed={false} geom={g} prefix="draft" />}
        {rowPreview && tag && <text className="spg-label spge-rowtag" x={tag.x} y={tag.y - 18}>{rowPreview.label}</text>}
        {dragged && shapeKind !== "circle" && <DrawnSides points={dragged.points} closed geom={g} prefix="shape" />}
        {dragged && (() => {
          const c = g.toScreen({ x: dragged.points.reduce((t, q) => t + q.x, 0) / dragged.points.length, y: dragged.points.reduce((t, q) => t + q.y, 0) / dragged.points.length });
          return (
            <>
              {shapeKind === "circle" && <text className="spg-label" x={c.x} y={c.y - 9}>⌀ {feetLabel(dragged.width)}</text>}
              <text className="spg-label" x={c.x} y={shapeKind === "circle" ? c.y + 9 : c.y}>{areaLabel(dragged.area)}</text>
            </>
          );
        })()}
        {box && <rect className="spge-box" x={Math.min(box.a.x, box.b.x)} y={Math.min(box.a.y, box.b.y)} width={Math.abs(box.b.x - box.a.x)} height={Math.abs(box.b.y - box.a.y)} />}
      </g>
    );
  }

  // ----- The Missing box and the pop-ups (D-232) -----
  const areaIds = useMemo(() => doc.shapes.filter((s) => s.kind === "area").map((s) => s.id), [doc.shapes]);
  const { missing, photosOnly } = useMemo(() => (photoCtx ? missingPlaces(photoCtx.places, areaIds) : { missing: [] as PhotoPlace[], photosOnly: [] as PhotoPlace[] }), [photoCtx, areaIds]);
  const popArea = selShape && selShape.id !== "house" && doc.shapes.some((s) => s.id === selShape.id && s.kind === "area") ? selShape.id : null;
  const popKey = popArea ? `a:${popArea}` : missingOpen && !sel.length && [...missing, ...photosOnly].some((p) => p.key === missingOpen) ? `m:${missingOpen}` : null;
  const pop = useLeaving(popKey);
  function openMissing(key: string) {
    if (tool !== "select") pick("select");
    setSel([]);
    setMissingOpen(missingOpen === key ? null : key);
  }
  /** Draw this area: the Area tool, with the place's service and location (and its area, so it becomes that one) set on what is drawn. */
  function drawPlace(p: PhotoPlace) {
    const label = photoCtx?.data.areas.find((a) => a.id === p.areaId)?.label.trim() ?? "";
    pick("area");
    setDrawFor({ service: canonicalService(p.service), location: label, ...(p.sectionId ? { visitPlace: p.key } : {}), title: p.title });
  }
  /** Why a Missing entry cannot be drawn, or null when it can. */
  function drawBlock(p: PhotoPlace): string | null {
    if (!editable) return null;
    if (photoCtx?.data.approved) return "The visit is approved and locked, so an area drawn now waits for a follow-up visit.";
    if (!photoCtx?.data.areas.find((a) => a.id === p.areaId)?.label.trim()) return "Name this location on the Visit tab, then it can be drawn here.";
    if (areaCount >= MAX_AREAS) return `A plan can have up to ${MAX_AREAS} areas.`;
    return null;
  }
  // ----- Is this the right lot? (D-259) -----
  async function applyLot() {
    const index = lotPick?.index;
    if (index === null || index === undefined) return;
    setLotBusy(true);
    try {
      await flush();
      await chooseLot({ id, index, apn: plan.lots[index]?.apn });
      setLotPick(null);
      setSel([]);
      toast("The property's lot was changed.");
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message.replace(/^.*ConvexError:\s*/, "").split("\n")[0] : "The lot could not be changed.");
    } finally {
      setLotBusy(false);
    }
  }
  async function lotIsRight() {
    setLotBusy(true);
    try {
      await confirmLot({ id });
    } catch {
      toast("That could not be saved. Try again.");
    } finally {
      setLotBusy(false);
    }
  }
  const lotCheck = !editable ? null : lotPick ? (
    <div className="spge-lotcheck" role="status">
      <p>{lotPick.index === null ? "Tap the property's lot on the map." : `${plan.lots[lotPick.index]?.apn ? `Lot ${plan.lots[lotPick.index].apn}` : "That lot"} is picked. Make it the property?`}</p>
      <div className="spge-lotcheck-actions">
        <button type="button" className="btn small" disabled={lotBusy} onClick={() => setLotPick(null)}>Cancel</button>
        <button type="button" className="btn small primary" disabled={lotBusy || lotPick.index === null} onClick={() => void applyLot()}>Use this lot</button>
      </div>
    </div>
  ) : plan.checkLot && plan.lots.length > 0 ? (
    <div className="spge-lotcheck" role="status">
      <p><b>Is this the right lot?</b><span className="spge-lotcheck-why"> It was placed from the address&apos;s position on the street, which can land on a neighbour&apos;s.</span></p>
      <div className="spge-lotcheck-actions">
        <button type="button" className="btn small" disabled={lotBusy} onClick={() => { setNeighbours(true); setSel([]); if (tool !== "select") pick("select"); setLotPick({ index: null }); }}>Pick another lot</button>
        <button type="button" className="btn small primary" disabled={lotBusy} onClick={() => void lotIsRight()}>It&apos;s right</button>
      </div>
    </div>
  ) : null;

  function layer(g: GridGeom) {
    const frame = { w: g.w, h: g.h };
    let popup: ReactNode = null;
    const key = pop.shown;
    if (key?.startsWith("a:")) {
      const shape = doc.shapes.find((s) => s.id === key.slice(2) && s.kind === "area");
      if (shape) {
        const pts = shape.points.map((p) => g.toScreen(g.toFt(p)));
        const box = { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
        popup = (
          <AreaPopup
            key={shape.id}
            data={data}
            shapes={doc.shapes}
            shape={shape}
            letter={letters[shape.id]}
            label={labels[shape.id]}
            editable={editable}
            frame={frame}
            anchor={box}
            leaving={pop.leaving}
            onClose={() => setSel([])}
            onEdit={() => remember()}
            onPatch={(sid, p) => change({ ...doc, shapes: doc.shapes.map((s) => (s.id === sid ? { ...s, ...p } : s)) })}
            onRemove={(sid) => { edit(deleteSelection(doc, [sid])); setSel((s) => s.filter((x) => x !== sid)); }}
          />
        );
      }
    } else if (key?.startsWith("m:")) {
      const k = key.slice(2);
      const place = missing.find((p) => p.key === k) ?? photosOnly.find((p) => p.key === k);
      if (place) {
        const block = drawBlock(place);
        popup = (
          <PlacePopup
            key={place.key}
            place={place}
            kind={missing.includes(place) ? "missing" : "photos"}
            canDraw={editable && block === null}
            drawNote={block}
            frame={frame}
            leaving={pop.leaving}
            onClose={() => setMissingOpen(null)}
            onDraw={() => drawPlace(place)}
          />
        );
      }
    }
    return (
      <>
        {lotCheck}
        <MissingBox missing={missing} photosOnly={photosOnly} opened={key?.startsWith("m:") && !pop.leaving ? key.slice(2) : null} onOpen={openMissing} />
        {popup}
      </>
    );
  }

  const toolBtn = (t: GridTool, label: string, key: string | null, icon: ReactNode) => (
    <button
      key={t}
      type="button"
      className={`spge-tool${tool === t ? " on" : ""}`}
      aria-pressed={tool === t}
      aria-label={label}
      title={key ? `${label} (${key})` : label}
      onClick={() => pick(t)}
    >
      {icon}
    </button>
  );

  const body = (
    <div className={`spge${editable ? "" : " readonly"}`}>
      {editable && <KeyListener onKey={onKey} />}
      {editable && (
        <div className="spge-tools" role="toolbar" aria-label="Drawing tools">
          {toolBtn("select", "Select", "V", <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3l10 6.5-4.5 1 2.5 5-2 1-2.5-5L5 14.5Z" /></svg>)}
          <div className="spge-draw" ref={drawRef}>
            <button
              type="button"
              className={`spge-tool${DRAW_TOOLS.includes(tool) ? " on" : ""}`}
              aria-haspopup="menu"
              aria-expanded={drawMenu === "open"}
              aria-label="Draw"
              title="Draw"
              onClick={() => setDrawMenu(drawMenu === "open" ? "closing" : "open")}
            >
              {DRAW_ICON[DRAW_TOOLS.includes(tool) ? tool : lastDraw]}
            </button>
            {drawMenu && (
              <div className={`spge-drawmenu${drawMenu === "closing" ? " out" : ""}`} role="menu" aria-label="Draw" onAnimationEnd={() => { if (drawMenu === "closing") setDrawMenu(null); }}>
                {DRAW_TOOLS.map((t) => t === "shape" ? (
                  // Shape opens the shapes' own pop-up beside it (D-239).
                  <button key={t} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={shapeMenu} className={tool === t || shapeMenu ? "on" : ""} onClick={() => setShapeMenu(!shapeMenu)}>
                    {DRAW_ICON[t]}<span>{DRAW_NAME[t]}</span><Icon name="chevright" size={16} />
                  </button>
                ) : (
                  <button key={t} type="button" role="menuitemradio" aria-checked={tool === t} className={tool === t ? "on" : ""} onClick={() => { pick(t); setLastDraw(t); setDrawMenu("closing"); }}>
                    {DRAW_ICON[t]}<span>{DRAW_NAME[t]}</span><kbd>{DRAW_KEY[t]}</kbd>
                  </button>
                ))}
                {shapeMenu && (
                  <div className="spge-drawmenu spge-shapemenu" role="menu" aria-label="Shape">
                    {(["square", "rectangle", "circle"] as ShapeKind[]).map((k) => (
                      <button key={k} type="button" role="menuitemradio" aria-checked={tool === "shape" && shapeKind === k} className={tool === "shape" && shapeKind === k ? "on" : ""} onClick={() => { setShapeKind(k); pick("shape"); setLastDraw("shape"); setDrawMenu("closing"); }}>
                        {SHAPE_ICON[k]}<span>{SHAPE_NAME[k]}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {toolBtn("row", "Row", "R", <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="7.5" r="2.3" /><circle cx="10" cy="7.5" r="2.3" /><circle cx="16" cy="7.5" r="2.3" /><path d="M6 14.5h8M7.6 13 6 14.5 7.6 16M12.4 13 14 14.5 12.4 16" /></svg>)}
          <span className="spge-sep" aria-hidden="true" />
          <button type="button" className="spge-tool" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!draft.length && !past.length} onClick={undo}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h9a5 5 0 0 1 0 10H8" /></svg>
          </button>
          <button type="button" className="spge-tool" aria-label="Redo" title="Redo (Shift+Ctrl+Z)" disabled={!future.length} onClick={redo}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M13 4l4 4-4 4M17 8H8a5 5 0 0 0 0 10h4" /></svg>
          </button>
          <button type="button" className="spge-tool" aria-label="Copy" title="Copy (Ctrl+C)" disabled={!sel.length || (sel.length === 1 && sel[0] === "house")} onClick={copy}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M13 4.5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h.5" /></svg>
          </button>
          <button type="button" className="spge-tool" aria-label="Paste" title="Paste (Ctrl+V)" disabled={!clip} onClick={paste}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="14" rx="1.5" /><path d="M7.5 2.5h5v3h-5ZM7 10h6M7 13h4" /></svg>
          </button>
          <button type="button" className="spge-tool" aria-pressed={snapOn} aria-label="Snap" title={snapOn ? "Snapping on (hold Alt/Option to skip)" : "Snapping off"} onClick={() => setSnapOn(!snapOn)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3v7a5 5 0 0 0 10 0V3h-3.5v7a1.5 1.5 0 0 1-3 0V3ZM5 6.5h3.5M11.5 6.5H15" /></svg>
          </button>
          <span className="spge-sep" aria-hidden="true" />
          <button type="button" className="spge-tool spge-clear" aria-label="Clear everything" title="Clear everything" disabled={!doc.shapes.length && !doc.items.length} onClick={() => setClearing(true)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.5h12M8 5.5V3.5h4v2M5.5 5.5l.8 11h7.4l.8-11M8.5 8.5v5.5M11.5 8.5v5.5" /></svg>
          </button>
        </div>
      )}
      <div className="spge-stage" ref={stage} onDragOver={(e) => { if (editable && e.dataTransfer.types.includes("application/x-sp-asset")) e.preventDefault(); }} onDrop={onDrop}>
        <GridCanvas
          className={editable && tool !== "select" ? "spge-drawing" : undefined}
          plan={gridPlan}
          items={doc.items}
          assets={assets}
          view={view}
          onView={setView}
          selection={sel}
          labels={labels}
          overlay={overlay}
          screenOverlay={screenOverlay}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          showNeighbours={neighbours}
          onShowNeighbours={setNeighbours}
          layer={layer}
        />
        {editable && (
          <div className="spge-hintbar">
            {tool === "row" && (
              <div className="spge-rowbar sp-in" role="group" aria-label="Row">
                <span className="spge-rowname">Row: <b>{pickedAsset ? pickedAsset.name : "pick an item"}</b></span>
                <div className={`field spge-rowfield${spacingBad ? " bad" : ""}`}>
                  <label htmlFor="spge-spacing">Spacing</label>
                  <div className="spge-ftin">
                    <input
                      id="spge-spacing"
                      ref={spacingInput}
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={!assetId}
                      aria-invalid={spacingBad}
                      aria-describedby={spacingBad ? "spge-spacing-err" : undefined}
                      value={spacingNow}
                      onChange={(e) => setSpacing(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }}
                    />
                    <span>ft</span>
                  </div>
                  <span className="err" id="spge-spacing-err">Type a spacing above 0, up to {MAX_SPACING} ft.</span>
                </div>
                <label className="spge-check"><input type="checkbox" checked={bothEnds} onChange={(e) => setBothEnds(e.target.checked)} /> Plant at both ends</label>
                {rowPreview && row && <span className="spge-rowcount" aria-live="polite">{rowPreview.label}</span>}
              </div>
            )}
            <p className="muted sp-hint">{drawFor && <b className="spge-drawfor">Drawing {drawFor.title}. </b>}{tool === "shape" && <b>{SHAPE_NAME[shapeKind]}. </b>}{(tool === "item" || tool === "row") && !assetId ? (tool === "row" ? "Pick an item in the panel, then drag where the row goes or tap a side of an area." : "Pick an item in the panel.") : HINT[tool]}</p>
            {draft.length > 0 && <button type="button" className="btn primary small sp-in" disabled={!canFinish} onClick={() => finish()}>Finish</button>}
            {draft.length > 0 && <button type="button" className="btn plain small sp-in" onClick={clearDrafts}>Cancel</button>}
          </div>
        )}
      </div>
      <GridPanel
        data={data}
        doc={doc}
        assets={assets}
        categories={categories}
        sel={sel}
        editable={editable}
        picking={tool === "item" || tool === "row" ? assetId : null}
        draggable={!coarse}
        origin={origin}
        corner={corner}
        onPickAsset={pickAsset}
        onSelect={(ids) => { if (tool !== "select") pick("select"); setMissingOpen(null); setSel(ids); }}
        onNudge={nudge}
        onPosition={(iid, rel) => {
          // A typed position past the lot line stops on it.
          const at = inLot({ x: corner.x + rel.x, y: corner.y + rel.y });
          edit(setItemPosition(doc, iid, { x: at.x - corner.x, y: at.y - corner.y }, origin, corner));
        }}
        onRotation={(ids, deg) => edit(setItemRotation(doc, ids, deg))}
        onPlace={(iid, place) => edit(setItemPlace(doc, iid, place))}
        onDuplicate={dup}
        onDelete={removeSelection}
      />
      {clearing && (
        <ConfirmDelete
          title="Clear the whole plan?"
          note={`This removes ${clearNote(areaCount, otherCount, doc.items.length)}. The lot line and the house stay. Undo brings them back.`}
          confirmLabel="Clear everything"
          doneMessage="Plan cleared. Undo brings it back."
          action={async () => clearAll()}
          onClose={() => setClearing(false)}
        />
      )}
    </div>
  );

  return (
    <PlanShell id={id} data={data} busy={busy} onLocate={onLocate} trouble={trouble} status={status} flush={flush}>
      {body}
    </PlanShell>
  );
}

/** Listens for the editor's keys while the Plan view is showing (it is not mounted on the Sheet). */
function KeyListener({ onKey }: { onKey: (e: KeyboardEvent) => void }) {
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  return null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** What Clear everything removes: "4 areas and 12 items", or "4 areas, 1 driveway or property line and 12 items". */
function clearNote(areas: number, others: number, items: number) {
  const parts = [plural(areas, "area"), ...(others ? [plural(others, "driveway or property line", "driveways and property lines")] : []), plural(items, "item")];
  return parts.length === 2 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
