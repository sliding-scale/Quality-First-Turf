"use client";

/* One visit on the project's Visit tab (D-133): a container that opens to its date, time and team (read only), its own work areas (each one
   opening on its own, with photos), and its buttons. Until it is completed only the assigned salesperson fills it in (Save and complete visit); then
   Save, and Approve and draft quote for the office and Admins; once approved it is locked for everyone. Earlier saves can be looked at (D-165). Anyone who may only view the project sees the same as plain text. */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { checkAddOns } from "@/convex/crm/lib/visitAddOns";
import { checkVisit, MAX_PHOTOS } from "@/convex/crm/lib/visitData";
import { visitTimeState } from "@/convex/crm/lib/visitTime";
import { addOnsFor } from "@/convex/shared/discovery";
import { quoteDate, quoteDateTime } from "@/lib/format";
import { clock, failure, usePeople } from "@/lib/pipeline";
import { timeText, todayKey } from "@/lib/schedule";
import { AiPictureDialog, type AiPic } from "./ai-picture-dialog";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";
import { ReopenVisitDialog, VisitRescheduleDialog } from "./visit-reschedule";
import { VisitSavesDialog } from "./visit-saves";
import { asInput, badSection, cleanNumber, fieldId, toDrafts as draftsOf, VisitServices, type Draft, type Photo } from "./visit-services";
import { withTimeout, type Upload } from "@/lib/visit-drafts";
import { draftKey, fillPhotoUrls, mergeNewPhotos, missingPhotoIds, packDraft, restoreDecision, visitBase, type AddOnDraft, type DraftState } from "@/lib/visit-draft-store";
import { readItem, removeItem, writeItem } from "@/lib/store";
import { siteAnswersFor, type SiteAnswer } from "@/convex/crm/lib/siteServices";
import { AddServiceFlow, type AddedServices } from "./intake/add-service-flow";

export type VisitData = NonNullable<FunctionReturnType<typeof api.crm.opportunityVisit.tab>>;
export type Visit = VisitData["visits"][number];
export type Project = { id: Id<"opportunities">; businessId: Id<"businesses">; clientId: Id<"clients">; title: string; salespersonId: Id<"users"> | null };

const toAddOnDrafts = (v: Visit): AddOnDraft[] => v.addOns.map((x) => ({ ...x, quantity: String(x.quantity) }));
const asAddOns = (list: AddOnDraft[]) => list.map((x) => ({ question: x.question, name: x.name, quantity: Number(x.quantity) || 0 }));

const toDrafts = (v: Visit): Draft[] => draftsOf(v.areas);
const signature = (areas: Draft[]) => JSON.stringify(areas.map(asInput));
/** Everything a save sends, to tell whether the worksheet has unsaved edits. */
const sheetSignature = (s: DraftState) => JSON.stringify([s.areas.map(asInput), asAddOns(s.addOns), siteAnswersFor(s.siteAnswers, s.areas)]);
const savedState = (v: Visit): DraftState => ({ areas: toDrafts(v), addOns: toAddOnDrafts(v), siteAnswers: v.siteAnswers });

/** What to do with the edits kept in the browser for this visit (after a reload): restore them, with photos whose addresses are known from
 *  the saved visit filled in, or drop them because someone saved since. */
function startOf(v: Visit, key: string) {
  const d = v.canSave ? restoreDecision(readItem(key), visitBase(v)) : { kind: "none" as const };
  if (d.kind !== "restore") return { kind: d.kind, state: null };
  const known = new Map<string, string | null>(savedState(v).areas.flatMap((a) => [...a.photos, ...a.sections.flatMap((s) => s.photos)]).map((x) => [x.id, x.url]));
  return { kind: d.kind, state: { ...d.state, areas: fillPhotoUrls(d.state.areas, known) } };
}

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

