"use client";

/* Add a service on the Visit tab (D-181): the customer form's Services and Questions pages, full screen in the forms' look, as in New
   Request (D-079). The services already on the visit are shown chosen and cannot be taken off here; the questions are asked for the new ones
   only, filled in from the request where the customer answered them. Nothing is saved here: the new services land on the worksheet as
   locations (with the sizes given), add-ons and answers, and the visit's own Save keeps them, so the salesperson-and-Admins rule and the
   Activity entry of D-172 stay on the server. Styles: app/intake.css (generated) and app/intake-flow.css, inside the .nrf wrapper. */

import { ArrowRight, X } from "lucide-react";
import localFont from "next/font/local";
import Image from "next/image";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fromForm, measuredOf, sizeProblems, sizesKey, type FormPayload, type SiteAnswer } from "@/convex/crm/lib/siteServices";
import type { AddOn } from "@/convex/crm/lib/visitAddOns";
import type { VisitAreaInput } from "@/convex/crm/lib/visitData";
import {
  areaPlaces, type AreaDraft, buildDiscovery, type DiscoveryState, emptyArea, emptyDiscovery, hasFollowUp,
  needsQuestions, orderServices, projectToForm, serviceIncludes, serviceLabel, services, type SavedProject,
} from "@/convex/shared/discovery";
import { measureOf } from "@/lib/visit-drafts";
import { AreaPlanner } from "./area-planner";
import { useDialogFocus } from "../use-dialog-focus";
import { blockEnterSubmit } from "./inputs";
import { ServiceQuestions } from "./sections";
import ServiceBoard from "./service-board";
import { transitionStep } from "./step-transition";
import "@/app/intake.css";
import "@/app/intake-flow.css";

// The forms app's fonts (SIL OFL), kept in app/fonts so a build never has to reach Google Fonts (user, 2026-12-21).
const plex = localFont({ variable: "--font-plex", src: [{ path: "../../app/fonts/ibm-plex-sans-variable-latin.woff2", weight: "400 700", style: "normal" }] });
const dmSans = localFont({ variable: "--font-dm-sans", src: [{ path: "../../app/fonts/dm-sans-variable-latin.woff2", weight: "100 1000", style: "normal" }] });

type Step = "services" | "details";
const STEPS: { id: Step; label: string }[] = [
  { id: "services", label: "Services" },
  { id: "details", label: "Questions" },
];

/** The customer form's request as the Visit tab has it: its answers, without the contact details. */
export type RequestForm = Pick<SavedProject, "services" | "products" | "answers" | "notes" | "measurements">;
export type AddedServices = { services: string[]; areas: VisitAreaInput[]; addOns: AddOn[]; answers: SiteAnswer[] };

/** The form checks the contact details too; they are not asked here and nothing of them is kept, so it is given a valid stand-in. */
const STAND_IN = { firstName: "Site", lastName: "Visit", phone: "2135550100", email: "visit@example.com", street1: "Main St", street2: "", city: "Los Angeles", state: "California", zip: "90001" };

/** A service the customer form does not measure, with the places it was told, as one location per place to size (D-183). */
function yardsFrom(places: string[]): AreaDraft[] {
  const known = places.filter((p) => (areaPlaces as readonly string[]).includes(p));
  return known.map((place, i) => ({ ...emptyArea(`a${i + 1}`), place: place as AreaDraft["place"] }));
}

/** The request's answers as the form's state, with no service chosen yet; answers the visit already has for a service stand in for the form's. */
function startingForm(request: RequestForm | null, site: SiteAnswer[]): DiscoveryState {
  const answers = [...(request?.answers ?? []).filter((a) => !site.some((s) => s.question === a.question)), ...site];
  const { form } = request || site.length ? projectToForm({ ...STAND_IN, services: request?.services ?? [], products: request?.products ?? [], answers, notes: request?.notes ?? "", measurements: request?.measurements ?? [] }) : { form: emptyDiscovery() };
  return { ...form, services: [], wantsCall: false };
}

