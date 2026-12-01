"use client";

/* One visit on the project's Visit tab (D-133): a container that opens to its date, time and team (read only), its own work areas (each one
   opening on its own, with photos), and its buttons. Until it is completed only the assigned salesperson fills it in (Save and complete visit); then
   Save, and Approve and draft quote for the office and Admins; once approved it is locked for everyone. Earlier saves can be looked at (D-165). Anyone who may only view the project sees the same as plain text. */

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { checkAddOns } from "@/convex/crm/lib/visitAddOns";
import { checkVisit, MAX_AREAS, MAX_PHOTOS, type VisitAreaInput } from "@/convex/crm/lib/visitData";
import { visitTimeState } from "@/convex/crm/lib/visitTime";
import { addOnsFor, grassService, installTypes, productsFor, services } from "@/convex/shared/discovery";
import { quoteDate, quoteDateTime } from "@/lib/format";
import { clock, failure, usePeople } from "@/lib/pipeline";
import { timeText, todayKey } from "@/lib/schedule";
import { Icon } from "./icon";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";
import { ReopenVisitDialog, VisitRescheduleDialog } from "./visit-reschedule";
import { VisitSavesDialog } from "./visit-saves";

export type VisitData = NonNullable<FunctionReturnType<typeof api.crm.opportunityVisit.tab>>;
export type Visit = VisitData["visits"][number];
export type Project = { id: Id<"opportunities">; businessId: Id<"businesses">; clientId: Id<"clients">; title: string; salespersonId: Id<"users"> | null };

type AddOnDraft = { question: string; name: string; quantity: string };
const toAddOnDrafts = (v: Visit): AddOnDraft[] => v.addOns.map((x) => ({ ...x, quantity: String(x.quantity) }));
const asAddOns = (list: AddOnDraft[]) => list.map((x) => ({ question: x.question, name: x.name, quantity: Number(x.quantity) || 0 }));

type Photo = { id: Id<"_storage">; url: string };
type Draft = { id: string; label: string; service: string; installType: string; product: string; length: string; width: string; quantity: string; notes: string; photos: Photo[] };

/** Digits and one decimal point, so a wrong character never lands (D-038). */
const cleanNumber = (s: string) => s.replace(/[^\d.]/g, "").replace(/^(\d*\.?\d*).*$/, "$1");
const toNumber = (s: string): number | null => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
const newId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const text = (n: number | null) => (n === null ? "" : String(n));

const toDrafts = (v: Visit): Draft[] => v.areas.map((a) => ({ ...a, length: text(a.length), width: text(a.width), quantity: text(a.quantity) }));
const asInput = (d: Draft): VisitAreaInput => ({ id: d.id, label: d.label, service: d.service, installType: d.installType, product: d.product, length: toNumber(d.length), width: toNumber(d.width), quantity: toNumber(d.quantity), notes: d.notes, photoIds: d.photos.map((p) => p.id) });
const signature = (areas: Draft[]) => JSON.stringify(areas.map(asInput));

/** The products to pick from for an area. A replacement can use any turf; one already chosen stays listed. */
function productNames(a: Draft): string[] {
  const type = a.service === grassService && a.installType === "Artificial Grass Replacement" ? "Turf Strip" : a.installType;
  const names = productsFor(a.service, type).map((p) => p.name);
  return a.product && !names.includes(a.product) ? [a.product, ...names] : names;
}

/** "Artificial Grass, Budget Friendly · Players Choice". */
const choiceText = (a: Draft) => [a.service ? `${a.service}${a.installType ? `, ${a.installType}` : ""}` : "", a.product].filter(Boolean).join(" · ");

const sizeText = (d: Draft) => [d.length && d.width ? `${d.length} × ${d.width} ft` : "", d.quantity ? `${d.quantity} total` : ""].filter(Boolean).join(" · ") || "No size";

/** "Follow-up visit 1" from "Follow-up visit 1: Artificial Grass"; a title written some other way is shown as it is. */
export const visitName = (v: Visit, project: string) => v.name ?? (v.type === "consultation" ? "Consultation" : v.title.endsWith(`: ${project}`) ? v.title.slice(0, -(project.length + 2)) : v.title);

