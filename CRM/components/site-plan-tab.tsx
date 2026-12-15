"use client";

/* The project's Site plan tab (D-171, D-173): a rough map for the crew. The property is located from its address with the house outline
   and the county's property line; on site the salesperson marks roughly where each area and the driveway are. An area given a service and
   a location joins that location on the visit worksheet, where it is measured: the plan never gives a size (phase 1, user, 2026-12-03).
   The Sheet view (D-218) shows the finished plan sheet, which prints the worksheet's measured sizes, never one from the drawing, with the
   office's own design files under it (uploaded with Upload final design in the header, D-220).
   Changes save themselves. Photos and AI pictures of the areas are taken here too (D-230): on the grid in each area's pop-up and in the
   Missing box (D-232); under the old Sketch, and with no plan yet, in the area cards and under "Not on the plan". */

import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { failure } from "@/lib/pipeline";
import { photoPlaces, placeFor } from "@/lib/site-plan-photos";
import { useStoredPrefix } from "@/lib/store";
import { draftPrefix, readDraft, withDraftChoices } from "@/lib/visit-draft-store";
import { isLight } from "@/convex/crm/lib/sitePlanAssetStarter";
import { planDefaults } from "@/convex/crm/lib/sitePlanLink";
import { sameDrawing } from "@/lib/site-plan-same";
import { SitePlanCanvas, type Shape, type Tool } from "./site-plan-canvas";
import { GridEditor } from "./site-plan-grid-editor";
import { AreaList, DesignList, PlanShell, UploadDesign, planNames, useAutosave, type SitePlanData, type SitePlanPlan } from "./site-plan-shared";
import { NotOnPlan, PlanPhotosProvider } from "./site-plan-photos";
import { SitePlanSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

type Data = SitePlanData;
type Plan = SitePlanPlan;
type PlanDoc = { shapes: Shape[]; house: Plan["house"]; zoom: number };
type Located = FunctionReturnType<typeof api.crm.sitePlan.locate>;
type Problem = "no_address" | "not_found" | "unavailable" | null;

const docOf = (p: Plan): PlanDoc => ({ shapes: p.shapes, house: p.house, zoom: p.zoom });
const HINT: Record<Tool, string> = {
  move: "Drag to look around. Tap an area to select it, then drag its corners.",
  area: "Tap each corner of the area, then tap the first corner, Finish, or Draw area again.",
  free: "Hold down and trace around the area. Let go to close it.",
};

export function SitePlanTab({ id, businessId }: { id: Id<"opportunities">; businessId: Id<"businesses"> }) {
  const saved = useQuery(api.crm.sitePlan.get, { id });
  // The visit's photos and AI pictures (D-230), and the place the Visit tab's "Site plan" link opens (D-232).
  const pictures = useQuery(api.crm.sitePlan.pictures, { id });
  const place = useSearchParams().get("place");
  // A service or place added on the Visit tab can be picked here before the visit is saved: the project's unsaved visit drafts, kept in
  // the browser, add their choices to the saved visit's (follows D-185, D-225).
  const drafts = useStoredPrefix(draftPrefix(id));
  const data = useMemo(() => {
    if (!saved) return saved;
    const areas = (JSON.parse(drafts) as string[]).map((raw) => readDraft(raw)?.state.areas).filter((a) => a !== undefined);
    return withDraftChoices(saved, areas);
  }, [saved, drafts]);
  const locate = useAction(api.crm.sitePlan.locate);
  const { toast } = useUI();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [nearby, setNearby] = useState("");

  // A project with no plan yet is located as soon as its tab is opened (user, 2026-12-03): once, and a failure waits for the person.
  const unplanned = !!data && !data.plan && data.canEdit && !!data.address;
  const tried = useRef(false);
  useEffect(() => {
    if (!unplanned || tried.current) return;
    tried.current = true;
    locate({ id }).then(report, failed);
  });

  function report(r: Located) {
    if (!r.ok) setProblem(r.reason);
    else if (r.houseError === "none_found") toast("Property found. No house outline there.");
    else if (r.houseError === "unavailable") toast("Property found, but the house outline service didn't answer. Try Locate again later.");
    else if (r.parcelError === "unavailable") toast("Property found, but the county's map didn't answer. Try Locate again later, or trace the property line.");
    else if (r.parcelError) toast("Property found. The county's map has no lot here: trace the property line by hand if it helps.");
  }
  function failed(e: unknown) {
    setProblem("unavailable");
    toast(failure(e, "Couldn't locate the property."));
  }

  // A link to a place waits for the photos too, so its area starts open.
  if (data === undefined || (place && pictures === undefined)) return <SitePlanSkeleton />;
  if (data === null) return null;
  const target = pictures ? placeFor(photoPlaces(pictures.areas), (data.plan?.shapes ?? []).filter((s) => s.kind === "area").map((s) => s.id), place) : null;
  const focus = target && "shape" in target ? target.shape : null;
  const wrap = (body: ReactNode) => (
    <PlanPhotosProvider projectId={id} businessId={businessId} data={pictures} focusKey={target && "key" in target ? target.key : null} focusShape={focus}>{body}</PlanPhotosProvider>
  );

  async function find(where: { address?: string } = {}) {
    setBusy(true);
    setProblem(null);
    try {
      report(await locate({ id, ...where }));
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }
  const search = (e: FormEvent) => {
    e.preventDefault();
    if (nearby.trim()) void find({ address: nearby.trim() });
  };

  // Edits on the Visit tab that are not saved yet (D-234): the plan shows the visit as last saved, so a location renamed there still has its
  // old name here until the visit is saved.
  const unsavedVisit = (JSON.parse(drafts) as string[]).some((raw) => readDraft(raw) !== null);
  const visitNote = unsavedVisit && (
    <p className="sp-wait sp-unsaved" role="status">
      The Visit tab has unsaved changes. This plan shows the visit as last saved until they are saved.{" "}
      <Link className="linkbtn" href={`/opportunities/${id}?tab=visit`} scroll={false}>Open the Visit tab</Link>
    </p>
  );
  const problemNote = problem && (
    <div className="sp-problem" role="alert">
      {problem === "not_found" && <p>We couldn’t find this address on the map. Try a nearby address, then drag the map to the property and draw there.</p>}
      {problem === "unavailable" && (
        <>
          <p>The map service didn’t answer.</p>
          <p><button type="button" className="btn" disabled={busy} onClick={() => void find()}>{busy ? "Locating…" : "Try again"}</button></p>
        </>
      )}
      {problem === "no_address" && <p>No property address. Add one on the client to make a site plan.</p>}
      {problem !== "no_address" && (
        <form className="sp-search" onSubmit={search}>
          <div className="field"><label htmlFor="sp-near">Nearby address</label><input id="sp-near" value={nearby} maxLength={200} onChange={(e) => setNearby(e.target.value)} /></div>
          <button type="submit" className="btn" disabled={busy || !nearby.trim()}>Try this address</button>
        </form>
      )}
    </div>
  );
  const trouble = visitNote || problemNote ? <>{visitNote}{problemNote}</> : null;

  // The grid canvas is the Plan view (D-220). The old map Sketch is the only fallback: an Admin sets the business to Old sketch in
  // Settings > Businesses (the per-browser switch was removed by the user, 2026-12-13).
  if (data.plan) {
    return wrap(data.editor === "sketch"
      ? <Editor key={`sketch${id}`} id={id} businessId={businessId} data={data} plan={data.plan} busy={busy} onLocate={() => void find()} trouble={trouble} focus={focus} />
      : <GridEditor key={`grid${id}`} id={id} businessId={businessId} data={data} plan={data.plan} busy={busy} onLocate={() => void find()} trouble={trouble} focus={focus} />);
  }
  // No plan yet: the office can still upload its own design (D-220), and what was uploaded is listed.
  const designs = (
    <>
      {data.canEdit && <div className="sp-upload"><UploadDesign id={id} className="btn" /></div>}
      <DesignList id={id} canEdit={data.canEdit} />
    </>
  );

  if (unplanned && !problem) {
    return (
      <>
        <p className="muted sp-locating" role="status">Locating {data.address}…</p>
        <SitePlanSkeleton />
      </>
    );
  }

  // No plan: the visit's photos are all "not on the plan" (D-230), so they can still be taken here.
  return wrap(
    <>
      <section className="card op-card sp-empty fade-in">
        <h2>Site plan</h2>
        {!data.address ? (
          <p className="muted">No property address. Add one on the client to make a site plan.</p>
        ) : !data.canEdit ? (
          <p className="muted">No site plan yet.</p>
        ) : (
          <>
            <p>{data.address}</p>
            {trouble}
          </>
        )}
        {designs}
      </section>
      <div className="spp-alone"><NotOnPlan planIds={[]} /></div>
    </>,
  );
}

/** The old map Sketch (D-171, D-173), kept as the fallback (D-220). It never sends the placed items, so the save keeps them. */
function Editor({ id, businessId, data, plan, busy, onLocate, trouble, focus }: { id: Id<"opportunities">; businessId: Id<"businesses">; data: Data; plan: Plan; busy: boolean; onLocate: () => void; trouble: ReactNode; focus: string | null }) {
  const save = useMutation(api.crm.sitePlan.save);
  // Items placed on the grid show faintly here and cannot be touched (D-220); the item list is only read when the plan has items.
  const assets = useQuery(api.crm.sitePlanAssets.list, plan.items.length ? { businessId } : "skip");
  const ghosts = useMemo(() => {
    const byId = new Map((assets ?? []).map((a) => [a._id as string, a]));
    return plan.items.flatMap((it) => {
      const a = byId.get(it.assetId);
      return a ? [{ id: it.id, symbol: a.symbol, color: a.color, spread: a.spread, light: isLight(a.kind), at: it.at, rotation: it.rotation }] : [];
    });
  }, [assets, plan.items]);
  const { toast } = useUI();
  const [doc, setDoc] = useState<PlanDoc>(() => docOf(plan));
  const [seen, setSeen] = useState(plan.updatedAt);
  const [past, setPast] = useState<PlanDoc[]>([]);
  const [tool, setTool] = useState<Tool>("move");
  const [draft, setDraft] = useState<LatLng[]>([]);
  // The area the Visit tab's photo link opens (D-230) starts selected, so its card is open.
  const [selected, setSelected] = useState<string | null>(focus);
  const editable = data.canEdit;
  const { status, queue, flush } = useAutosave<PlanDoc>((next) => save({ id, ...next }));

  // Someone else's change (or Locate again) is taken once nothing of ours is waiting to be saved.
  if (seen !== plan.updatedAt && status === "saved") {
    setSeen(plan.updatedAt);
    if (!sameDrawing(docOf(plan), doc)) {
      setDoc(docOf(plan));
      setPast([]);
      setSelected(null);
    }
  }

  function change(next: PlanDoc) {
    setDoc(next);
    if (!editable) return;
    queue(next);
  }
  const remember = () => setPast((p) => [...p.slice(-49), doc]);
  const edit = (next: PlanDoc) => {
    remember();
    change(next);
  };

  function pick(t: Tool) {
    setTool(t);
    setDraft([]);
    if (t !== "move") setSelected(null);
  }
  /** Draw area is one toggle (user, 2026-12-03): pressed draws, released moves. Releasing it keeps an area that has its corners. */
  function toggleArea() {
    if (tool !== "area") return pick("area");
    if (draft.length >= 3) finish();
    else pick("move");
  }
  const canFinish = draft.length >= 3;
  function finish() {
    if (tool !== "area" || draft.length < 3) return;
    addArea(draft);
  }
  /** A new area, drawn corner by corner or freehand, is selected so its row opens for its service and location. */
  function addArea(points: LatLng[]) {
    if (doc.shapes.filter((s) => s.kind === "area").length >= 26) return toast("A plan can have up to 26 areas.");
    const shape: Shape = { id: crypto.randomUUID(), kind: "area", points, closed: true, ...planDefaults(data) };
    edit({ ...doc, shapes: [...doc.shapes, shape] });
    setSelected(shape.id);
    setDraft([]);
    setTool("move");
  }
  const tap = (p: LatLng) => setDraft((d) => (d.length < 200 ? [...d, p] : d));
  function dragCorner(shapeId: string, index: number, p: LatLng) {
    const moved = (points: LatLng[]) => points.map((q, i) => (i === index ? p : q));
    change(
      shapeId === "house"
        ? { ...doc, house: doc.house && { points: moved(doc.house.points), source: "drawn" } }
        : { ...doc, shapes: doc.shapes.map((s) => (s.id === shapeId ? { ...s, points: moved(s.points) } : s)) },
    );
  }
  function undo() {
    if (draft.length) return setDraft(draft.slice(0, -1));
    const back = past.at(-1);
    if (!back) return;
    setPast(past.slice(0, -1));
    setSelected(null);
    change(back);
  }
  function remove(which = selected) {
    if (!which) return;
    edit(which === "house" ? { ...doc, house: null } : { ...doc, shapes: doc.shapes.filter((s) => s.id !== which) });
    setSelected(null);
  }
  const patch = (shapeId: string, p: Partial<Shape>) => change({ ...doc, shapes: doc.shapes.map((s) => (s.id === shapeId ? { ...s, ...p } : s)) });

  const areas = doc.shapes.filter((s) => s.kind === "area");
  const others = doc.shapes.filter((s) => s.kind !== "area");
  const { labels } = planNames(data, doc.shapes);

  return (
    <PlanShell id={id} data={data} busy={busy} onLocate={onLocate} trouble={trouble} status={status} flush={flush}>
      <div className="sp-body">
        <SitePlanCanvas
          center={plan.center}
          zoom={doc.zoom}
          house={doc.house?.points ?? null}
          parcel={plan.parcel}
          lots={plan.lots}
          buildings={plan.buildings}
          streets={plan.streets}
          shapes={doc.shapes}
          ghosts={ghosts}
          labels={labels}
          selected={selected}
          draft={draft}
          tool={tool}
          editable={editable}
          onTap={tap}
          onCloseDraft={finish}
          onStroke={addArea}
          onDragStart={remember}
          onDragCorner={dragCorner}
          onSelect={setSelected}
          onZoom={(zoom) => change({ ...doc, zoom })}
        />
        <div className="sp-side">
          {editable && (
            <>
              <div className="sp-tools" role="toolbar" aria-label="Map tools">
                <button type="button" className={`sp-tool${tool === "area" ? " sp-on" : ""}`} aria-pressed={tool === "area"} onClick={toggleArea}>Draw area</button>
                <button type="button" className={`sp-tool${tool === "free" ? " sp-on" : ""}`} aria-pressed={tool === "free"} onClick={() => pick(tool === "free" ? "move" : "free")}>Draw freehand</button>
                {draft.length > 0 && <button type="button" className="btn primary sp-in" disabled={!canFinish} onClick={finish}>Finish</button>}
                <button type="button" className="btn plain" disabled={!draft.length && !past.length} onClick={undo}>Undo</button>
                {/* An area is deleted from its own row (user, 2026-12-04); this is only for the house outline, a driveway or a property line. */}
                {selected && !areas.some((s) => s.id === selected) && <button type="button" className="btn plain sp-in" onClick={() => remove()}>Delete {selected === "house" ? "house outline" : others.find((s) => s.id === selected)?.kind === "driveway" ? "driveway" : "property line"}</button>}
              </div>
              <p className="muted sp-hint">{HINT[tool]}</p>
            </>
          )}
          <AreaList data={data} shapes={doc.shapes} selected={selected} editable={editable} onSelect={setSelected} onEdit={remember} onPatch={patch} onRemove={(sid) => remove(sid)} />
        </div>
      </div>
    </PlanShell>
  );
}
