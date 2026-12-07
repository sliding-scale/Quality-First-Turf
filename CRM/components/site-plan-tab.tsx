"use client";

/* The project's Site plan tab (D-171, D-173): a rough map for the crew. The property is located from its address with the house outline
   and the county's property line; on site the salesperson marks roughly where each area and the driveway are. An area given a service and
   a location joins that location on the visit worksheet, where it is measured: the plan never gives a size (phase 1, user, 2026-12-03).
   Changes save themselves. */

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { areaLabels, joins, planLetters, planServices } from "@/convex/crm/lib/sitePlanLink";
import { serviceLabel } from "@/convex/shared/discovery";
import { failure } from "@/lib/pipeline";
import { sameDrawing } from "@/lib/site-plan-same";
import { SitePlanCanvas, type Shape, type Tool } from "./site-plan-canvas";
import { Icon } from "./icon";
import { SitePlanSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

type Data = NonNullable<FunctionReturnType<typeof api.crm.sitePlan.get>>;
type Plan = NonNullable<Data["plan"]>;
type PlanDoc = { shapes: Shape[]; house: Plan["house"]; zoom: number };
type Located = FunctionReturnType<typeof api.crm.sitePlan.locate>;
type Problem = "no_address" | "not_found" | "unavailable" | null;

const docOf = (p: Plan): PlanDoc => ({ shapes: p.shapes, house: p.house, zoom: p.zoom });
const HINT: Record<Tool, string> = {
  move: "Drag to look around. Tap an area to select it, then drag its corners.",
  area: "Tap each corner of the area, then tap the first corner, Finish, or Draw area again.",
  free: "Hold down and trace around the area. Let go to close it.",
};
const asPlan = (s: Shape) => ({ id: s.id, name: s.name ?? "", service: s.service ?? "", location: s.location ?? "" });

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
    else if (r.houseError === "none_found") toast("Property found. No house outline there.");
    else if (r.houseError === "unavailable") toast("Property found, but the house outline service didn't answer. Try Locate again later.");
    else if (r.parcelError === "unavailable") toast("Property found, but the county's map didn't answer. Try Locate again later, or trace the property line.");
    else if (r.parcelError) toast("Property found. The county's map has no lot here: trace the property line by hand if it helps.");
  }
  function failed(e: unknown) {
    setProblem("unavailable");
    toast(failure(e, "Couldn't locate the property."));
  }

  if (data === undefined) return <SitePlanSkeleton />;
  if (data === null) return null;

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

  const trouble = problem && (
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

  if (data.plan) return <Editor key={id} id={id} data={data} plan={data.plan} busy={busy} onLocate={() => void find()} trouble={trouble} />;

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

function Editor({ id, data, plan, busy, onLocate, trouble }: { id: Id<"opportunities">; data: Data; plan: Plan; busy: boolean; onLocate: () => void; trouble: ReactNode }) {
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
    const shape: Shape = { id: crypto.randomUUID(), kind: "area", points, closed: true };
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
  const text = (v: string) => (v.trim() ? v : undefined);

  const areas = doc.shapes.filter((s) => s.kind === "area");
  const others = doc.shapes.filter((s) => s.kind !== "area");
  // The worksheet's letter once the server has it (areas already in that location come first), else one counted on the plan.
  const letters = { ...planLetters(areas.map(asPlan)), ...Object.fromEntries(areas.filter((s) => joins(asPlan(s)) && data.letters[s.id]).map((s) => [s.id, data.letters[s.id]])) };
  // An area has no name of its own (user, 2026-12-03): it is "Area A", or "Front Yard A" once it has a location, as on the worksheet.
  const labels = areaLabels(areas.map(asPlan), data.letters);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  /** The services an area may be given (D-185): those on the visit, plus the area's own if it has one from before. */
  const servicesFor = (current: string) => {
    const on = data.services ?? planServices;
    return current && !on.includes(current) ? [...on, current] : on;
  };
  /** The visit's place names for a service (Front Yard, Back Yard): when there are any, an area may only be put in one of them. */
  const namedFor = (service: string) => data.locations.filter((l) => l.service === service).map((l) => l.label);
  /** Names typed on other areas of a service with no place names, offered again. */
  const typedFor = (service: string, own: string) => [...new Set(areas.filter((s) => s.id !== own && s.service === service && s.location?.trim()).map((s) => s.location!.trim()))];
  function setService(s: Shape, service: string) {
    const named = namedFor(service);
    // A location the new service does not have goes; a typed one stays when the new service has no place names either.
    const keep = s.location && (named.length ? named.some((l) => same(l, s.location!)) : namedFor(s.service ?? "").length === 0);
    patch(s.id, { service: text(service), location: keep ? s.location : undefined });
  }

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
          parcel={plan.parcel}
          lots={plan.lots}
          buildings={plan.buildings}
          streets={plan.streets}
          shapes={doc.shapes}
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
          <div className="card sp-list">
            <h3>Areas</h3>
            <p className="muted sp-note">Give each area a service and location to put it on the visit worksheet, where it is measured.</p>
            {/* An approved visit is locked (D-173), so an area placed after it waits for the next visit instead of claiming to be on it. */}
            {!data.openVisit && areas.some((s) => joins(asPlan(s)) && !data.placed.includes(s.id)) && (
              <p className="sp-wait">{data.anyVisit
                ? "The visit is approved and locked, so areas marked “Waiting for a visit” are on no worksheet yet. Book a follow-up visit with the + on the Visit tab and they join it."
                : "No visit is booked yet. Areas marked “Waiting for a visit” join the worksheet once one is."}</p>
            )}
            {areas.length === 0 && <p className="muted sp-none">No areas drawn yet.</p>}
            {areas.map((s) => {
              const name = letters[s.id];
              const listId = `sp-places-${s.id}`;
              const ready = joins(asPlan(s));
              const linked = ready && data.placed.includes(s.id);
              // One area open at a time, and it is the one selected on the map (user, 2026-12-04).
              const isOpen = editable && selected === s.id;
              const bodyId = `sp-area-${s.id}`;
              const named = s.service ? namedFor(s.service) : [];
              // The visit's spelling of the location this area is in, or "" if it is in none of them.
              const chosen = named.find((l) => same(l, s.location ?? "")) ?? "";
              return (
                <div key={s.id} className={`sp-area sp-in${isOpen ? " open" : ""}${selected === s.id ? " on" : ""}`}>
                  <button type="button" className="sp-areahead" aria-expanded={editable ? isOpen : undefined} aria-controls={editable ? bodyId : undefined} onClick={() => setSelected(selected === s.id ? null : s.id)}>
                    <span className="sp-letter" aria-hidden="true">{name}</span>
                    <span className="sp-areatitle">
                      <b>{labels[s.id]}</b>
                      <small>{s.service ? serviceLabel(s.service) : "No service yet"}</small>
                    </span>
                    <span className={`sp-tag${linked ? " on" : ""}`}>{linked ? <><Icon name="check" size={14} /> On the worksheet</> : ready ? "Waiting for a visit" : !s.service ? "Needs service & location" : "Needs a location"}</span>
                    {editable && <Icon name="chevdown" size={18} className="vz-chev" />}
                  </button>
                  {editable && (
                    <div className="vz-areabody" id={bodyId}><div className="vz-areainner">
                      <div className="sp-fields">
                        <select aria-label={`Service of area ${name}`} value={s.service ?? ""} onFocus={remember} onChange={(e) => setService(s, e.target.value)}>
                          <option value="">Service</option>
                          {servicesFor(s.service ?? "").map((v) => <option key={v} value={v}>{serviceLabel(v)}</option>)}
                        </select>
                        {named.length > 0 ? (
                          <select aria-label={`Location of area ${name}`} value={chosen || s.location || ""} onFocus={remember} onChange={(e) => patch(s.id, { location: text(e.target.value) })}>
                            <option value="">Location</option>
                            {named.map((l) => <option key={l} value={l}>{l}</option>)}
                            {chosen === "" && s.location?.trim() && <option value={s.location}>{s.location}</option>}
                          </select>
                        ) : (
                          <>
                            <input list={listId} aria-label={`Location of area ${name}`} placeholder="Name this location, such as Side Yard" maxLength={80} value={s.location ?? ""} disabled={!s.service} onFocus={remember} onChange={(e) => patch(s.id, { location: text(e.target.value) })} />
                            <datalist id={listId}>{typedFor(s.service ?? "", s.id).map((l) => <option key={l} value={l} />)}</datalist>
                          </>
                        )}
                      </div>
                      <button type="button" className="linkbtn sp-del" onClick={() => remove(s.id)}>Delete area {name}</button>
                    </div></div>
                  )}
                </div>
              );
            })}
            {others.map((s) => (
              <div key={s.id} className={`sp-row sp-in${selected === s.id ? " on" : ""}`} onClick={() => setSelected(s.id)}>
                <button type="button" className={`sp-key ${s.kind}`} aria-label={`Select ${s.kind === "driveway" ? "driveway" : "property line"}`} />
                <span className="sp-name">{s.kind === "driveway" ? "Driveway" : "Property line"}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
