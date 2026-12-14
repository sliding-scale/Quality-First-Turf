"use client";

/* The consultation worksheet by service (D-172), copied from the live forms app's sales visit: one card per service, its locations inside
   it, and each location's areas A, B, C with their own size and photos. The location's total is what the quote and the takeoff read. A
   service measured by count (lighting, grass repair or replacement) keeps one Quantity field. Add a service is for the salesperson and
   Admins; the server checks it too. It opens the customer form's Services and Questions pages (D-181, components/intake/add-service-flow.tsx). */

import Image from "next/image";
import { useRef, useState } from "react";
import { areaLetter, MAX_AREAS, MAX_PHOTOS, MAX_SECTIONS, soils } from "@/convex/crm/lib/visitData";
import { grassService, installTypes, orderServices, productsFor, serviceLabel, services } from "@/convex/shared/discovery";
import {
  addUp, areaSize, badNumber, cleanNumber, countedAreas, fieldId, linearMeasured, locationTotal, newId, newLocation, sectionFaults, unitOf, countMeasured,
  type Draft, type Photo, type SectionDraft, type Upload,
} from "@/lib/visit-drafts";
import { aiTag } from "@/lib/ai-picture";
import type { AiPic } from "./ai-picture-dialog";
import { Icon } from "./icon";

export { asInput, badSection, cleanNumber, fieldId, toDrafts, type Draft, type Photo } from "@/lib/visit-drafts";

/** AI pictures (D-221) on the photo strips: each location's or area's own, from the saved visit, and "Generate with AI" for people who may
 *  add photos to the project (D-226). `sectionId` null is the location's own photos. */
export type AiStrips = {
  of: (areaId: string, sectionId: string | null) => AiPic[];
  canMake: boolean;
  /** Opens "Generate with AI" on that strip, at a picture when one was tapped. */
  onShow: (areaId: string, sectionId: string | null, label: string, product: string, pictureId: string | null) => void;
  onDelete: (picture: AiPic) => void;
};

/** The products to pick from. A replacement can use any turf; one already chosen stays listed. */
function productNames(a: Draft): string[] {
  if (a.service === "Underground") return a.product && !(soils as readonly string[]).includes(a.product) ? [a.product, ...soils] : [...soils];
  const type = a.service === grassService && a.installType === "Artificial Grass Replacement" ? "Turf Strip" : a.installType;
  const names = productsFor(a.service, type).map((p) => p.name);
  return a.product && !names.includes(a.product) ? [a.product, ...names] : names;
}

const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
const totalText = (a: Draft) => { const t = locationTotal(a); return t === null ? "No size" : `${num(t)} ${unitOf(a)}`.trim(); };
/** "Budget Friendly · Players Choice". */
const choiceText = (a: Draft) => [a.installType, a.product].filter(Boolean).join(" · ");
const sectionText = (a: Draft, s: SectionDraft) => {
  const size = areaSize(a, s);
  const lw = !linearMeasured(a) && !countedAreas(a) && s.length && s.width ? `${s.length} × ${s.width} ft` : "";
  const what = countedAreas(a) ? `Quantity ${size === null ? "" : num(size)}` : size !== null ? `${num(size)} ${unitOf(a)}` : "";
  return [lw, size !== null ? what.trim() : "No size"].filter(Boolean).join(" = ");
};

/** The services on the visit in the forms' order, a location with no service last. */
function groups(drafts: Draft[]) {
  const named = orderServices(drafts.map((d) => d.service));
  const odd = [...new Set(drafts.map((d) => d.service).filter((s) => s !== "" && !named.includes(s)))];
  const keys = [...named, ...odd, ...(drafts.some((d) => d.service === "") ? [""] : [])];
  return keys.map((service) => ({ service, locations: drafts.filter((d) => d.service === service) }));
}
const serviceTitle = (s: string) => (s === "" ? "Service not chosen" : serviceLabel(s));
function serviceSummary(locations: Draft[]) {
  const units = [...new Set(locations.map(unitOf))];
  const totals = locations.map(locationTotal).filter((n): n is number => n !== null);
  const sum = totals.length && units.length === 1 ? ` · ${`${num(addUp(totals))} ${units[0]}`.trim()}` : "";
  return `${locations.length} location${locations.length === 1 ? "" : "s"}${sum}`;
}


