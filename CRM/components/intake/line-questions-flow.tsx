"use client";

/* The questions of one service, asked after a product or service is picked on a request's or a quote's line (Sal's feedback of 2026-12-29,
   D-259 item 1). It is the Questions page of Add a service (D-181, D-183), full screen in the forms' look, for the one service the picked
   item is: the same ServiceQuestions, filled in from the customer form's request and the answers given on site, and the same sizes for a
   service the customer form does not measure. The item's name picks the turf work and package (lib/lineService.ts). Nothing is saved here:
   "Save answers" hands the service's locations, add-ons and answers to the caller; "Skip for now" asks nothing more. Styles: app/intake.css
   (generated) and app/intake-flow.css, inside the .nrf wrapper. */

import { ArrowRight, X } from "lucide-react";
import localFont from "next/font/local";
import Image from "next/image";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { presetForLine } from "@/convex/crm/lib/lineService";
import { fromForm, measuredOf, sizeProblems, sizesKey, type FormPayload, type SiteAnswer } from "@/convex/crm/lib/siteServices";
import { areaPlaces, type AreaDraft, buildDiscovery, type DiscoveryState, emptyArea, emptyDiscovery, hasFollowUp, projectToForm, selectionKey, serviceLabel } from "@/convex/shared/discovery";
import { measureOf } from "@/lib/visit-drafts";
import type { AddedServices, RequestForm } from "./add-service-flow";
import { AreaPlanner } from "./area-planner";
import { useDialogFocus } from "../use-dialog-focus";
import { blockEnterSubmit } from "./inputs";
import { ServiceQuestions } from "./sections";
import "@/app/intake.css";
import "@/app/intake-flow.css";

// The forms app's fonts (SIL OFL), kept in app/fonts so a build never has to reach Google Fonts (user, 2026-12-21).
const plex = localFont({ variable: "--font-plex", src: [{ path: "../../app/fonts/ibm-plex-sans-variable-latin.woff2", weight: "400 700", style: "normal" }] });
const dmSans = localFont({ variable: "--font-dm-sans", src: [{ path: "../../app/fonts/dm-sans-variable-latin.woff2", weight: "100 1000", style: "normal" }] });

/** The form checks the contact details too; they are not asked here and nothing of them is kept, so it is given a valid stand-in (as Add a service does). */
const STAND_IN = { firstName: "Site", lastName: "Visit", phone: "2135550100", email: "visit@example.com", street1: "Main St", street2: "", city: "Los Angeles", state: "California", zip: "90001" };

/** The request's answers as the form's state with only this service chosen, and the picked item's work and package where none is chosen yet. */
function startingForm(service: string, itemName: string, request: RequestForm | null, site: SiteAnswer[]): DiscoveryState {
  const answers = [...(request?.answers ?? []).filter((a) => !site.some((s) => s.question === a.question)), ...site];
  const { form } = request || site.length ? projectToForm({ ...STAND_IN, services: request?.services ?? [], products: request?.products ?? [], answers, notes: request?.notes ?? "", measurements: request?.measurements ?? [] }) : { form: emptyDiscovery() };
  const preset = presetForLine(itemName, service);
  const has = (form.installTypes[service] ?? []).length > 0;
  return {
    ...form,
    services: [service],
    wantsCall: false,
    ...(preset.grassWork && form.grassWork === "" ? { grassWork: preset.grassWork } : {}),
    ...(preset.installTypes?.length && !has ? { installTypes: { ...form.installTypes, [service]: preset.installTypes } } : {}),
    // The turf the item names, for its package, unless one is chosen already.
    ...(preset.product && preset.installTypes?.length === 1 && !has && !form.product[selectionKey(service, preset.installTypes[0])]
      ? { product: { ...form.product, [selectionKey(service, preset.installTypes[0])]: preset.product } }
      : {}),
  };
}

