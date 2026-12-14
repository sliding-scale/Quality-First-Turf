"use client";

/* Pieces of the Site plan tab that both editors use (D-220): the grid canvas (site-plan-grid-editor.tsx) and the old map Sketch
   (site-plan-tab.tsx). Saving itself with its status line, and the Areas list where each area gets its service and location (D-173,
   D-185). Moved here unchanged from the tab, so the old Sketch behaves as it did. */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { areaLabels, joins, planLetters, planServices } from "@/convex/crm/lib/sitePlanLink";
import { serviceLabel } from "@/convex/shared/discovery";
import { clock, failure } from "@/lib/pipeline";
import type { Shape } from "./site-plan-canvas";
import { FinalDesigns, SitePlanSheet } from "./site-plan-sheet";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { SitePlanSheetSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

export type SitePlanData = NonNullable<FunctionReturnType<typeof api.crm.sitePlan.get>>;
export type SitePlanPlan = NonNullable<SitePlanData["plan"]>;
export type SaveState = "saved" | "saving" | "error";
type DesignFile = FunctionReturnType<typeof api.crm.sitePlan.designs>[number];

const asPlan = (s: Shape) => ({ id: s.id, name: s.name ?? "", service: s.service ?? "", location: s.location ?? "" });

/** Saves a plan 800 ms after the last change, one save at a time; leaving sends whatever is still waiting. `send` saves one version. */
export function useAutosave<T>(send: (next: T) => Promise<unknown>) {
  const { toast } = useUI();
  const [status, setStatus] = useState<SaveState>("saved");
  const pending = useRef<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  async function flush() {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setStatus("saving");
    try {
      await send(next);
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
  function queue(next: T) {
    pending.current = next;
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void latestFlush.current(), 800);
  }
  return { status, queue, flush };
}

/** "Saving… / Saved / Not saved · Retry". */
export function SaveStatus({ status, onRetry }: { status: SaveState; onRetry: () => void }) {
  return (
    <span className="sp-status muted" role="status">
      {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : <>Not saved · <button type="button" className="linkbtn" onClick={onRetry}>Retry</button></>}
    </span>
  );
}

/** Each area's letter (the worksheet's once the server has it, else one counted on the plan) and its name on the map ("Front Yard A"). */
export function planNames(data: SitePlanData, shapes: Shape[]) {
  const areas = shapes.filter((s) => s.kind === "area");
  // The worksheet's letter once the server has it (areas already in that location come first), else one counted on the plan.
  const letters: Record<string, string> = { ...planLetters(areas.map(asPlan)), ...Object.fromEntries(areas.filter((s) => joins(asPlan(s)) && data.letters[s.id]).map((s) => [s.id, data.letters[s.id]])) };
  // An area has no name of its own (user, 2026-12-03): it is "Area A", or "Front Yard A" once it has a location, as on the worksheet.
  const labels = areaLabels(areas.map(asPlan), data.letters);
  return { letters, labels };
}

/** The Areas list: each area with its service and location (one open at a time, the one selected on the map), then the driveways and
 *  property lines. `onEdit` is called before a change starts (for Undo). */
export function AreaList({
  data,
  shapes,
  selected,
  editable,
  onSelect,
  onEdit,
  onPatch,
  onRemove,
}: {
  data: SitePlanData;
  shapes: Shape[];
  selected: string | null;
  editable: boolean;
  onSelect(id: string | null): void;
  onEdit(): void;
  onPatch(id: string, p: Partial<Shape>): void;
  onRemove(id: string): void;
}) {
  const areas = shapes.filter((s) => s.kind === "area");
  const others = shapes.filter((s) => s.kind !== "area");
  const { letters, labels } = planNames(data, shapes);
  const text = (v: string) => (v.trim() ? v : undefined);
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
    onPatch(s.id, { service: text(service), location: keep ? s.location : undefined });
  }

  return (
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
            <button type="button" className="sp-areahead" aria-expanded={editable ? isOpen : undefined} aria-controls={editable ? bodyId : undefined} onClick={() => onSelect(selected === s.id ? null : s.id)}>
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
                  <select aria-label={`Service of area ${name}`} value={s.service ?? ""} onFocus={onEdit} onChange={(e) => setService(s, e.target.value)}>
                    <option value="">Service</option>
                    {servicesFor(s.service ?? "").map((v) => <option key={v} value={v}>{serviceLabel(v)}</option>)}
                  </select>
                  {named.length > 0 ? (
                    <select aria-label={`Location of area ${name}`} value={chosen || s.location || ""} onFocus={onEdit} onChange={(e) => onPatch(s.id, { location: text(e.target.value) })}>
                      <option value="">Location</option>
                      {named.map((l) => <option key={l} value={l}>{l}</option>)}
                      {chosen === "" && s.location?.trim() && <option value={s.location}>{s.location}</option>}
                    </select>
                  ) : (
                    <>
                      <input list={listId} aria-label={`Location of area ${name}`} placeholder="Name this location, such as Side Yard" maxLength={80} value={s.location ?? ""} disabled={!s.service} onFocus={onEdit} onChange={(e) => onPatch(s.id, { location: text(e.target.value) })} />
                      <datalist id={listId}>{typedFor(s.service ?? "", s.id).map((l) => <option key={l} value={l} />)}</datalist>
                    </>
                  )}
                </div>
                <button type="button" className="linkbtn sp-del" onClick={() => onRemove(s.id)}>Delete area {name}</button>
              </div></div>
            )}
          </div>
        );
      })}
      {others.map((s) => (
        <div key={s.id} className={`sp-row sp-in${selected === s.id ? " on" : ""}`} onClick={() => onSelect(s.id)}>
          <button type="button" className={`sp-key ${s.kind}`} aria-label={`Select ${s.kind === "driveway" ? "driveway" : "property line"}`} />
          <span className="sp-name">{s.kind === "driveway" ? "Driveway" : "Property line"}</span>
        </div>
      ))}
    </div>
  );
}

