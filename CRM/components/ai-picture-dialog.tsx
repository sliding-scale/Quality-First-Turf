"use client";

/* "Generate with AI" (D-221): a photo of a visit area made into the same photo with a chosen grass laid in, by Google Gemini, in front of the
   customer. Full screen on a phone, a large dialog on a laptop. Pick the photo (the one tapped first) and the grass (the area's own product
   first), Make, then compare with the before/after slider. Every picture is saved at once under the area's photos, marked AI. Try again makes
   another version; versions are kept, newest first, and can be deleted. Paint the area marks the part to change when the AI picked the wrong one. */

import { useAction, useMutation, useQuery } from "convex/react";
import Image from "next/image";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { aiTag, gone, leftToday, madeResult, nudgeReveal, orderGrasses, orderPhotos, revealAt } from "@/lib/ai-picture";
import { failure } from "@/lib/pipeline";
import { withTimeout } from "@/lib/visit-drafts";
import { Icon } from "./icon";
import { PaintArea } from "./paint-area";
import { useDialogFocus } from "./use-dialog-focus";
import { useUI } from "./ui-provider";

const EXIT_MS = 160; // keep in step with ag-out in ai-pictures.css
const FAILED = "The picture could not be made. Try again.";
const LIMIT = "Today's AI pictures are used up. Ask the office.";

/** `sheet` (D-233): the picture its plan area's sheet page shows, chosen with Show on sheet or as the area's newest. */
export type AiPic = { id: Id<"aiPictures">; url: string; grassName: string; painted: boolean; createdAt: number; sourcePhotoId: Id<"_storage">; sourceUrl: string | null; sheet?: "chosen" | "newest" };

/** "Show on sheet" (D-233): chooses the AI picture a plan area's sheet page shows, or turns the choice off (the newest is shown then). */
export function useShowOnSheet(projectId: Id<"opportunities">) {
  const { toast } = useUI();
  const show = useMutation(api.crm.aiPictures.showOnSheet);
  const [busy, setBusy] = useState<string | null>(null);
  async function toggle(p: AiPic, tag: string, on: boolean) {
    setBusy(p.id);
    try {
      await show({ id: projectId, pictureId: p.id, on });
      toast(on ? `${tag} will show on the sheet.` : "The sheet shows this area's newest AI picture.");
    } catch (e) {
      toast(failure(e, "The sheet picture could not be changed. Try again."));
    } finally {
      setBusy(null);
    }
  }
  return { toggle, busy };
}
export type SavedPhoto = { id: Id<"_storage">; url: string };

/** The picture on the stage: the AI picture over the photo it was made from. */
type Shown = { id: Id<"aiPictures">; url: string; grassName: string; sourcePhotoId: Id<"_storage">; sourceUrl: string | null };