/** "2 services" on the visit's header. */
const serviceCount = (areas: Draft[]) => { const n = new Set(areas.map((a) => a.service)).size; return `${n} service${n === 1 ? "" : "s"}`; };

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
  const addToVisit = useMutation(api.crm.opportunityVisit.addPhotos);
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  // Edits kept in the browser (follows D-225): restored when the visit opens if nobody saved it since. Photos uploaded but not saved get
  // their addresses from the server first, so the worksheet takes them once those are back.
  const key = draftKey(project.id, visit.id);
  const [start] = useState(() => startOf(visit, key));
  const [waiting, setWaiting] = useState<Draft[] | null>(() => (start.state && missingPhotoIds(start.state.areas, new Map()).length ? start.state.areas : null));
  const waitingIds = waiting ? missingPhotoIds(waiting, new Map()) : [];
  const urls = useQuery(api.crm.opportunityVisit.photoUrls, waiting ? { id: project.id, ids: waitingIds.slice(0, 40) } : "skip");
  const [areas, setAreas] = useState<Draft[]>(() => (start.state && !waiting ? start.state.areas : toDrafts(visit)));
  if (waiting && urls) {
    // A photo whose address did not come back (gone, or past the first 40) is left out rather than shown broken.
    const map = new Map<string, string | null>(waitingIds.map((pid) => [pid, null]));
    for (const u of urls) map.set(u.id, u.url);
    setWaiting(null);
    setAreas(fillPhotoUrls(waiting, map));
  }
  // What the server last sent. When it changes (a save, or an earlier visit this one follows) and nothing here was edited, take it.
  const server = signature(toDrafts(visit));
  const [seen, setSeen] = useState(server);
  const [seenAreas, setSeenAreas] = useState(() => toDrafts(visit));
  if (seen !== server) {
    const next = toDrafts(visit);
    setSeen(server);
    setSeenAreas(next);
    if (signature(areas) === seen) setAreas(next);
    // With unsaved edits, photos added straight to the saved visit (D-226) join them, so a later Save does not drop them.
    else setAreas((all) => mergeNewPhotos(all, seenAreas, next));
  }
  const [addOns, setAddOns] = useState<AddOnDraft[]>(() => start.state?.addOns ?? toAddOnDrafts(visit));
  const serverAddOns = JSON.stringify(asAddOns(toAddOnDrafts(visit)));
  const [seenAddOns, setSeenAddOns] = useState(serverAddOns);
  if (seenAddOns !== serverAddOns) {
    setSeenAddOns(serverAddOns);
    if (JSON.stringify(asAddOns(addOns)) === seenAddOns) setAddOns(toAddOnDrafts(visit));
  }
  // The customer form's answers for services added on site (D-181), kept with the visit and sent with its save.
  const [siteAnswers, setSiteAnswers] = useState<SiteAnswer[]>(() => start.state?.siteAnswers ?? visit.siteAnswers);
  const serverAnswers = JSON.stringify(visit.siteAnswers);
  const [seenAnswers, setSeenAnswers] = useState(serverAnswers);
  if (seenAnswers !== serverAnswers) {
    setSeenAnswers(serverAnswers);
    if (JSON.stringify(siteAnswers) === seenAnswers) setSiteAnswers(visit.siteAnswers);
  }
  // Unsaved: different from the saved visit and from what this screen last saved (the server may show a saved visit a little differently).
  const current = sheetSignature({ areas, addOns, siteAnswers });
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const dirty = waiting !== null || (current !== sheetSignature(savedState(visit)) && current !== lastSaved);
  // The saved visit the edits were made on; it follows the server while nothing is unsaved.
  const [draftBase, setDraftBase] = useState(() => visitBase(visit));
  if (!dirty && draftBase !== visitBase(visit)) setDraftBase(visitBase(visit));
  const [restoredNote, setRestoredNote] = useState(start.kind === "restore");
  const packed = waiting ? null : dirty && visit.canSave ? packDraft({ areas, addOns, siteAnswers }, draftBase) : null;
  // Kept 500 ms after the last change, and at once when the page is left; removed when nothing is unsaved.
  const keep = useRef({ key, packed, waiting: waiting !== null });
  useEffect(() => {
    keep.current = { key, packed, waiting: waiting !== null };
    if (waiting) return;
    const t = window.setTimeout(() => { if (packed) writeItem(key, packed); else removeItem(key); }, 500);
    return () => window.clearTimeout(t);
  }, [key, packed, waiting]);
  useEffect(() => {
    const flush = () => { const k = keep.current; if (k.waiting) return; if (k.packed) writeItem(k.key, k.packed); else removeItem(k.key); };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);
  const staleTold = useRef(false);
  useEffect(() => {
    if (start.kind !== "stale" || staleTold.current) return;
    staleTold.current = true;
    removeItem(key);
    toast(`Your unsaved changes to ${visitName(visit, project.title)} were replaced by a newer save.`);
  });
  function discardDraft() {
    const saved = savedState(visit);
    setWaiting(null);
    setAreas(saved.areas);
    setAddOns(saved.addOns);
    setSiteAnswers(saved.siteAnswers);
    setRestoredNote(false);
    setAttempted(false);
    removeItem(key);
  }
  const [addingService, setAddingService] = useState(false);
  const people = usePeople(project.businessId);
  const [timing, setTiming] = useState<null | "reschedule" | "reopen">(null);
  const rename = useMutation(api.crm.opportunityVisit.rename);
  /** The name being typed; null while it is not being renamed. */
  const [newName, setNewName] = useState<string | null>(null);
  const [badName, setBadName] = useState(false);
  const [attempted, setAttempted] = useState(false);
  /** The photo upload under way, or the one that failed; shown beside its own photos. */
  const [upload, setUpload] = useState<Upload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "approve" | "photo">("");
  const [now] = useState(() => Date.now());
  // Each work area opens and closes on its own (client, 2026-11-25). They start closed; a new one starts open.
  const [openAreas, setOpenAreas] = useState<Set<string>>(() => new Set());
  const toggleArea = (areaId: string) => setOpenAreas((o) => { const n = new Set(o); if (n.has(areaId)) n.delete(areaId); else n.add(areaId); return n; });

  const name = visitName(visit, project.title);
  const state = stateOf(visit, now);
  const lost = visit.status === "lost";
  // Date and time are locked once the visit is done (user, 2026-11-30).
  const locked = visitTimeState(visit, now) === "done";
  const editable = visit.canSave;
  const approved = visit.approvedAt !== null;
  const completed = visit.completedAt !== null;
  const [history, setHistory] = useState(false);
  // AI pictures (D-221): "Generate with AI" on a photo strip, and deleting one from the strip.
  const removeAi = useMutation(api.crm.aiPictures.remove);
  const [grassFor, setGrassFor] = useState<{ areaId: string; sectionId: string | null; label: string; product: string; pictureId: string | null } | null>(null);
  const [deletingAi, setDeletingAi] = useState<AiPic | null>(null);
  /** The saved location or area: AI pictures and the photos that can be used come from the server, not from unsaved edits. */
  const savedOf = (areaId: string, sectionId: string | null) => {
    const a = visit.areas.find((x) => x.id === areaId);
    if (!a) return { photos: [], pictures: [] as AiPic[] };
    if (sectionId === null) return { photos: a.photos, pictures: a.aiPictures };
    const s = a.sections.find((x) => x.id === sectionId);
    return { photos: s?.photos ?? [], pictures: s?.aiPictures ?? [] };
  };
  const problem = checkVisit({ notes: "", areas: areas.map(asInput) }) ?? checkAddOns(asAddOns(addOns));
  // What can be added: the add-ons the price list has for the services and installation types on this visit's work areas.
  const offered = areas.flatMap((a) => addOnsFor(a.service, a.installType).map((n) => ({ question: `${a.service} add-on`, name: n })))
    .filter((o, i, all) => all.findIndex((x) => x.name === o.name && x.question === o.question) === i && !addOns.some((x) => x.name === o.name));
  const anyOnOffer = areas.some((a) => addOnsFor(a.service, a.installType).length > 0);
  const bodyId = `vt-body-${visit.id}`;

  /** Uploads photos to a location (`sectionId` null) or to one of its areas A, B, C. `direct`: added to the saved visit at once (D-226),
   *  for someone who may add photos where the worksheet is read-only (an approved visit, or a role that only views); otherwise they join
   *  the worksheet's unsaved edits until Save. */
  async function addPhotos(areaId: string, sectionId: string | null, list: File[], direct = false) {
    const current = areas.find((a) => a.id === areaId);
    const target = sectionId === null ? current : current?.sections.find((x) => x.id === sectionId);
    if (!current || !target) return;
    const key = `${areaId}:${sectionId ?? ""}`;
    const fail = (message: string) => setUpload({ key, busy: false, error: message });
    if (target.photos.length + list.length > MAX_PHOTOS) { fail(`${sectionId === null ? "A location" : "An area"} can have up to ${MAX_PHOTOS} photos.`); return; }
    setBusy("photo");
    setUpload({ key, busy: true, error: "" });
    const offline = "The photo could not be sent. Check your connection and try again.";
    try {
      const added: Photo[] = [];
      for (const f of list) {
        if (!f.type.startsWith("image/")) throw new Error("A photo has to be an image.");
        const url = await withTimeout(makeUrl({}), 20_000, offline);
        const res = await withTimeout(fetch(url, { method: "POST", headers: { "Content-Type": f.type }, body: f }), 90_000, offline).catch(() => { throw new Error(offline); });
        if (!res.ok) throw new Error("A photo could not be uploaded.");
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        added.push({ id: storageId, url: URL.createObjectURL(f) });
      }
      if (direct) {
        await withTimeout(addToVisit({ id: project.id, eventId: visit.id, areaId, ...(sectionId !== null ? { sectionId } : {}), photoIds: added.map((x) => x.id), now: clock() }), 30_000, offline);
        toast(`${added.length === 1 ? "Photo" : `${added.length} photos`} added to ${name}.`);
      } else {
        setAreas((all) => all.map((a) => {
          if (a.id !== areaId) return a;
          if (sectionId === null) return { ...a, photos: [...a.photos, ...added] };
          return { ...a, sections: a.sections.map((x) => (x.id === sectionId ? { ...x, photos: [...x.photos, ...added] } : x)) };
        }));
      }
      setUpload(null);
    } catch (e) {
      fail(failure(e, e instanceof Error ? e.message : "A photo could not be added."));
    } finally {
      setBusy("");
    }
  }

  /** The services picked on the customer form's pages join the worksheet as locations, with their add-ons and answers (D-181). Saving the
   *  visit keeps them. */
  function addServices(added: AddedServices) {
    const drafts = draftsOf(added.areas.map((a) => ({ ...a, product: a.product ?? "", photos: [], sections: (a.sections ?? []).map((x) => ({ ...x, photos: [] })) })));
    setAreas((all) => [...all, ...drafts]);
    setAddOns((all) => [...all, ...added.addOns.filter((x) => !all.some((y) => y.question === x.question && y.name === x.name)).map((x) => ({ ...x, quantity: String(x.quantity) }))]);
    setSiteAnswers((all) => [...all.filter((a) => !added.services.includes(a.service)), ...added.answers]);
    setOpenAreas((o) => new Set([...o, ...added.services.map((sv) => `svc:${sv}`), ...(added.addOns.length ? ["__addons"] : [])]));
    setAddingService(false);
    toast(`${added.services.length === 1 ? "Service" : "Services"} added. Measure the areas, add photos and save the visit.`);
  }

  async function submit(action: "save" | "approve") {
    setAttempted(true);
    if (problem) {
      // The message follows the worksheet: it changes or goes as soon as the fields are fixed (D-035).
      setError("");
      // Open every service with something to fix, so the red field can be seen, and put the cursor in the first one (D-035).
      const bad = areas.filter((a) => a.label.trim() === "" || a.sections.some((x) => badSection(a, x)) || checkVisit({ notes: "", areas: [asInput(a)] }) !== null);
      if (bad.length) setOpenAreas((o) => new Set([...o, ...bad.flatMap((a) => [`svc:${a.service}`, a.id])]));
      if (checkAddOns(asAddOns(addOns))) setOpenAreas((o) => new Set([...o, "__addons"]));
      const first = bad[0];
      if (first) {
        const section = first.label.trim() === "" ? undefined : first.sections.find((x) => badSection(first, x));
        // The first red field of this visit, by its own id, so the cursor never lands in another visit's card.
        const ids = section ? ["length", "width", "size"].map((f) => fieldId(visit.id, first.id, section.id, f)) : [fieldId(visit.id, first.id, "", "label")];
        window.setTimeout(() => {
          const el = ids.map((i) => document.getElementById(i)).find((e) => e?.getAttribute("aria-invalid") === "true") ?? document.getElementById(ids[0]);
          el?.focus();
        }, 260);
      }
      return;
    }
    setBusy(action);
    setError("");
    try {
      const sent = sheetSignature({ areas, addOns, siteAnswers });
      const quote = await save({ id: project.id, eventId: visit.id, areas: areas.map(asInput), addOns: asAddOns(addOns), siteAnswers: siteAnswersFor(siteAnswers, areas), approve: action === "approve", now: clock() });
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
      setLastSaved(sent);
      setRestoredNote(false);
      removeItem(key);
      setAttempted(false);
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
          <small>{[quoteDate(visit.start), timeLine(visit), serviceCount(areas), restoredNote && dirty ? "Unsaved changes" : ""].filter(Boolean).join(" · ")}</small>
        </div>
        <span className={`vt-state ${state.cls}`}>{state.label}</span>
        <Icon name="chevdown" size={20} className="vz-chev vt-chev" />
      </div>
      <div className="vt-visitbody" id={bodyId}>
        <div className="vt-visitinner">
          {restoredNote && dirty && editable && (
            <p className="vt-banner" role="status">Unsaved changes restored. <button type="button" className="linkbtn" onClick={discardDraft}>Discard</button></p>
          )}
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

          <VisitServices
            visitId={visit.id}
            drafts={areas}
            editable={editable}
            canAddService={visit.canAddService}
            removedServices={visit.removedServices}
            attempted={attempted}
            busy={busy !== ""}
            upload={upload}
            open={openAreas}
            onOpen={(ids) => setOpenAreas((o) => new Set([...o, ...ids]))}
            onToggle={toggleArea}
            onChange={setAreas}
            onPhotos={(areaId, sectionId, files) => void addPhotos(areaId, sectionId, files)}
            onDirectPhotos={!editable && visit.canAddPhotos ? (areaId, sectionId, files) => void addPhotos(areaId, sectionId, files, true) : undefined}
            onAddService={() => setAddingService(true)}
            ai={{
              of: (areaId, sectionId) => savedOf(areaId, sectionId).pictures,
              canMake: data.canAddPhotos,
              onShow: (areaId, sectionId, label, product, pictureId) => setGrassFor({ areaId, sectionId, label, product, pictureId }),
              onDelete: setDeletingAi,
            }}
          />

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
                      ) : !anyOnOffer && <p className="muted">Choose a service and installation type to see its add-ons.</p>}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {(error || (attempted && problem)) && <div className="form-error" role="alert">{error || problem}</div>}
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
      {addingService && (
        <AddServiceFlow
          onVisit={[...new Set(areas.map((a) => a.service).filter(Boolean))]}
          mayAdd={(sv) => visit.canAddService || visit.removedServices.includes(sv)}
          request={data.request}
          siteAnswers={siteAnswers}
          onDone={addServices}
          onClose={() => setAddingService(false)}
        />
      )}
      {grassFor && (
        <AiPictureDialog
          projectId={project.id}
          businessId={project.businessId}
          eventId={visit.id}
          areaId={grassFor.areaId}
          sectionId={grassFor.sectionId}
          title={grassFor.label}
          product={grassFor.product}
          photos={savedOf(grassFor.areaId, grassFor.sectionId).photos}
          pictures={savedOf(grassFor.areaId, grassFor.sectionId).pictures}
          startPhotoId={null}
          startPictureId={grassFor.pictureId}
          onClose={() => setGrassFor(null)}
        />
      )}
      {deletingAi && (
        <ConfirmDelete
          title="Delete AI picture"
          note={`This deletes the ${deletingAi.grassName ? `${deletingAi.grassName} ` : ""}AI picture. The photo it was made from stays.`}
          doneMessage="AI picture deleted."
          failMessage="The picture could not be deleted. Try again."
          action={() => removeAi({ id: deletingAi.id })}
          onClose={() => setDeletingAi(null)}
        />
      )}
      {history && <VisitSavesDialog projectId={project.id} eventId={visit.id} name={name} onClose={() => setHistory(false)} />}
    </section>
  );
}