export function AddServiceFlow({ onVisit, mayAdd, request, siteAnswers, onDone, onClose }: {
  /** The services already on the visit. */
  onVisit: string[];
  /** Whether this person may add the service (the salesperson and Admins add any; others only put back one the visit had). */
  mayAdd: (service: string) => boolean;
  request: RequestForm | null;
  siteAnswers: SiteAnswer[];
  onDone: (added: AddedServices) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>("services");
  const [form, setForm] = useState<DiscoveryState>(() => startingForm(request, siteAnswers));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  /** The sizes of services the customer form does not measure, asked here (D-183). */
  const [sizes, setSizes] = useState<Record<string, AreaDraft[]>>({});
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [mounted, setMounted] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const focusFirstError = useRef(false);

  // The flow is drawn over the whole CRM, so the page behind it must not scroll.
  useEffect(() => {
    // The wrapper is put on document.body, which only exists in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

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
  }, [fieldErrors, error, step]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !leaving) close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  });

  if (!mounted) return null;

  const had = new Set(onVisit);
  const picked = form.services;
  const askQuestions = needsQuestions(picked);

  function go(next: Step) {
    transitionStep(step, next, () => {
      setError(null);
      setStep(next);
      scroller.current?.scrollTo(0, 0);
    }, STEPS.map((x) => x.id));
  }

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

  function toggle(service: string) {
    if (had.has(service)) { setStatus(`${serviceLabel(service)} is already on this visit. Take it off on the worksheet.`); return; }
    if (!mayAdd(service)) { setStatus("Only the assigned salesperson or an Admin can add a service."); return; }
    setStatus("");
    if (!form.services.includes(service) && !hasFollowUp(service) && !(service in sizes)) setSizes((all) => ({ ...all, [service]: yardsFrom(form.where[service] ?? []) }));
    setFormDirty((current) => ({
      ...current,
      services: orderServices(current.services.includes(service) ? current.services.filter((s) => s !== service) : [...current.services, service]),
    }));
    clearProblem("services");
    setError(null);
  }

  /** Checks the new services' answers as the customer form does, then hands them to the worksheet. */
  function finish() {
    const bad = sizeProblems(sizes, picked);
    if (Object.keys(bad).length > 0) {
      if (step !== "details") go("details");
      showProblems(bad, Object.values(bad)[0]);
      return;
    }
    const built = buildDiscovery({ ...form, ...STAND_IN, wantsCall: false }, { customer: true, onSite: true });
    if (built.error !== null || built.payload === null) {
      if (step !== "details") go("details");
      showProblems(built.fieldId !== null && built.error !== null ? { [built.fieldId]: built.error } : {}, built.error);
      return;
    }
    setFieldErrors({});
    const payload: FormPayload = built.payload;
    // A service the answers add by themselves (2" conduit from Underground for lighting wire under concrete, D-240) comes along too.
    const brought = [...new Set([...picked, ...built.payload.services.filter((s) => !onVisit.includes(s))])];
    const added = fromForm(payload, brought, `site${Date.now().toString(36)}-`, measuredOf(sizes, picked));
    onDone({ services: brought, ...added });
  }

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "services") {
      if (picked.length === 0) return showProblems({ services: "Choose a service that is not on the visit yet." }, "Choose a service that is not on the visit yet.");
      setFieldErrors({});
      if (askQuestions) return go("details");
    }
    finish();
  }

  function close() {
    if (dirty) setLeaving(true);
    else onClose();
  }

  /** The sizes of a service the customer form does not measure, measured the worksheet's way (D-177): its places in the yard are the
   *  locations, so the form's "Where in your yard?" answer is taken from them. */
  function measure(service: string) {
    const how = measureOf({ service, installType: "", product: "" });
    return (
      <section className="review-card">
        <AreaPlanner
          areaKey={sizesKey(service)}
          areas={sizes[service] ?? []}
          linear={how === "length"}
          counted={how === "count"}
          worksheetWords
          problems={fieldErrors}
          clearProblem={clearProblem}
          onChange={(next) => {
            setDirty(true);
            setSizes((all) => ({ ...all, [service]: next }));
            const places = [...new Set(next.map((y) => y.place).filter((p) => p !== ""))];
            setForm((current) => ({ ...current, where: { ...current.where, [service]: places } }));
          }}
        />
      </section>
    );
  }

  const shown = STEPS.filter((s) => s.id !== "details" || askQuestions || picked.length === 0);
  const at = shown.findIndex((s) => s.id === step);
  const lastStep = step === "details" || !askQuestions;
  const chosenText = picked.length === 0 ? "Nothing new chosen yet." : `Adding: ${picked.map(serviceLabel).join(", ")}`;

  return createPortal(
    <div ref={scroller} className={`nrf ${plex.variable} ${dmSans.variable}`} role="dialog" aria-modal="true" aria-label="Add a service">
      <div className="intake">
        <header className="intake-header">
          <span className="brand-mark">
            <Image className="brand-mark__logo" src="/brand/logo-mark.png" alt="Quality First Turf" width={771} height={605} priority />
          </span>
          <nav className="nrf-steps" aria-label="Add a service progress">
            <ol>
              {shown.map((s, i) => {
                const state = i < at ? "done" : i === at ? "current" : "todo";
                const inner = (
                  <>
                    <span className="nrf-steps__bar" />
                    <span className="nrf-steps__label">{state === "done" && <span className="visually-hidden">Completed: </span>}{s.label}</span>
                  </>
                );
                return (
                  <li key={s.id} className={`is-${state}`} aria-current={state === "current" ? "step" : undefined}>
                    {state === "done" ? <button type="button" onClick={() => go(s.id)}>{inner}</button> : <span>{inner}</span>}
                  </li>
                );
              })}
            </ol>
          </nav>
          <button type="button" className="nrf-close" onClick={close} aria-label="Close and go back to the visit"><X size={20} aria-hidden="true" /> <span>Close</span></button>
        </header>

        {step === "services" && (
          <form className="services-page" onSubmit={next} noValidate>
            <div className="services-copy">
              <h1>Which services does<span className="services-copy__break">the client want?</span></h1>
              <p className="services-copy__sub">Choose the services to add. The ones already on the visit are ticked.</p>
            </div>
            <div id="services">
              {fieldErrors.services ? <p id="services-error" className="field-error" role="alert">{fieldErrors.services}</p> : null}
              <ServiceBoard
                invalid={Boolean(fieldErrors.services)}
                describedBy="services-error"
                cards={services.map((s) => ({
                  label: serviceLabel(s), selected: had.has(s) || picked.includes(s), includes: serviceIncludes(s),
                  ...(had.has(s) ? { locked: "On the visit" } : {}),
                }))}
                onToggle={(i) => toggle(services[i])}
              />
            </div>
            <div className="services-dock">
              <p className="services-status" aria-live="polite">{status || chosenText}</p>
              <div className="services-actions">
                {error !== null && error !== fieldErrors.services ? <p className="form-alert" role="alert">{error}</p> : null}
                <button type="button" className="services-back" onClick={close}>Cancel</button>
                <button type="submit" className="services-continue">{lastStep ? "Add to the visit" : "Continue"} <ArrowRight strokeWidth={2} aria-hidden="true" /></button>
              </div>
            </div>
          </form>
        )}

        {step === "details" && (
          <form className="review-page" onSubmit={next} onKeyDown={blockEnterSubmit} noValidate>
            <div className="review-stage">
              <div className="review-intro">
                <h1>A few questions</h1>
                <p>If a measurement is not known yet, leave it and carry on. Sizes can be measured on the worksheet.</p>
              </div>
              <ServiceQuestions form={form} setForm={setFormDirty} problems={fieldErrors} clearProblem={clearProblem} measure={measure} addOns={false} />
              <div className="review-actions">
                {error !== null ? <p className="form-alert" role="alert">{error}</p> : null}
                <button type="button" className="review-back" onClick={() => go("services")}>Back</button>
                <button type="submit" className="review-submit">Add to the visit <ArrowRight strokeWidth={2} aria-hidden="true" /></button>
              </div>
            </div>
          </form>
        )}
      </div>

      {leaving && <LeaveDialog onStay={() => setLeaving(false)} onDiscard={onClose} />}
    </div>,
    document.body,
  );
}

/** "Leave without adding?": focus goes in, stays in and returns to what opened it. */
function LeaveDialog({ onStay, onDiscard }: { onStay: () => void; onDiscard: () => void }) {
  const box = useDialogFocus();
  return (
    <div className="nrf-leave" role="alertdialog" aria-modal="true" aria-labelledby="asf-leave-title" tabIndex={-1} ref={box}>
      <div>
        <h2 id="asf-leave-title">Leave without adding?</h2>
        <p>The services and answers chosen here will not be added to the visit.</p>
        <div>
          <button type="button" className="review-back" onClick={onStay}>Keep editing</button>
          <button type="button" className="nrf-leave__go" onClick={onDiscard}>Discard</button>
        </div>
      </div>
    </div>
  );
}