export function AiPictureDialog({ projectId, businessId, eventId, areaId, sectionId, letter = null, title, product, photos, pictures, startPhotoId, startPictureId, onSheet = false, onClose }: {
  projectId: Id<"opportunities">;
  businessId: Id<"businesses">;
  eventId: Id<"calendarEvents">;
  areaId: string;
  /** The area A, B... of the location, or null for the location's own photos. */
  sectionId: string | null;
  /** The area's letter on the worksheet, shown on its AI pictures ("AI · A · Players Choice", D-230); null for a location with no areas. */
  letter?: string | null;
  /** "Front Yard · Area A". */
  title: string;
  /** The area's product, offered first when it has a prompt. */
  product: string;
  /** The area's saved photos (one added since the last save cannot be used yet). */
  photos: SavedPhoto[];
  /** The area's AI pictures, newest first, live from the Visit query. */
  pictures: AiPic[];
  startPhotoId: string | null;
  startPictureId: string | null;
  /** The area is drawn on the site plan, so each picture can be chosen for its sheet page (D-233). */
  onSheet?: boolean;
  onClose: () => void;
}) {
  const { toast } = useUI();
  const make = useAction(api.crm.aiPicturesNode.make);
  const remove = useMutation(api.crm.aiPictures.remove);
  const sheet = useShowOnSheet(projectId);
  const uploadUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const registerPainted = useMutation(api.crm.aiPictures.registerPainted);
  const prompts = useQuery(api.crm.aiPrompts.list, { businessId });
  const [now] = useState(() => Date.now());
  const settings = useQuery(api.crm.aiPrompts.settings, { businessId, now });

  const ordered = orderPhotos(photos, startPhotoId);
  const grasses = prompts ? orderGrasses(prompts, product) : null;
  const start = pictures.find((p) => p.id === startPictureId);
  const [photoId, setPhotoId] = useState<string | null>(() => start?.sourcePhotoId ?? ordered[0]?.id ?? null);
  const [grassPick, setGrassPick] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(() => start ?? null);
  const [reveal, setReveal] = useState(50);
  const [phase, setPhase] = useState<"" | "making" | "sending">("");
  const [error, setError] = useState("");
  /** The painted copy of a photo, uploaded and registered; used for each Make of that photo until removed. */
  const [painted, setPainted] = useState<{ photoId: string; storageId: Id<"_storage"> } | null>(null);
  const [painting, setPainting] = useState(false);
  const [confirming, setConfirming] = useState<Id<"aiPictures"> | null>(null);
  const [leaving, setLeaving] = useState(false);
  const run = useRef(0);
  const box = useDialogFocus();
  // The starter grasses are added the first time anyone opens the list, here or in Settings (once ever, so a list emptied on purpose stays empty).
  const ensureStarter = useMutation(api.crm.aiPrompts.ensureStarter);
  const seeded = useRef(false);
  useEffect(() => {
    if (prompts === undefined || prompts.length > 0 || seeded.current) return;
    seeded.current = true;
    void ensureStarter({ businessId, now: Date.now() }).catch(() => {});
  }, [prompts, businessId, ensureStarter]);

  const photo = ordered.find((p) => p.id === photoId) ?? ordered[0] ?? null;
  // A version picked from the strip selects its grass, when that grass is still in the list.
  const grass = grasses?.find((g) => g._id === grassPick) ?? grasses?.find((g) => shown && g.name === shown.grassName && grassPick === null) ?? grasses?.[0] ?? null;
  const left = leftToday(settings);
  const usedUp = left === 0;
  const paintedNow = painted && photo && painted.photoId === photo.id ? painted.storageId : undefined;
  const again = shown !== null && photo !== null && grass !== null && shown.sourcePhotoId === photo.id && shown.grassName === grass.name;
  const stage = shown;
  // Every picture listed so far: one that leaves the list (deleted elsewhere) leaves the stage too, but one just made and not listed yet stays.
  const ids = pictures.map((p) => p.id as string);
  const listKey = ids.join(",");
  const [seenKey, setSeenKey] = useState(listKey);
  const [seen, setSeen] = useState(() => new Set(ids));
  if (seenKey !== listKey) {
    setSeenKey(listKey);
    const next = new Set([...seen, ...ids]);
    setSeen(next);
    if (shown && gone(shown.id, ids, next)) setShown(null);
  }

  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onClose, EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving, onClose]);

  const close = () => { run.current++; setLeaving(true); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (painting) { if (phase === "") setPainting(false); return; }
      if (confirming) { setConfirming(null); return; }
      run.current++;
      setLeaving(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [painting, confirming, phase]);

  /** `token`: the run already started by sendPainted, so a close or Cancel while sending also stops the make. */
  async function makePicture(paintedPhotoId: Id<"_storage"> | undefined, token?: number) {
    if (!photo || !grass) return;
    const mine = token ?? ++run.current;
    if (mine !== run.current) return;
    setPhase("making");
    setError("");
    try {
      const r = madeResult(await make({ opportunityId: projectId, eventId, areaId, ...(sectionId !== null ? { sectionId } : {}), sourcePhotoId: photo.id, promptId: grass._id, ...(paintedPhotoId ? { paintedPhotoId } : {}) }), FAILED);
      if (mine !== run.current) return; // cancelled: the late answer is ignored (a picture made anyway is in the strip)
      if (r.ok) {
        setShown({ id: r.id, url: r.url, grassName: grass.name, sourcePhotoId: photo.id, sourceUrl: photo.url });
        setReveal(50);
      } else setError(r.error);
    } catch (e) {
      if (mine === run.current) setError(failure(e, FAILED));
    } finally {
      if (mine === run.current) setPhase("");
    }
  }

  /** Sends the painted copy, registers it for this project, then makes the picture with it. */
  async function sendPainted(blob: Blob) {
    if (!photo) return;
    const forPhoto = photo.id;
    // Closing or Cancel while sending bumps the run: nothing is registered or made after that, so no picture is paid for once the person has left.
    const mine = ++run.current;
    setPainting(false);
    setPhase("sending");
    setError("");
    const offline = "The painted photo could not be sent. Check your connection and try again.";
    try {
      const url = await withTimeout(uploadUrl({}), 20_000, offline);
      const res = await withTimeout(fetch(url, { method: "POST", headers: { "Content-Type": blob.type || "image/jpeg" }, body: blob }), 60_000, offline).catch(() => { throw new Error(offline); });
      if (!res.ok) throw new Error(offline);
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      if (mine !== run.current) return;
      await registerPainted({ opportunityId: projectId, storageId });
      if (mine !== run.current) return;
      setPainted({ photoId: forPhoto, storageId });
      await makePicture(storageId, mine);
    } catch (e) {
      if (mine !== run.current) return;
      setError(failure(e, e instanceof Error && e.message === offline ? offline : FAILED));
      setPhase("");
    }
  }

  function cancel() {
    run.current++;
    // While sending the painted copy nothing has been asked of Gemini yet; once making, the answer may still come and be saved.
    toast(phase === "sending" ? "Stopped. No picture was made." : "Stopped. If the picture still comes, it will show under the area's photos.");
    setPhase("");
  }

  function pickVersion(p: AiPic) {
    setShown(p);
    setReveal(50);
    setError("");
    setConfirming(null);
    if (photos.some((x) => x.id === p.sourcePhotoId)) setPhotoId(p.sourcePhotoId);
    const g = grasses?.find((x) => x.name === p.grassName);
    if (g) setGrassPick(g._id);
  }

  async function deleteVersion(id: Id<"aiPictures">) {
    try {
      await remove({ id });
      setConfirming(null);
      if (shown?.id === id) setShown(null);
      toast("AI picture deleted.");
    } catch (e) {
      toast(failure(e, "The picture could not be deleted. Try again."));
    }
  }

  const working = phase !== "";
  const label = phase === "sending" ? "Sending the painted area…" : "Making your picture… about 20 seconds";

  return (
    <div className={`ag-back${leaving ? " leaving" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget && !working && !painting) close(); }}>
      <div className={`ag-dialog${painting ? " painting" : ""}`} role="dialog" aria-modal="true" aria-label={`Generate with AI: ${title}`} tabIndex={-1} ref={box}>
        {painting && photo ? (
          <PaintArea url={photo.url} onDone={(b) => void sendPainted(b)} onCancel={() => setPainting(false)} />
        ) : (
          <>
            <div className="ag-head">
              <div className="ag-title">
                <h2>Generate with AI</h2>
                <small>{title}</small>
              </div>
              <button type="button" className="icon-btn ag-close" aria-label="Close" onClick={close}><Icon name="x" size={22} /></button>
            </div>

            <div className="ag-body">
              <div className="ag-stage">
                {photo === null ? (
                  <p className="ag-empty">Add a photo of this area first: AI pictures are made from its photos.</p>
                ) : stage ? (
                  <Compare before={stage.sourceUrl} after={stage.url} grassName={stage.grassName} reveal={reveal} onReveal={setReveal} />
                ) : (
                  <Image className="ag-single" src={photo.url} alt={`${title}: the photo`} width={1200} height={900} unoptimized />
                )}
                {working && (
                  <div className="ag-making" role="status">
                    <div className="sk ag-makingsk" aria-hidden="true" />
                    <div className="ag-makingbox">
                      <b>{label}</b>
                      <button type="button" className="btn" onClick={cancel}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>

              {stage && !working && (
                <p className="ag-saved"><span className="ag-badge">AI</span> Saved to {title}&rsquo;s photos{stage.grassName ? ` · ${stage.grassName}` : ""}</p>
              )}

              <div className="ag-controls">
                {ordered.length > 1 && (
                  <div className="ag-field">
                    <span id="ag-photo-label">Photo</span>
                    <div className="ag-photos" role="radiogroup" aria-labelledby="ag-photo-label">
                      {ordered.map((p, i) => (
                        <button key={p.id} type="button" role="radio" aria-checked={photo?.id === p.id} aria-label={`Photo ${i + 1}`} className={`ag-thumb${photo?.id === p.id ? " on" : ""}`} disabled={working}
                          onClick={() => { setPhotoId(p.id); setShown(null); setError(""); }}>
                          <Image src={p.url} alt="" width={120} height={90} unoptimized />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="ag-field" htmlFor="ag-grass">
                  <span>Grass</span>
                  {grasses === null ? (
                    <span className="sk ag-selectsk" role="status" aria-label="Loading the grasses" />
                  ) : grasses.length === 0 ? (
                    <span className="ag-note">No grass is switched on. Add one in Settings › AI pictures.</span>
                  ) : (
                    <select id="ag-grass" value={grass?._id ?? ""} disabled={working} onChange={(e) => { setGrassPick(e.target.value); setError(""); }}>
                      {grasses.map((g) => <option key={g._id} value={g._id}>{g.name}</option>)}
                    </select>
                  )}
                </label>

                {paintedNow && (
                  <p className="ag-note ag-paintnote">
                    <span className="ag-swatch" aria-hidden="true" /> Only the painted part will change.{" "}
                    <button type="button" className="linkbtn" disabled={working} onClick={() => setPainted(null)}>Remove the paint</button>
                  </p>
                )}

                {(error || usedUp) && <p className="ag-error" role="alert">{error || LIMIT}</p>}

                <div className="ag-actions">
                  <button type="button" className="btn plain" disabled={working || !photo || usedUp} onClick={() => { setError(""); setPainting(true); }}>
                    <Icon name="pencil" size={18} /> {paintedNow ? "Paint again" : "Paint the area"}
                  </button>
                  <button type="button" className="btn primary" disabled={working || !photo || !grass || usedUp} onClick={() => void makePicture(paintedNow)}>
                    {again ? "Try again" : "Make"}
                  </button>
                </div>
                {left !== null && left > 0 && left <= 5 && <p className="ag-note ag-left">{left} left today</p>}
              </div>

              {pictures.length > 0 && (
                <div className="ag-versions">
                  <h3>AI pictures of this area</h3>
                  <ul>
                    {pictures.map((p) => (
                      <li key={p.id} className={stage?.id === p.id ? "on" : ""}>
                        <button type="button" className="ag-ver" aria-label={`Show ${aiTag(p.grassName, letter)}`} aria-pressed={stage?.id === p.id} disabled={working} onClick={() => pickVersion(p)}>
                          <Image src={p.url} alt="" width={120} height={90} unoptimized />
                          <span className="ag-tag">{aiTag(p.grassName, letter)}</span>
                        </button>
                        {onSheet && (
                          <label className="sc-switch ag-onsheet" title={p.sheet === "newest" ? "On the sheet as this area's newest picture" : undefined}>
                            <input type="checkbox" role="switch" checked={p.sheet === "chosen"} disabled={working || sheet.busy !== null}
                              aria-label={`Show ${aiTag(p.grassName, letter)} on the sheet`} onChange={(e) => void sheet.toggle(p, aiTag(p.grassName, letter), e.target.checked)} />
                            <span className="track" aria-hidden="true" />
                            <span>{p.sheet === "newest" ? "On sheet (newest)" : "Show on sheet"}</span>
                          </label>
                        )}
                        {confirming === p.id ? (
                          <span className="ag-confirm" role="group" aria-label="Delete this picture?">
                            <button type="button" className="btn small plain" onClick={() => setConfirming(null)}>Cancel</button>
                            <button type="button" className="btn small danger" onClick={() => void deleteVersion(p.id)}>Yes, delete</button>
                          </span>
                        ) : (
                          <button type="button" className="ag-del" aria-label={`Delete ${aiTag(p.grassName, letter)}`} disabled={working} onClick={() => setConfirming(p.id)}>
                            <Icon name="trash" size={16} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The before/after slider: the AI picture over the photo, shown from the left up to the handle. Drag anywhere on it, or use the arrow keys. */
function Compare({ before, after, grassName, reveal, onReveal }: { before: string | null; after: string; grassName: string; reveal: number; onReveal: (n: number) => void }) {
  const dragging = useRef(false);
  const [ratio, setRatio] = useState<string | null>(null);
  if (before === null) return <Image className="ag-single" src={after} alt={`With ${grassName || "grass"}`} width={1200} height={900} unoptimized />;
  const at = (e: ReactPointerEvent<HTMLDivElement>) => onReveal(revealAt(e.clientX, e.currentTarget.getBoundingClientRect()));
  return (
    <div
      className="ag-compare"
      style={ratio ? { aspectRatio: ratio } : undefined}
      onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => { if (dragging.current) at(e); }}
      onPointerUp={() => { dragging.current = false; }}
      onPointerCancel={() => { dragging.current = false; }}
    >
      <Image className="ag-layer" src={before} alt="The photo as it is" width={1200} height={900} unoptimized
        onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) setRatio(`${i.naturalWidth} / ${i.naturalHeight}`); }} />
      <Image className="ag-layer ag-after" src={after} alt={`With ${grassName || "grass"}`} width={1200} height={900} unoptimized style={{ clipPath: `inset(0 ${100 - reveal}% 0 0)` }} />
      <span className="ag-label left">{grassName || "With grass"}</span>
      <span className="ag-label right">Now</span>
      <div
        className="ag-handle"
        style={{ left: `${reveal}%` }}
        role="slider"
        tabIndex={0}
        aria-label="Compare with grass and now"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(reveal)}
        aria-valuetext={`${Math.round(reveal)}% with grass`}
        onKeyDown={(e) => { const n = nudgeReveal(reveal, e.key); if (n !== null) { e.preventDefault(); onReveal(n); } }}
      >
        <span className="ag-grip" aria-hidden="true"><Icon name="chevleft" size={16} /><Icon name="chevright" size={16} /></span>
      </div>
    </div>
  );
}