export function VisitServices({ visitId, drafts, editable, canAddService, removedServices, attempted, busy, upload, open, onOpen, onToggle, onChange, onPhotos, onDirectPhotos, onAddService, ai }: {
  visitId: string;
  drafts: Draft[];
  editable: boolean;
  canAddService: boolean;
  /** Services this visit had in an earlier save; anyone who may save the visit can put one back. */
  removedServices: string[];
  attempted: boolean;
  busy: boolean;
  upload: Upload | null;
  /** The service cards (`svc:<service>`) and locations (their ids) that are open. */
  open: Set<string>;
  onOpen: (ids: string[]) => void;
  onToggle: (id: string) => void;
  /** Takes a change to the latest drafts, so typing while a photo uploads never overwrites it. */
  onChange: (change: (all: Draft[]) => Draft[]) => void;
  /** Uploads photos to a location (`sectionId` null) or one of its areas. */
  onPhotos: (areaId: string, sectionId: string | null, files: File[]) => void;
  /** Where the worksheet is read-only but this person may add photos (D-226): uploads them straight to the saved visit, no Save needed. */
  onDirectPhotos?: (areaId: string, sectionId: string | null, files: File[]) => void;
  /** Opens the customer form's Services and Questions pages (D-181). */
  onAddService?: () => void;
  ai?: AiStrips;
}) {
  const pickers = useRef<Record<string, HTMLInputElement | null>>({});
  /** Each area A, B, C opens and closes on its own (user, 2026-12-04). One with no size yet starts open, one with a size starts closed;
      that first state is kept, so an area never shuts while its size is being typed. */
  const [areaOpen, setAreaOpen] = useState<Record<string, boolean>>({});
  const unseen = drafts.flatMap((a) => a.sections).filter((s) => !(s.id in areaOpen));
  if (unseen.length) setAreaOpen((o) => ({ ...o, ...Object.fromEntries(unseen.map((s) => [s.id, areaSize(drafts.find((a) => a.sections.includes(s))!, s) === null])) }));
  const change = (areaId: string, next: (a: Draft) => Draft) => onChange((all) => all.map((a) => (a.id === areaId ? next(a) : a)));
  const set = (areaId: string, patch: Partial<Draft>) => change(areaId, (a) => ({ ...a, ...patch }));
  const setSection = (a: Draft, sectionId: string, patch: Partial<SectionDraft>) => change(a.id, (now) => ({ ...now, sections: now.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)) }));
  const onVisit = new Set(drafts.map((d) => d.service));
  // The salesperson and Admins add any service; others may only put back one this visit had.
  const mayPick = (s: string) => canAddService || removedServices.includes(s);
  const notOnVisit = services.filter((s) => !onVisit.has(s) && mayPick(s));

  if (drafts.length === 0 && !editable) return <p className="muted vt-none">No services yet.</p>;

  const showButton = (a: Draft, s: SectionDraft | null, label: string, photoCount: number) =>
    ai?.canMake && photoCount > 0 && (
      <button type="button" className="btn small ag-showbtn" onClick={() => ai.onShow(a.id, s?.id ?? null, label, a.product, null)}>
        <Icon name="image" size={16} /> Generate with AI<span className="sr"> of {label}</span>
      </button>
    );

  const photoStrip = (a: Draft, s: SectionDraft | null, label: string) => {
    const photos = s ? s.photos : a.photos;
    const key = `${a.id}:${s?.id ?? ""}`;
    const mine = upload?.key === key ? upload : null;
    const aiPictures = ai?.of(a.id, s?.id ?? null) ?? [];
    return (
      <>
      <div className="vz-photos">
        {photos.map((p, j) => (
          <span key={p.id} className="vz-photo">
            <Image src={p.url} alt={`${label} photo ${j + 1}`} width={120} height={90} unoptimized />
            <button type="button" aria-label={`Remove ${label} photo ${j + 1}`} onClick={() => (s ? change(a.id, (now) => ({ ...now, sections: now.sections.map((y) => (y.id === s.id ? { ...y, photos: y.photos.filter((x) => x.id !== p.id) } : y)) })) : change(a.id, (now) => ({ ...now, photos: now.photos.filter((x) => x.id !== p.id) })))}><Icon name="x" size={14} /></button>
          </span>
        ))}
        {aiPictures.map((p) => (
          <span key={p.id} className="vz-photo ai">
            <button type="button" className="ag-open" aria-label={`Open ${aiTag(p.grassName)} of ${label}`} onClick={() => ai?.onShow(a.id, s?.id ?? null, label, a.product, p.id)}>
              <Image src={p.url} alt="" width={120} height={90} unoptimized />
            </button>
            <span className="ag-tag" aria-hidden="true">{aiTag(p.grassName)}</span>
            {ai?.canMake && <button type="button" aria-label={`Delete ${aiTag(p.grassName)} of ${label}`} onClick={() => ai.onDelete(p)}><Icon name="x" size={14} /></button>}
          </span>
        ))}
        {mine?.busy && <span className="vz-photo sk vs-uploading" role="status">Uploading…</span>}
        <button type="button" className="vz-add" aria-label={`Add photos of ${label}`} disabled={busy || photos.length >= MAX_PHOTOS} onClick={() => pickers.current[key]?.click()}>
          <Icon name="image" size={22} /><span>Photos</span>
        </button>
        <input ref={(el) => { pickers.current[key] = el; }} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) onPhotos(a.id, s?.id ?? null, files); }} />
      </div>
      {mine?.error && <div className="vz-err" role="alert">{mine.error}</div>}
      {showButton(a, s, label, photos.length)}
      </>
    );
  };

  /** Each location opens and closes on its own inside its service card. */
  const locationBox = (a: Draft, label: string, body: React.ReactNode) => {
    const isOpen = open.has(a.id);
    const bodyId = `vs-${visitId}-loc-${a.id}`;
    const photoCount = a.photos.length + a.sections.reduce((n, s) => n + s.photos.length, 0);
    return (
      <div key={a.id} className={`vz-area vs-loc${isOpen ? " open" : ""}`}>
        <button type="button" className="vz-areahead" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => onToggle(a.id)}>
          <span className="vz-areatitle"><b>{label}</b><small>{[choiceText(a), totalText(a), photoCount ? `${photoCount} photo${photoCount === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</small></span>
          <Icon name="chevdown" size={20} className="vz-chev" />
        </button>
        <div className="vz-areabody" id={bodyId}><div className="vz-areainner">{body}</div></div>
      </div>
    );
  };

  /** Add photos on a read-only strip (D-226): straight to the saved visit. */
  const directAdd = (a: Draft, s: SectionDraft | null, photos: Photo[], label: string) => {
    if (!onDirectPhotos) return null;
    const key = `${a.id}:${s?.id ?? ""}`;
    const mine = upload?.key === key ? upload : null;
    return (
      <>
        <div className="vs-directadd">
          {mine?.busy && <span className="vz-photo sk vs-uploading" role="status">Uploading…</span>}
          <button type="button" className="btn small" disabled={busy || photos.length >= MAX_PHOTOS} onClick={() => pickers.current[key]?.click()}>
            <Icon name="plus" size={16} /> Add photos<span className="sr"> of {label}</span>
          </button>
          <input ref={(el) => { pickers.current[key] = el; }} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) onDirectPhotos(a.id, s?.id ?? null, files); }} />
        </div>
        {mine?.error && <div className="vz-err" role="alert">{mine.error}</div>}
      </>
    );
  };

  const readOnlyPhotos = (a: Draft, s: SectionDraft | null, photos: Photo[], label: string, withAdd = true) => {
    const aiPictures = ai?.of(a.id, s?.id ?? null) ?? [];
    return (
      <>
        {(photos.length > 0 || aiPictures.length > 0) && (
          <div className="op-photos">
            {photos.map((p, j) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><Image src={p.url} alt={`${label} photo ${j + 1}`} width={280} height={210} unoptimized /></a>)}
            {aiPictures.map((p) => {
              const img = <><Image src={p.url} alt={`${aiTag(p.grassName)} of ${label}`} width={280} height={210} unoptimized /><span className="ag-tag" aria-hidden="true">{aiTag(p.grassName)}</span></>;
              return ai?.canMake
                ? <button key={p.id} type="button" className="ag-ro ag-roopen" onClick={() => ai.onShow(a.id, s?.id ?? null, label, a.product, p.id)}>{img}</button>
                : <a key={p.id} className="ag-ro" href={p.url} target="_blank" rel="noreferrer">{img}</a>;
            })}
          </div>
        )}
        {withAdd && directAdd(a, s, photos, label)}
        {showButton(a, s, label, photos.length)}
      </>
    );
  };

  return (
    <div className="vs-services">
      {drafts.length === 0 && <p className="muted vt-none">No services yet. Add one for each service the customer wants.</p>}
      {groups(drafts).map(({ service, locations }) => {
        const cardId = `svc:${service}`;
        const isOpen = open.has(cardId);
        const bodyId = `vs-${visitId}-${service.replace(/\W/g, "") || "none"}`;
        return (
          <div key={cardId} className={`vz-area vs-service${isOpen ? " open" : ""}`}>
            <button type="button" className="vz-areahead" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => onToggle(cardId)}>
              <span className="vz-areatitle"><b>{serviceTitle(service)}</b><small>{serviceSummary(locations)}</small></span>
              <Icon name="chevdown" size={20} className="vz-chev" />
            </button>
            <div className="vz-areabody" id={bodyId}>
              <div className="vz-areainner">
                {locations.map((a, li) => {
                  const label = a.label.trim() || `Location ${li + 1}`;
                  const unit = unitOf(a);
                  const counted = countMeasured(a.service, a.installType);
                  if (!editable) {
                    return locationBox(a, label, (
                      <>
                        {!counted && (
                          <ul className="vs-readareas">
                            {a.sections.map((s, i) => (
                              <li key={s.id}>
                                <span className="vs-letter">{areaLetter(i)}</span>
                                <span>{sectionText(a, s)}{s.planShapeId ? " · from the site plan" : ""}</span>
                                {readOnlyPhotos(a, s, s.photos, `${label} area ${areaLetter(i)}`)}
                              </li>
                            ))}
                          </ul>
                        )}
                        {a.notes && <p className="op-text">{a.notes}</p>}
                        {readOnlyPhotos(a, null, a.photos, label, counted || a.photos.length > 0)}
                      </>
                    ));
                  }
                  const types = installTypes[a.service] ?? [];
                  const products = productNames(a);
                  const badLabel = attempted && a.label.trim() === "";
                  return locationBox(a, label, (
                    <>
                      <div className={`vz-row${badLabel ? " bad" : ""}`}>
                        <label className="vz-field grow">
                          <span>Location</span>
                          <input id={fieldId(visitId, a.id, "", "label")} value={a.label} maxLength={80} placeholder="Such as Front Yard" aria-invalid={badLabel} onChange={(e) => set(a.id, { label: e.target.value })} />
                        </label>
                        <button type="button" className="btn plain small" aria-label={`Remove ${label}`} onClick={() => onChange((all) => all.filter((x) => x.id !== a.id))}>Remove</button>
                      </div>
                      {badLabel && <div className="vz-err" role="alert">Name this location.</div>}
                      <div className="vz-row">
                        {a.service === "" && (
                          <label className="vz-field grow">
                            <span>Service</span>
                            <select value="" onChange={(e) => { set(a.id, { service: e.target.value, installType: "", product: "" }); onOpen([`svc:${e.target.value}`, a.id]); }}>
                              <option value="">Not chosen</option>
                              {services.filter((s) => onVisit.has(s) || mayPick(s)).map((s) => <option key={s} value={s}>{serviceLabel(s)}</option>)}
                            </select>
                          </label>
                        )}
                        {types.length > 0 && (
                          <label className="vz-field grow">
                            <span>Installation type<span className="sr"> of {label}</span></span>
                            <select value={a.installType} onChange={(e) => set(a.id, { installType: e.target.value, product: "" })}>
                              <option value="">Not chosen</option>
                              {types.map((t) => <option key={t} value={t}>{t}</option>)}
                            </select>
                          </label>
                        )}
                        {products.length > 0 && (
                          <label className="vz-field grow">
                            <span>{a.service === "Underground" ? "Soil" : "Product"}<span className="sr"> of {label}</span></span>
                            <select value={a.product} onChange={(e) => set(a.id, { product: e.target.value })}>
                              <option value="">Not chosen</option>
                              {products.map((n) => <option key={n} value={n}>{n}</option>)}
                            </select>
                          </label>
                        )}
                      </div>

                      {counted ? (
                        <>
                          <div className="vz-row">
                            <label className="vz-field"><span>Quantity<span className="sr"> of {label}</span></span><input inputMode="decimal" value={a.quantity} placeholder="count or ft" onChange={(e) => set(a.id, { quantity: cleanNumber(e.target.value) })} /></label>
                          </div>
                          {photoStrip(a, null, label)}
                        </>
                      ) : (
                        <div className="vs-areas" role="group" aria-label={`Areas of ${label}`}>
                          {a.sections.map((s, i) => {
                            const letter = areaLetter(i);
                            const f = attempted ? sectionFaults(a, s) : { length: false, width: false, size: false };
                            const bad = f.length || f.width || f.size;
                            const linear = linearMeasured(a);
                            const auto = !linear && s.length.trim() !== "" && s.width.trim() !== "";
                            const size = areaSize(a, s);
                            const counts = countedAreas(a);
                            const id = (field: string) => fieldId(visitId, a.id, s.id, field);
                            const message = !bad ? "" : counts ? "Quantities must be more than 0." : f.size || (!linear && (badNumber(s.length) || badNumber(s.width))) ? "Sizes must be more than 0." : "Enter both length and width, or neither.";
                            // An area with something to fix stays open, so its red field can be seen (D-035).
                            const isOpen = bad || (areaOpen[s.id] ?? size === null);
                            const bodyId = `vs-${visitId}-area-${s.id}`;
                            const summary = [s.planShapeId && s.name, size === null ? (counts ? "No quantity yet" : "No size yet") : sectionText(a, s), s.photos.length ? `${s.photos.length} photo${s.photos.length === 1 ? "" : "s"}` : "", s.planShapeId ? "from the site plan" : ""].filter(Boolean).join(" · ");
                            return (
                              <div key={s.id} className={`vs-area${isOpen ? " open" : ""}${bad ? " bad" : ""}`}>
                                <button type="button" className="vs-areahead" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setAreaOpen((o) => ({ ...o, [s.id]: !isOpen }))}>
                                  <span className="vs-letter" aria-hidden="true">{letter}</span>
                                  <span className="vs-areasum"><span className="sr">Area {letter}: </span>{summary}</span>
                                  <Icon name="chevdown" size={18} className="vz-chev" />
                                </button>
                                <div className="vz-areabody" id={bodyId}><div className="vz-areainner">
                                {s.planShapeId && size === null && <p className="vs-fromplan">From the site plan: measure it here</p>}
                                <div className="vs-arearow">
                                  {counts ? (
                                    <label className="vz-field vs-num"><span>Quantity<span className="sr"> of area {letter}</span></span><input id={id("size")} inputMode="decimal" value={s.size} aria-invalid={f.size} onChange={(e) => setSection(a, s.id, { size: cleanNumber(e.target.value), length: "", width: "" })} /></label>
                                  ) : linear ? (
                                    <label className="vz-field vs-num"><span>Length (lin ft)<span className="sr"> of area {letter}</span></span><input id={id("size")} inputMode="decimal" value={s.size || s.length} aria-invalid={f.size} onChange={(e) => setSection(a, s.id, { size: cleanNumber(e.target.value), length: "", width: "" })} /></label>
                                  ) : (
                                    <>
                                      <label className="vz-field vs-num"><span>L (ft)<span className="sr"> of area {letter}</span></span><input id={id("length")} inputMode="decimal" value={s.length} aria-invalid={f.length} onChange={(e) => setSection(a, s.id, { length: cleanNumber(e.target.value) })} /></label>
                                      <span className="vs-times" aria-hidden="true">×</span>
                                      <label className="vz-field vs-num"><span>W (ft)<span className="sr"> of area {letter}</span></span><input id={id("width")} inputMode="decimal" value={s.width} aria-invalid={f.width} onChange={(e) => setSection(a, s.id, { width: cleanNumber(e.target.value) })} /></label>
                                      <span className="vs-times" aria-hidden="true">=</span>
                                      {auto ? (
                                        <div className="vz-field vs-num vs-sum"><span id={id("totallabel")}>Total {unit}</span><output aria-labelledby={id("totallabel")}>{size === null ? "–" : num(size)}</output></div>
                                      ) : (
                                        <label className="vz-field vs-num"><span>Total {unit}<span className="sr"> of area {letter}</span></span><input id={id("size")} inputMode="decimal" value={s.size} aria-invalid={f.size} onChange={(e) => setSection(a, s.id, { size: cleanNumber(e.target.value) })} /></label>
                                      )}
                                    </>
                                  )}
                                  <span className="vs-gap" />
                                  <button type="button" className="icon-btn vs-remove" aria-label={`Remove area ${letter}`} onClick={() => change(a.id, (now) => ({ ...now, sections: now.sections.filter((x) => x.id !== s.id) }))}><Icon name="x" size={16} /></button>
                                </div>
                                {bad && <div className="vz-err" role="alert">{message}</div>}
                                {photoStrip(a, s, `${label} area ${letter}`)}
                                </div></div>
                              </div>
                            );
                          })}
                          <div className="vs-areafoot">
                            <button type="button" className="linkbtn vt-addarea" disabled={a.sections.length >= MAX_SECTIONS || busy} onClick={() => change(a.id, (now) => ({ ...now, sections: [...now.sections, { id: newId("s"), name: "", length: "", width: "", size: "", photos: [] }] }))}>
                              <Icon name="plus" size={16} /> Add area<span className="sr"> to {label}</span>
                            </button>
                            <b>{locationTotal(a) === null ? (countedAreas(a) ? "No quantity yet" : "No size yet") : `Total ${totalText(a)}`}</b>
                          </div>
                          {(a.photos.length > 0 || (ai?.of(a.id, null).length ?? 0) > 0) && (
                            <div className="vz-field"><span>Other photos of this location</span>{photoStrip(a, null, label)}</div>
                          )}
                        </div>
                      )}
                      <label className="vz-field">
                        <span>Notes<span className="sr"> on {label}</span></span>
                        <textarea rows={2} value={a.notes} maxLength={2000} onChange={(e) => set(a.id, { notes: e.target.value })} />
                      </label>
                    </>
                  ));
                })}
                {editable && service !== "" && (
                  <button type="button" className="linkbtn vt-addarea" disabled={drafts.length >= MAX_AREAS || busy} onClick={() => { const loc = newLocation(service); onChange((all) => [...all, loc]); onOpen([loc.id]); }}>
                    <Icon name="plus" size={16} /> Add another location<span className="sr"> of {serviceTitle(service)}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {editable && onAddService && notOnVisit.length > 0 && (
        <button type="button" className="btn vs-addservice" disabled={drafts.length >= MAX_AREAS || busy} onClick={onAddService}>
          <Icon name="plus" size={16} /> Add a service
        </button>
      )}
    </div>
  );
}