/** The Site plan tab around an editor: the heading with the save status and Locate again, Upload final design, the Plan / Sheet switch,
 *  Print and the customer link on the Sheet (D-218), and the final designs under the sheet. `children` is the editor's Plan view and is unmounted while the Sheet shows; only
 *  the state the editor keeps above this shell (its drawing, Undo, selection) survives the switch. */
export function PlanShell({
  id,
  data,
  busy,
  onLocate,
  trouble,
  status,
  flush,
  children,
}: {
  id: Id<"opportunities">;
  data: SitePlanData;
  busy: boolean;
  onLocate: () => void;
  trouble: ReactNode;
  status: SaveState;
  flush: () => Promise<void>;
  children: ReactNode;
}) {
  const { toast } = useUI();
  /** The plan to draw on, or the finished plan sheet (D-218). */
  const [mode, setMode] = useState<"plan" | "sheet">("plan");
  const shareLink = useMutation(api.crm.sitePlan.shareLink);
  const resetLink = useMutation(api.crm.sitePlan.resetLink);
  const editable = data.canEdit;
  /** Read only while the Sheet view is open, so drawing does not rebuild the sheet on every save (review of D-218). */
  const sheet = useQuery(api.crm.sitePlan.sheet, mode === "sheet" ? { id } : "skip");
  /** The link to copy by hand when the browser would not copy it. */
  const [manual, setManual] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  function copyLink() {
    setManual(null);
    const url = shareLink({ id }).then((token) => `${location.origin}/plan/${token}`);
    // Safari only copies inside the click itself, so the copy starts now and is handed the link once the server has made it.
    const copied = typeof ClipboardItem !== "undefined" && navigator.clipboard?.write
      ? navigator.clipboard.write([new ClipboardItem({ "text/plain": url.then((u) => new Blob([u], { type: "text/plain" })) })])
      : url.then((u) => navigator.clipboard.writeText(u));
    copied.then(
      () => toast("Link copied"),
      async (e) => {
        try {
          setManual(await url);
        } catch {
          toast(failure(e, "The link could not be copied."));
        }
      },
    );
  }

  return (
    <section className="sp fade-in">
      <header className="sp-head">
        <div>
          <h2>Site plan</h2>
          <p className="muted">{data.address || "No property address"}</p>
        </div>
        {/* The switch sits last, at the right edge, so it never moves when the buttons beside it change. */}
        <div className="sp-head-right">
        {/* One row of actions, kept on one line on a phone (user, 2026-12-14). */}
        <div className="sp-head-actions">
          {mode === "sheet" && (
            <>
              <button type="button" className="btn small" onClick={() => window.print()}>Print</button>
              {editable && <button type="button" className="btn small" onClick={copyLink}>Copy customer link</button>}
              {editable && data.shareToken && <button type="button" className="btn small plain" onClick={() => setResetting(true)}>Reset link</button>}
            </>
          )}
          {editable && mode === "plan" && (
            <>
              <SaveStatus status={status} onRetry={() => void flush()} />
              <button type="button" className="btn small plain" disabled={busy || !data.address} onClick={async () => { await flush(); onLocate(); }}>{busy ? "Locating…" : "Locate again"}</button>
            </>
          )}
          {editable && <UploadDesign id={id} />}
        </div>
        <div className="seg sp-mode" role="group" aria-label="Show">
          <button type="button" className={mode === "plan" ? "on" : ""} aria-pressed={mode === "plan"} onClick={() => setMode("plan")}>Plan</button>
          <button type="button" className={mode === "sheet" ? "on" : ""} aria-pressed={mode === "sheet"} onClick={async () => { await flush(); setMode("sheet"); }}>Sheet</button>
        </div>
        </div>
      </header>
      {trouble}
      {manual && (
        <div className="field sp-manual no-print">
          <label htmlFor="sp-link">Copy this link and send it to the customer</label>
          <input id="sp-link" readOnly value={manual} onFocus={(e) => e.currentTarget.select()} autoFocus />
        </div>
      )}
      {resetting && (
        <ConfirmDelete
          title="Reset the customer link?"
          note="The link already sent stops working. Copy customer link then makes a new one to send."
          confirmLabel="Reset link"
          doneMessage="Customer link reset."
          failMessage="The link could not be reset."
          action={() => resetLink({ id })}
          onClose={() => { setResetting(false); setManual(null); }}
        />
      )}
      {mode === "sheet" ? (
        sheet === undefined ? <SitePlanSheetSkeleton /> : sheet === null ? <p className="muted">No site plan yet.</p> : (
          <div className="sps-print fade-in">
            <SitePlanSheet sheet={sheet} staffNote />
            <DesignList id={id} canEdit={editable} />
          </div>
        )
      ) : children}
    </section>
  );
}