function stateOf(v: Visit, now: number): { label: string; cls: string } {
  if (v.approvedAt !== null) return { label: "Approved", cls: "done" };
  if (v.completedAt !== null && v.status !== "lost") return { label: "Awaiting approval", cls: "wait" };
  if (v.status === "completed") return { label: "Completed", cls: "done" };
  if (v.status === "lost") return { label: "Lost", cls: "off" };
  if (v.end < now) return { label: "Overdue", cls: "late" };
  return v.status === "confirmed" ? { label: "Confirmed", cls: "done" } : { label: "Upcoming", cls: "next" };
}

const timeLine = (v: Visit) => (v.offline ? "Done offline" : v.anytime ? "Anytime" : `${timeText(v.start)} – ${timeText(v.end)}`);

export function VisitCard({ project, visit, data, team, open, onToggle }: {
  project: Project;
  visit: Visit;
  data: VisitData;
  /** The names of the people going, ready to show. */
  team: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { toast } = useUI();
  const { can } = useStaff();
  const save = useMutation(api.crm.opportunityVisit.saveSheet);
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const [areas, setAreas] = useState<Draft[]>(() => toDrafts(visit));
  // What the server last sent. When it changes (a save, or an earlier visit this one follows) and nothing here was edited, take it.
  const server = signature(toDrafts(visit));
  const [seen, setSeen] = useState(server);
  if (seen !== server) {
    setSeen(server);
    if (signature(areas) === seen) setAreas(toDrafts(visit));
  }
  const [addOns, setAddOns] = useState<AddOnDraft[]>(() => toAddOnDrafts(visit));
  const serverAddOns = JSON.stringify(asAddOns(toAddOnDrafts(visit)));
  const [seenAddOns, setSeenAddOns] = useState(serverAddOns);
  if (seenAddOns !== serverAddOns) {
    setSeenAddOns(serverAddOns);
    if (JSON.stringify(asAddOns(addOns)) === seenAddOns) setAddOns(toAddOnDrafts(visit));
  }
  const people = usePeople(project.businessId);
  const [timing, setTiming] = useState<null | "reschedule" | "reopen">(null);
  const rename = useMutation(api.crm.opportunityVisit.rename);
  /** The name being typed; null while it is not being renamed. */
  const [newName, setNewName] = useState<string | null>(null);
  const [badName, setBadName] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "approve" | "photo">("");
  const [now] = useState(() => Date.now());
  const pickers = useRef<Record<string, HTMLInputElement | null>>({});
  // Each work area opens and closes on its own (client, 2026-11-25). They start closed; a new one starts open.
  const [openAreas, setOpenAreas] = useState<Set<string>>(() => new Set());
  const toggleArea = (areaId: string) => setOpenAreas((o) => { const n = new Set(o); if (n.has(areaId)) n.delete(areaId); else n.add(areaId); return n; });
  const set = (areaId: string, patch: Partial<Draft>) => setAreas((all) => all.map((a) => (a.id === areaId ? { ...a, ...patch } : a)));

  const name = visitName(visit, project.title);
  const state = stateOf(visit, now);
  const lost = visit.status === "lost";
  // Date and time are locked once the visit is done (user, 2026-11-30).
  const locked = visitTimeState(visit, now) === "done";
  const editable = visit.canSave;
  const approved = visit.approvedAt !== null;
  const completed = visit.completedAt !== null;
  const [history, setHistory] = useState(false);
  const problem = checkVisit({ notes: "", areas: areas.map(asInput) }) ?? checkAddOns(asAddOns(addOns));
  // What can be added: the add-ons the price list has for the services and installation types on this visit's work areas.
  const offered = areas.flatMap((a) => addOnsFor(a.service, a.installType).map((n) => ({ question: `${a.service} add-on`, name: n })))
    .filter((o, i, all) => all.findIndex((x) => x.name === o.name && x.question === o.question) === i && !addOns.some((x) => x.name === o.name));
  const anyOnOffer = areas.some((a) => addOnsFor(a.service, a.installType).length > 0);
  const bodyId = `vt-body-${visit.id}`;

  async function addPhotos(areaId: string, list: FileList | null) {
    if (!list || list.length === 0) return;
    const current = areas.find((a) => a.id === areaId);
    if (!current) return;
    if (current.photos.length + list.length > MAX_PHOTOS) { setError(`A work area can have up to ${MAX_PHOTOS} photos.`); return; }
    setBusy("photo");
    setError("");
    try {
      const added: Photo[] = [];
      for (const f of Array.from(list)) {
        if (!f.type.startsWith("image/")) throw new Error("A photo has to be an image.");
        const url = await makeUrl({});
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": f.type }, body: f });
        if (!res.ok) throw new Error("A photo could not be uploaded.");
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        added.push({ id: storageId, url: URL.createObjectURL(f) });
      }
      setAreas((all) => all.map((a) => (a.id === areaId ? { ...a, photos: [...a.photos, ...added] } : a)));
    } catch (e) {
      setError(failure(e, e instanceof Error ? e.message : "A photo could not be added."));
    } finally {
      setBusy("");
      const input = pickers.current[areaId];
      if (input) input.value = "";
    }
  }

  async function submit(action: "save" | "approve") {
    setAttempted(true);
    if (problem) {
      setError(problem);
      // Open every area with something to fix, so the red field can be seen.
      const bad = areas.filter((a) => a.label.trim() === "" || (a.length.trim() === "") !== (a.width.trim() === "") || checkVisit({ notes: "", areas: [asInput(a)] }) !== null).map((a) => a.id);
      if (bad.length) setOpenAreas((o) => new Set([...o, ...bad]));
      if (checkAddOns(asAddOns(addOns))) setOpenAreas((o) => new Set([...o, "__addons"]));
      return;
    }
    setBusy(action);
    setError("");
    try {
      const quote = await save({ id: project.id, eventId: visit.id, areas: areas.map(asInput), addOns: asAddOns(addOns), approve: action === "approve", now: clock() });
      // The quote is made without leaving the visit (user, 2026-11-28); the message says what happened to it.
      if (quote) {
        const n = `Quote #${quote.number}`;
        toast(
          quote.approved ? `${n} ${quote.existing ? "approved" : "created and approved"}: this project is already won.`
          : quote.existing ? `${n} updated from this visit.`
          : quote.missing ? `${n} created with no lines: ${quote.missing}`
          : `${n} created from the visit. It is on the Quotes tab.`,
        );
      } else toast(completed ? `${name} saved.` : `${name} completed. It is now waiting for the office to approve it.`);
      setBusy("");
    } catch (err) {
      setError(failure(err, "The visit could not be saved. Try again."));
      setBusy("");
    }
  }

  async function submitName(e: FormEvent) {
    e.preventDefault();
    if (newName === null) return;
    if (!newName.trim()) { setBadName(true); return; }
    try {
      await rename({ id: project.id, eventId: visit.id, name: newName });
      setNewName(null);
      toast("Visit renamed.");
    } catch (err) {
      toast(failure(err, "The visit could not be renamed."));
    }
  }

  const addArea = () => {
    const nid = newId();
    setAreas((all) => [...all, { id: nid, label: "", service: "", installType: "", product: "", length: "", width: "", quantity: "", notes: "", photos: [] }]);
    setOpenAreas((o) => new Set([...o, nid]));
  };

  return (
    <section className={`card vt-visit${open ? " open" : ""}`} aria-label={name}>
      <div className="vt-visithead">
        <div className="vt-visittitle">
          <div className="vt-nameline">
            <h2 className="vt-h">
              {/* Stretched over the whole header, so a click anywhere on it opens the visit. */}
              <button type="button" className="vt-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>{name}</button>
            </h2>
            {data.canEdit && !approved && (
              <button type="button" className="icon-btn vt-rename" aria-label={`Rename ${name}`} onClick={() => { setBadName(false); setNewName(name); if (!open) onToggle(); }}>
                <Icon name="pencil" size={18} />
              </button>
            )}
          </div>
          <small>{[quoteDate(visit.start), timeLine(visit), `${areas.length} work area${areas.length === 1 ? "" : "s"}`].join(" · ")}</small>
        </div>
        <span className={`vt-state ${state.cls}`}>{state.label}</span>
        <Icon name="chevdown" size={20} className="vz-chev vt-chev" />
      </div>
      <div className="vt-visitbody" id={bodyId}>
        <div className="vt-visitinner">
          {approved && (
            <p className="vt-banner locked" role="status">Approved by {visit.approvedByName} on {quoteDateTime(visit.approvedAt!)}. This visit is locked for everyone: its worksheet, name and time cannot be changed. For any change, book a follow-up visit with the + below.{visit.quote && <> <Link href={`/quotes/${visit.quote.id}`}>Open quote #{visit.quote.number}</Link></>}</p>
          )}
          {!approved && completed && !lost && (
            <p className="vt-banner" role="status">Completed{visit.completedByName ? ` by ${visit.completedByName}` : ""} on {quoteDate(visit.completedAt!)}. Waiting for the office to approve it.{editable ? " Changes can still be saved until then." : ""}</p>
          )}
          {!completed && !lost && !editable && data.canEdit && (
            <p className="vt-banner" role="status">Only the assigned salesperson can fill in this visit until it is completed.</p>
          )}
          {data.canEdit && !approved && newName !== null && (
            <form className={`vt-renameform field${badName ? " bad" : ""}`} onSubmit={(e) => void submitName(e)} noValidate>
              <label htmlFor={`vt-name-${visit.id}`}>Visit name</label>
              <div>
                <input id={`vt-name-${visit.id}`} autoFocus maxLength={60} value={newName} aria-invalid={badName} onChange={(e) => { setNewName(e.target.value); setBadName(false); }} onKeyDown={(e) => { if (e.key === "Escape") setNewName(null); }} />
                <button type="submit" className="btn primary">Save name</button>
                <button type="button" className="btn" onClick={() => setNewName(null)}>Cancel</button>
              </div>
              <span className="err">Give the visit a name.</span>
            </form>
          )}
          <div className="vt-meet">
            <dl className="vt-facts">
              <div><dt>Date</dt><dd>{quoteDate(visit.start)}</dd></div>
              <div><dt>Time</dt><dd>{timeLine(visit)}</dd></div>
              <div><dt>Team</dt><dd>{team || "Unassigned"}</dd></div>
              {visit.bookingNotes && <div className="wide"><dt>Notes</dt><dd className="op-text">{visit.bookingNotes}</dd></div>}
            </dl>
            {data.canBook && !lost && !approved && (locked ? (
              <p className="vt-lock">Date and time are locked: this visit is done. <button type="button" className="linkbtn" onClick={() => setTiming("reopen")}>Reopen visit</button></p>
            ) : (
              <button type="button" className="btn vt-move" disabled={!people} onClick={() => setTiming("reschedule")}><Icon name="calendar" size={16} /> Reschedule</button>
            ))}
            {can("schedule") && <Link className="vt-open" href={`/schedule?view=day&date=${todayKey(visit.start)}&open=${encodeURIComponent(`${visit.id}:0`)}`}>Open on the Schedule</Link>}
          </div>

          {areas.length === 0 && <p className="muted vt-none">No work areas yet. Add one for each part of the property being worked on.</p>}
          {areas.map((a, i) => {
            const label = a.label.trim() || `Work area ${i + 1}`;
            if (!editable) {
              return (
                <div key={a.id} className="op-area">
                  <h3>{label}{a.service ? <small className="op-sub"> · {choiceText(a)}</small> : null}</h3>
                  <div className="muted">{sizeText(a)}</div>
                  {a.notes && <p className="op-text">{a.notes}</p>}
                  {a.photos.length > 0 && <div className="op-photos">{a.photos.map((p, j) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><Image src={p.url} alt={`${label} photo ${j + 1}`} width={280} height={210} unoptimized /></a>)}</div>}
                </div>
              );
            }
            const types = installTypes[a.service] ?? [];
            const badLabel = attempted && a.label.trim() === "";
            const badPair = attempted && (a.length.trim() === "") !== (a.width.trim() === "");
            const areaId = `${visit.id}-${a.id}`;
            return (
              <div key={a.id} className={`vz-area${openAreas.has(a.id) ? " open" : ""}`}>
                <button type="button" className="vz-areahead" aria-expanded={openAreas.has(a.id)} aria-controls={`vz-body-${areaId}`} onClick={() => toggleArea(a.id)}>
                  <span className="vz-areatitle">
                    <b>{label}</b>
                    <small>{[choiceText(a), sizeText(a), a.photos.length ? `${a.photos.length} photo${a.photos.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</small>
                  </span>
                  <Icon name="chevdown" size={20} className="vz-chev" />
                </button>
                <div className="vz-areabody" id={`vz-body-${areaId}`}>
                  <div className="vz-areainner">
                    <div className={`vz-row${badLabel ? " bad" : ""}`}>
                      <label className="vz-field grow">
                        <span>Name</span>
                        <input value={a.label} maxLength={80} placeholder={`Work area ${i + 1}, such as Front lawn`} aria-invalid={badLabel} onChange={(e) => set(a.id, { label: e.target.value })} />
                      </label>
                      <button type="button" className="btn plain small" aria-label={`Remove ${label}`} onClick={() => setAreas((all) => all.filter((x) => x.id !== a.id))}>Remove</button>
                    </div>
                    {badLabel && <div className="vz-err" role="alert">Give this work area a name.</div>}
                    <div className="vz-row">
                      <label className="vz-field grow">
                        <span>Service</span>
                        <select value={a.service} onChange={(e) => set(a.id, { service: e.target.value, installType: "", product: "" })}>
                          <option value="">Not chosen</option>
                          {services.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </label>
                      {types.length > 0 && (
                        <label className="vz-field grow">
                          <span>Installation type</span>
                          <select value={a.installType} onChange={(e) => set(a.id, { installType: e.target.value, product: "" })}>
                            <option value="">Not chosen</option>
                            {types.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </label>
                      )}
                      {productNames(a).length > 0 && (
                        <label className="vz-field grow">
                          <span>Product</span>
                          <select value={a.product} onChange={(e) => set(a.id, { product: e.target.value })}>
                            <option value="">Not chosen</option>
                            {productNames(a).map((n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className={`vz-row${badPair ? " bad" : ""}`}>
                      <label className="vz-field"><span>Length (ft)</span><input inputMode="decimal" value={a.length} aria-invalid={badPair} onChange={(e) => set(a.id, { length: cleanNumber(e.target.value) })} /></label>
                      <label className="vz-field"><span>Width (ft)</span><input inputMode="decimal" value={a.width} aria-invalid={badPair} onChange={(e) => set(a.id, { width: cleanNumber(e.target.value) })} /></label>
                      <label className="vz-field"><span>Or total</span><input inputMode="decimal" value={a.quantity} placeholder="sq ft or count" onChange={(e) => set(a.id, { quantity: cleanNumber(e.target.value) })} /></label>
                    </div>
                    {badPair && <div className="vz-err" role="alert">Enter both length and width, or neither.</div>}
                    <label className="vz-field">
                      <span>Notes</span>
                      <textarea rows={2} value={a.notes} maxLength={2000} onChange={(e) => set(a.id, { notes: e.target.value })} />
                    </label>
                    <div className="vz-photos">
                      {a.photos.map((p, j) => (
                        <span key={p.id} className="vz-photo">
                          <Image src={p.url} alt={`${label} photo ${j + 1}`} width={120} height={90} unoptimized />
                          <button type="button" aria-label="Remove this photo" onClick={() => set(a.id, { photos: a.photos.filter((x) => x.id !== p.id) })}><Icon name="x" size={14} /></button>
                        </span>
                      ))}
                      <button type="button" className="vz-add" disabled={busy !== "" || a.photos.length >= MAX_PHOTOS} onClick={() => pickers.current[a.id]?.click()}>
                        <Icon name="image" size={22} /><span>{busy === "photo" ? "Uploading…" : "Add photos"}</span>
                      </button>
                      <input ref={(el) => { pickers.current[a.id] = el; }} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(a.id, e.target.files)} />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {editable && (
            <button type="button" className="linkbtn vt-addarea" disabled={areas.length >= MAX_AREAS || busy !== ""} onClick={addArea}>
              <Icon name="plus" size={16} /> Add work area
            </button>
          )}

          {(addOns.length > 0 || (editable && offered.length > 0)) && (
            <div className={`vz-area${openAreas.has("__addons") ? " open" : ""}`}>
              <button type="button" className="vz-areahead" aria-expanded={openAreas.has("__addons")} aria-controls={`vz-addons-${visit.id}`} onClick={() => toggleArea("__addons")}>
                <span className="vz-areatitle"><b>Add-ons</b><small>{addOns.length === 0 ? "None" : addOns.map((x) => `${x.name} × ${x.quantity || "?"}`).join(", ")}</small></span>
                <Icon name="chevdown" size={20} className="vz-chev" />
              </button>
              <div className="vz-areabody" id={`vz-addons-${visit.id}`}>
                <div className="vz-areainner">
                  {!editable ? (
                    <ul className="vz-addonlist">{addOns.map((x) => <li key={`${x.question}${x.name}`}>{x.name} × {x.quantity}</li>)}</ul>
                  ) : (
                    <>
                      {addOns.map((x, i) => {
                        const badQty = attempted && !(Number(x.quantity) > 0);
                        return (
                          <div key={`${x.question}${x.name}`}>
                            <div className={`vz-row${badQty ? " bad" : ""}`}>
                              <span className="vz-addonname">{x.name}</span>
                              <label className="vz-field"><span>Quantity</span><input inputMode="decimal" aria-label={`Quantity of ${x.name}`} aria-invalid={badQty} value={x.quantity} onChange={(e) => { const quantity = cleanNumber(e.target.value); setAddOns((all) => all.map((y, j) => (j === i ? { ...y, quantity } : y))); }} /></label>
                              <button type="button" className="btn plain small" aria-label={`Remove ${x.name}`} onClick={() => setAddOns((all) => all.filter((_, j) => j !== i))}>Remove</button>
                            </div>
                            {badQty && <div className="vz-err" role="alert">Enter a quantity above zero.</div>}
                          </div>
                        );
                      })}
                      {offered.length > 0 ? (
                        <label className="vz-field">
                          <span>Add an add-on</span>
                          <select value="" onChange={(e) => { const o = offered[Number(e.target.value)]; if (o) setAddOns((all) => [...all, { ...o, quantity: "1" }]); }}>
                            <option value="">Choose…</option>
                            {offered.map((o, i) => <option key={`${o.question}${o.name}`} value={i}>{o.name}</option>)}
                          </select>
                        </label>
                      ) : !anyOnOffer && <p className="muted">Choose a service and installation type on a work area to see its add-ons.</p>}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && <div className="form-error" role="alert">{error}</div>}
          {(editable || visit.canApprove || visit.saveCount > 0) && (
            <div className="vt-actions">
              {visit.saveCount > 0 && <button type="button" className="linkbtn vt-history" onClick={() => setHistory(true)}><Icon name="history" size={16} /> Previous saves ({visit.saveCount})</button>}
              {editable && (
                <button type="button" className={completed ? "btn plain" : "btn primary"} disabled={busy !== ""} onClick={() => void submit("save")}>
                  {busy === "save" ? "Saving…" : completed ? "Save" : "Save and complete visit"}
                </button>
              )}
              {visit.canApprove && (
                <button type="button" className="btn primary" disabled={busy !== ""} onClick={() => void submit("approve")}>
                  <Icon name="quote" size={18} /> {busy === "approve" ? "Approving…" : "Approve and draft quote"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {timing === "reschedule" && people && <VisitRescheduleDialog visit={{ ...visit, name, opportunityId: project.id }} people={people} onClose={() => setTiming(null)} />}
      {timing === "reopen" && <ReopenVisitDialog id={visit.id} onClose={() => setTiming(null)} />}
      {history && <VisitSavesDialog projectId={project.id} eventId={visit.id} name={name} onClose={() => setHistory(false)} />}
    </section>
  );
}