export function LineQuestionsFlow({ service, itemName, onVisit, request, siteAnswers, onDone, onSkip }: {
  service: string;
  /** The picked price-list item's name. */
  itemName: string;
  /** The services already on the visit, which a service the answers bring along (2" conduit from Underground, D-240) is not added to again. */
  onVisit: string[];
  request: RequestForm | null;
  siteAnswers: SiteAnswer[];
  /** Saves them; a message comes back when that failed, and the page stays open. */
  onDone: (added: AddedServices) => Promise<string | null>;
  onSkip: () => void;
}) {
  const [form, setForm] = useState<DiscoveryState>(() => startingForm(service, itemName, request, siteAnswers));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  // The sizes of a service the customer form does not measure, asked here as on Add a service (D-183).
  const [sizes, setSizes] = useState<Record<string, AreaDraft[]>>(() => {
    if (hasFollowUp(service)) return {};
    const known = (form.where[service] ?? []).filter((p) => (areaPlaces as readonly string[]).includes(p));
    return { [service]: known.map((place, i) => ({ ...emptyArea(`a${i + 1}`), place: place as AreaDraft["place"] })) };
  });
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const focusFirstError = useRef(false);

  // The page is drawn over the whole CRM, so the page behind it must not scroll.
  useEffect(() => {
    // The wrapper is put on document.body, which only exists in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  useEffect(() => {
    if (mounted) scroller.current?.focus({ preventScroll: true });
  }, [mounted]);

  // After a failed check, bring the first field that is wrong into view and focus it (as the customer form does).
  useEffect(() => {
    if (!focusFirstError.current) return;
    focusFirstError.current = false;
    const firstId = Object.keys(fieldErrors)[0];
    const field = firstId ? document.getElementById(firstId) : null;
    if (field) {
      const focusable = field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement;
      (focusable ? field : (field.querySelector(".field-error") ?? field)).scrollIntoView({ block: "center" });
      (focusable ? field : field.querySelector<HTMLElement>("input, select, textarea, button"))?.focus({ preventScroll: true });
    } else {
      document.querySelector(".nrf .form-alert")?.scrollIntoView({ block: "center" });
    }
  }, [fieldErrors, error]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !leaving && !busy) close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  });

  if (!mounted) return null;

  const setFormDirty: typeof setForm = (value) => { setDirty(true); setForm(value); };

  function clearProblem(id: string) {
    const message = fieldErrors[id];
    if (message === undefined) return;
    const next = { ...fieldErrors };
    delete next[id];
    setFieldErrors(next);
    if (Object.keys(next).length === 0 || error === message) setError(Object.values(next)[0] ?? null);
  }

  function showProblems(problems: Record<string, string>, message: string | null) {
    setFieldErrors(problems);
    setError(message);
    if (message !== null) focusFirstError.current = true;
  }

  /** Checks the answers as the customer form does, then hands them over. */
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const bad = sizeProblems(sizes, [service]);
    if (Object.keys(bad).length > 0) return showProblems(bad, Object.values(bad)[0]);
    const built = buildDiscovery({ ...form, ...STAND_IN, wantsCall: false }, { customer: true, onSite: true });
    if (built.error !== null || built.payload === null) {
      return showProblems(built.fieldId !== null && built.error !== null ? { [built.fieldId]: built.error } : {}, built.error);
    }
    setFieldErrors({});
    const payload: FormPayload = built.payload;
    const brought = [...new Set([service, ...built.payload.services.filter((s) => !onVisit.includes(s))])];
    const added = fromForm(payload, brought, `line${Date.now().toString(36)}-`, measuredOf(sizes, [service]));
    setBusy(true);
    const failed = await onDone({ services: brought, ...added });
    setBusy(false);
    if (failed) setError(failed);
  }

  function close() {
    if (dirty) setLeaving(true);
    else onSkip();
  }

  /** The sizes of a service the customer form does not measure, measured the worksheet's way (D-177), as on Add a service. */
  function measure(s: string) {
    const how = measureOf({ service: s, installType: "", product: "" });
    return (
      <section className="review-card">
        <AreaPlanner
          areaKey={sizesKey(s)}
          areas={sizes[s] ?? []}
          linear={how === "length"}
          counted={how === "count"}
          worksheetWords
          problems={fieldErrors}
          clearProblem={clearProblem}
          onChange={(next) => {
            setDirty(true);
            setSizes((all) => ({ ...all, [s]: next }));
            const places = [...new Set(next.map((y) => y.place).filter((p) => p !== ""))];
            setForm((current) => ({ ...current, where: { ...current.where, [s]: places } }));
          }}
        />
      </section>
    );
  }

  const label = serviceLabel(service);
  return createPortal(
    <div ref={scroller} tabIndex={-1} className={`nrf ${plex.variable} ${dmSans.variable}`} role="dialog" aria-modal="true" aria-labelledby="lqf-title">
      <div className="intake">
        <header className="intake-header">
          <span className="brand-mark">
            <Image className="brand-mark__logo" src="/brand/logo-mark.png" alt="Quality First Turf" width={771} height={605} priority />
          </span>
          <span aria-hidden="true" />
          <button type="button" className="nrf-close" onClick={close} aria-label="Close without saving the answers"><X size={20} aria-hidden="true" /> <span>Close</span></button>
        </header>

        <form className="review-page" onSubmit={(e) => void save(e)} onKeyDown={blockEnterSubmit} noValidate>
          <div className="review-stage">
            <div className="review-intro">
              <h1 id="lqf-title">A few questions about {label}</h1>
              <p>For “{itemName}”. If a measurement is not known yet, leave it and carry on. Sizes can be measured on the visit.</p>
            </div>
            <ServiceQuestions form={form} setForm={setFormDirty} problems={fieldErrors} clearProblem={clearProblem} measure={measure} addOns={false} />
            <div className="review-actions">
              {error !== null ? <p className="form-alert" role="alert">{error}</p> : null}
              <button type="button" className="review-back" onClick={onSkip} disabled={busy}>Skip for now</button>
              <button type="submit" className="review-submit" disabled={busy}>{busy ? "Saving…" : "Save answers"} <ArrowRight strokeWidth={2} aria-hidden="true" /></button>
            </div>
          </div>
        </form>
      </div>

      {leaving && <LeaveDialog onStay={() => setLeaving(false)} onDiscard={onSkip} />}
    </div>,
    document.body,
  );
}

/** "Skip these questions?": focus goes in, stays in and returns to what opened it. */
function LeaveDialog({ onStay, onDiscard }: { onStay: () => void; onDiscard: () => void }) {
  const box = useDialogFocus();
  return (
    <div className="nrf-leave" role="alertdialog" aria-modal="true" aria-labelledby="lqf-leave-title" tabIndex={-1} ref={box}>
      <div>
        <h2 id="lqf-leave-title">Skip these questions?</h2>
        <p>The answers typed here will not be saved.</p>
        <div>
          <button type="button" className="review-back" onClick={onStay}>Keep editing</button>
          <button type="button" className="nrf-leave__go" onClick={onDiscard}>Skip</button>
        </div>
      </div>
    </div>
  );
}