/** Upload final design (D-218, moved to the Site plan header by D-220): the office's own design, a PDF or picture made in their program,
 *  shown to the customer and the crew under the plan sheet. Stored as a project file marked as a design, so it is also on the Files tab as
 *  a plan. Several files may be picked at once. Only for people who can edit (the caller decides). */
export function UploadDesign({ id, className = "btn small" }: { id: Id<"opportunities">; className?: string }) {
  const { toast } = useUI();
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const add = useMutation(api.crm.opportunityPage.addFile);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function pick(list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) {
        const url = await makeUrl({});
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
        if (!res.ok) throw new Error("A file could not be uploaded.");
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        await add({ id, storageId, name: f.name, kind: "plan", design: true, now: clock() });
      }
      toast(list.length === 1 ? "Final design added. It shows under the plan sheet." : `${list.length} files added. They show under the plan sheet.`);
    } catch (e) {
      toast(failure(e, "The file could not be added."));
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }

  return (
    <>
      <input ref={picker} type="file" accept="application/pdf,image/*" multiple hidden onChange={(e) => void pick(e.target.files)} />
      <button type="button" className={className} disabled={busy} title="A PDF or picture of the full design, for bigger jobs" onClick={() => picker.current?.click()}>
        <Icon name="upload" size={16} /> {busy ? "Uploading…" : "Upload design"}
      </button>
    </>
  );
}

/** The final designs under the sheet (or on the empty Site plan tab), each with a remove button for people who can edit. */
export function DesignList({ id, canEdit }: { id: Id<"opportunities">; canEdit: boolean }) {
  const designs = useQuery(api.crm.sitePlan.designs, { id });
  const remove = useMutation(api.crm.opportunityPage.removeFile);
  const [doomed, setDoomed] = useState<DesignFile | null>(null);
  return (
    <>
      <FinalDesigns designs={designs ?? []} onRemove={canEdit ? setDoomed : undefined} />
      {doomed && (
        <ConfirmDelete
          title="Remove final design?"
          note={`${doomed.name} is removed from the project, the customer's site plan page and the work package.`}
          confirmLabel="Remove"
          doneMessage="Final design removed."
          failMessage="The file could not be removed."
          action={() => remove({ fileId: doomed.id })}
          onClose={() => setDoomed(null)}
        />
      )}
    </>
  );
}
