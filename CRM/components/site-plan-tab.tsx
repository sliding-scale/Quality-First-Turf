"use client";

/* The project's Site plan tab (D-171, D-173): the property located from its address, the house outline, and the areas A, B, C, driveway
   and property line the salesperson draws, with square feet worked out. Changes save themselves. Part 1: the areas stand on their own;
   linking them to the Visit worksheet is Part 2. */

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { areaSqFt, lengthFt, letter, type LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { failure } from "@/lib/pipeline";
import { sameDrawing } from "@/lib/site-plan-same";
import { SitePlanCanvas, type Shape, type Tool } from "./site-plan-canvas";
import { SitePlanSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

type Data = NonNullable<FunctionReturnType<typeof api.crm.sitePlan.get>>;
type Plan = NonNullable<Data["plan"]>;
type PlanDoc = { shapes: Shape[]; house: Plan["house"]; zoom: number };
type Located = FunctionReturnType<typeof api.crm.sitePlan.locate>;
type Problem = "no_address" | "not_found" | "unavailable" | null;

const docOf = (p: Plan): PlanDoc => ({ shapes: p.shapes, house: p.house, zoom: p.zoom });
const TOOLS: [Tool, string][] = [["move", "Move"], ["area", "Area"], ["driveway", "Driveway"], ["property", "Property line"], ["house", "House"]];
const HINT: Record<Tool, string> = {
  move: "Drag to look around. Tap a shape to select it, then drag its corners.",
  area: "Tap each corner of the area, then tap the first corner or Finish.",
  driveway: "Tap each corner of the driveway, then tap the first corner or Finish.",
  property: "Tap along the property line. Finish to leave it open, or tap the first corner to close it.",
  house: "Tap each corner of the house, then tap the first corner or Finish.",
  pin: "Tap the property on the map to move the pin there.",
};
const sqft = (n: number) => `${n.toLocaleString("en-US")} sq ft`;

export function SitePlanTab({ id }: { id: Id<"opportunities"> }) {
  const data = useQuery(api.crm.sitePlan.get, { id });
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
    else if (r.houseError === "none_found") toast("Property found. No house outline there: draw it with the House tool.");
    else if (r.houseError === "unavailable") toast("Property found, but the house outline service didn't answer. Try Locate again later.");
  }
  function failed(e: unknown) {
    setProblem("unavailable");
    toast(failure(e, "Couldn't locate the property."));
  }

  if (data === undefined) return <SitePlanSkeleton />;
  if (data === null) return null;

  async function find(where: { address?: string; center?: LatLng } = {}) {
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

  const trouble = problem && (
    <div className="sp-problem" role="alert">
      {problem === "not_found" && <p>We couldn’t find this address on the map. Try a nearby address, then use Move the pin to put it on the right lot.</p>}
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

  if (data.plan) return <Editor key={id} id={id} data={data} plan={data.plan} busy={busy} onLocate={() => void find()} onPin={(center) => void find({ center })} trouble={trouble} />;

  if (unplanned && !problem) {
    return (
      <>
        <p className="muted sp-locating" role="status">Locating {data.address}…</p>
        <SitePlanSkeleton />
      </>
    );
  }

  return (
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
    </section>
  );
}

function Editor({ id, data, plan, busy, onLocate, onPin, trouble }: { id: Id<"opportunities">; data: Data; plan: Plan; busy: boolean; onLocate: () => void; onPin: (center: LatLng) => void; trouble: ReactNode }) {
  const save = useMutation(api.crm.sitePlan.save);
  const { toast } = useUI();
  const [doc, setDoc] = useState<PlanDoc>(() => docOf(plan));
  const [seen, setSeen] = useState(plan.updatedAt);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const [past, setPast] = useState<PlanDoc[]>([]);
  const [tool, setTool] = useState<Tool>("move");
  const [draft, setDraft] = useState<LatLng[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const editable = data.canEdit;

  // Someone else's change (or Locate again) is taken once nothing of ours is waiting to be saved.
  if (seen !== plan.updatedAt && status === "saved") {
    setSeen(plan.updatedAt);
    if (!sameDrawing(docOf(plan), doc)) {
      setDoc(docOf(plan));
      setPast([]);
      setSelected(null);
    }
  }

  const pending = useRef<PlanDoc | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  async function flush() {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setStatus("saving");
    try {
      await save({ id, ...next });
      if (!pending.current) setStatus("saved");
    } catch (e) {
      pending.current ??= next;
      setStatus("error");
      toast(failure(e, "The site plan wasn't saved."));
    }
  }
  const latestFlush = useRef(flush);
  useEffect(() => {
    latestFlush.current = flush;
  });
  // Leaving the tab sends whatever is still waiting.
  useEffect(() => () => void latestFlush.current(), []);

  function change(next: PlanDoc) {
    setDoc(next);
    if (!editable) return;
    pending.current = next;
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void latestFlush.current(), 800);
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
  const canFinish = draft.length >= (tool === "property" ? 2 : 3);
  /** `closed`: the first corner was tapped. Only a property line may stay open. */
  function finish(closed: boolean) {
    if (tool === "move" || tool === "pin") return;
    const shut = closed || tool !== "property";
    if (draft.length < (shut ? 3 : 2)) return;
    if (tool === "house") {
      edit({ ...doc, house: { points: draft, source: "drawn" } });
      setSelected("house");
    } else {
      if (tool === "area" && doc.shapes.filter((s) => s.kind === "area").length >= 26) return toast("A plan can have up to 26 areas.");
      const shape: Shape = { id: crypto.randomUUID(), kind: tool, points: draft, closed: shut };
      edit({ ...doc, shapes: [...doc.shapes, shape] });
      setSelected(shape.id);
    }
    setDraft([]);
    setTool("move");
  }
  async function tap(p: LatLng) {
    if (tool !== "pin") return setDraft((d) => (d.length < 200 ? [...d, p] : d));
    setTool("move");
    await flush();
    onPin(p);
  }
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
  function remove() {
    if (!selected) return;
    edit(selected === "house" ? { ...doc, house: null } : { ...doc, shapes: doc.shapes.filter((s) => s.id !== selected) });
    setSelected(null);
  }
  const rename = (shapeId: string, name: string) => change({ ...doc, shapes: doc.shapes.map((s) => (s.id === shapeId ? { ...s, name: name || undefined } : s)) });

  const areas = doc.shapes.filter((s) => s.kind === "area");
  const others = doc.shapes.filter((s) => s.kind !== "area");
  const total = areas.reduce((n, s) => n + areaSqFt(s.points), 0);

  return (
    <section className="sp fade-in">
      <header className="sp-head">
        <div>
          <h2>Site plan</h2>
          <p className="muted">{data.address || "No property address"}</p>
        </div>
        {editable && (
          <div className="sp-head-actions">
            <span className="sp-status muted" role="status">
              {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : <>Not saved · <button type="button" className="linkbtn" onClick={() => void flush()}>Retry</button></>}
            </span>
            <button type="button" className={`btn small plain${tool === "pin" ? " sp-on" : ""}`} aria-pressed={tool === "pin"} onClick={() => pick(tool === "pin" ? "move" : "pin")}>Move the pin</button>
            <button type="button" className="btn small plain" disabled={busy || !data.address} onClick={async () => { await flush(); onLocate(); }}>{busy ? "Locating…" : "Locate again"}</button>
          </div>
        )}
      </header>
      {trouble}
      <div className="sp-body">
        <SitePlanCanvas
          center={plan.center}
          zoom={doc.zoom}
          house={doc.house?.points ?? null}
          shapes={doc.shapes}
          selected={selected}
          draft={draft}
          tool={tool}
          editable={editable}
          onTap={(p) => void tap(p)}
          onCloseDraft={() => finish(true)}
          onDragStart={remember}
          onDragCorner={dragCorner}
          onSelect={setSelected}
          onZoom={(zoom) => change({ ...doc, zoom })}
        />
        <div className="sp-side">
          {editable && (
            <>
              <div className="sp-tools" role="toolbar" aria-label="Drawing tools">
                {TOOLS.map(([t, label]) => <button key={t} type="button" className={`sp-tool${tool === t ? " sp-on" : ""}`} aria-pressed={tool === t} onClick={() => pick(t)}>{label}</button>)}
              </div>
              <div className="sp-tools">
                {draft.length > 0 && <button type="button" className="btn primary sp-in" disabled={!canFinish} onClick={() => finish(false)}>Finish</button>}
                <button type="button" className="btn plain" disabled={!draft.length && !past.length} onClick={undo}>Undo</button>
                <button type="button" className="btn plain" disabled={!selected} onClick={remove}>Delete</button>
              </div>
              <p className="muted sp-hint">{HINT[tool]}</p>
            </>
          )}
          <div className="card sp-list">
            <h3>Areas</h3>
            {areas.length === 0 && <p className="muted sp-none">No areas drawn yet.</p>}
            {areas.map((s, i) => (
              <div key={s.id} className={`sp-row sp-in${selected === s.id ? " on" : ""}`} onClick={() => setSelected(s.id)}>
                <button type="button" className="sp-letter" aria-label={`Select area ${letter(i)}`}>{letter(i)}</button>
                {editable ? (
                  <input aria-label={`Name of area ${letter(i)}`} placeholder="Area name" maxLength={80} value={s.name ?? ""} onFocus={() => { setSelected(s.id); remember(); }} onChange={(e) => rename(s.id, e.target.value)} />
                ) : (
                  <span className="sp-name">{s.name ?? "Area"}</span>
                )}
                <span className="sp-size">{sqft(areaSqFt(s.points))}</span>
              </div>
            ))}
            {areas.length > 0 && <div className="sp-total"><span>Total</span><span>{sqft(total)}</span></div>}
            {others.map((s) => (
              <div key={s.id} className={`sp-row sp-in${selected === s.id ? " on" : ""}`} onClick={() => setSelected(s.id)}>
                <button type="button" className={`sp-key ${s.kind}`} aria-label={`Select ${s.kind === "driveway" ? "driveway" : "property line"}`} />
                <span className="sp-name">{s.kind === "driveway" ? "Driveway" : "Property line"}</span>
                <span className="sp-size">{s.kind === "driveway" ? sqft(areaSqFt(s.points)) : `${Math.round(lengthFt(s.points, s.closed)).toLocaleString("en-US")} ft`}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
