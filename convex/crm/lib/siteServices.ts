/* Services added on site through the customer form's Services and Questions pages (D-181). The form's answers for those services become
   the worksheet's locations (one per installation type and yard, with the sizes given), its add-ons, and the answers the quote planner
   reads beside the customer form's own. The customer form's rows are never changed: the answers are kept on the visit. Pure TypeScript, so
   the Visit tab and the backend share it. */

import { areaLabels, areaSizeId, type AreaDraft, fieldIdFor, grassService, hasFollowUp, installTypes, services, serviceLabel, workedSize } from "../../shared/discovery";
import { soilForPricedType } from "../../shared/serviceQuestions";
import { choiceForLabel, productOf } from "./formChoices";
import { addOnsFromAnswers, type AddOn } from "./visitAddOns";
import { soils, type VisitAreaInput } from "./visitData";

type Answer = { question: string; value: string };
/** One answer the customer form's questions got on site, and the service it belongs to. */
export type SiteAnswer = { service: string; question: string; value: string };
type Measurement = {
  label: string; length: number | null; width: number | null; squareFeet: number | null; linearFeet: number | null; service?: string; installType?: string;
};
export type FormPayload = { answers: Answer[]; products: string[]; measurements: Measurement[] };
/** Sizes asked on the Add a service pages for a service the customer form does not measure (D-183): each location with its areas. */
export type MeasuredLocation = { label: string; sections: { length: number | null; width: number | null; size: number | null }[] };

export const MAX_SITE_ANSWERS = 300;
const MAX_TEXT = 500;

/** Grass questions are asked under the installation type ("Deluxe product") or the work, not the service's name. */
const grassPrefixes = [...installTypes[grassService], "Artificial Grass Replacement", "Artificial Grass Repair", "Artificial Grass Installation"];

/** Which of `among` an answer belongs to, or "" (the contact and project answers belong to none). */
export function answerService(question: string, among: readonly string[]): string {
  const hit = [...among].sort((a, b) => b.length - a.length).find((s) => question.startsWith(`${s} `));
  if (hit) return hit;
  if (among.includes(grassService) && grassPrefixes.some((p) => question.startsWith(`${p} `))) return grassService;
  return "";
}

const isAddOn = (q: string) => q.endsWith(" add-on") || q.endsWith(" add-on quantity");

/** A location's name as a place: "" when it is only the installation type or the service standing in for one ("Budget Friendly",
 *  "Budget Friendly job", "Pavers"), as the customer form names a measurement it was given no place for (D-227). */
export function placeName(label: string, service: string, installType: string): string {
  const l = label.trim().toLowerCase();
  const stand = [installType, installType && `${installType} job`, service, service && serviceLabel(service)].filter((n) => n.trim() !== "");
  return l === "" || stand.some((n) => n.trim().toLowerCase() === l) ? "" : label;
}

/** The worksheet's share of what the form gave for the services added on site: new locations, add-ons, and the other answers. Every added
 *  service gets at least one location, so its card shows on the worksheet even with nothing measured. `idPrefix` keeps the ids unique. */
export function fromForm(payload: FormPayload, added: readonly string[], idPrefix: string, measured: Record<string, MeasuredLocation[]> = {}): { areas: VisitAreaInput[]; addOns: AddOn[]; answers: SiteAnswer[] } {
  const { answers, measurements } = payload;
  const values = (question: string) => answers.filter((a) => a.question === question).map((a) => a.value);
  const areas: VisitAreaInput[] = [];
  const taken = new Set<Measurement>();
  for (const service of services.filter((s) => added.includes(s))) {
    const types = hasFollowUp(service) ? values(`${service} install type`) : [];
    // Underground added by itself for lighting wire under concrete (D-240) was never asked where: it runs where the lights go.
    const own = values(`${service} location`);
    const places = own.length === 0 && service === "Underground" ? values("Low Voltage Lighting location") : own;
    for (const installType of types.length ? types : [""]) {
      const mine = measurements.filter((m) => {
        if (taken.has(m)) return false;
        if (m.service !== undefined) return m.service === service && (m.installType ?? "") === installType;
        if (service === "Underground") return m.label === "Underground";
        if (m.label === installType || m.label === `${installType} job`) return true;
        const choice = choiceForLabel(answers, m.label);
        return choice !== null && choice.service === service && choice.installType === installType;
      });
      // Underground has one length for all its types, as the customer form prices it.
      if (service !== "Underground") for (const m of mine) taken.add(m);
      const product = service === "Underground"
        // The services breakdown asks the soil for each run (D-240); an older request has one soil for all.
        ? (soilForPricedType(answers, installType) || (values("Underground soil").find((s) => (soils as readonly string[]).includes(s)) ?? ""))
        : installType ? productOf({ answers, products: payload.products }, service, installType) : "";
      // A location the customer gave no place name keeps a blank name for the salesperson to fill in (D-227), never the type or service.
      const named = (label: string) => placeName(label, service, installType) || (places[0] ?? "");
      const base = (label: string) => ({ id: `${idPrefix}${areas.length}`, label: named(label).slice(0, 80), service, installType, product, notes: "", photoIds: [] });
      const sizeOf = (m: Measurement) => m.squareFeet ?? m.linearFeet;
      if (service === "Low Voltage Lighting" || (service === grassService && (installType === "Artificial Grass Repair" || installType === "Artificial Grass Replacement"))) {
        // Measured for the whole location: one quantity (the lighting count or length, or the job's size).
        const said = service === "Low Voltage Lighting" ? values(`${service} quantity`).find((v) => v.startsWith(`${installType}: `))?.slice(installType.length + 2) : undefined;
        const sizes = mine.map(sizeOf).filter((n): n is number => n !== null && n > 0);
        const quantity = said !== undefined && Number(said) > 0 ? Number(said) : sizes.length ? sizes.reduce((x, y) => x + y, 0) : null;
        areas.push({ ...base(""), length: null, width: null, quantity });
        continue;
      }
      // Locations measured on the Add a service pages (D-183) are taken as they were given.
      const given = installType === "" ? (measured[service] ?? []) : [];
      if (given.length > 0) {
        for (const g of given) {
          const loc = base(g.label);
          const sections = (g.sections.length ? g.sections : [{ length: null, width: null, size: null }])
            .map((x, i) => ({ id: `${loc.id}s${i}`, name: "", ...x, photoIds: [] }));
          areas.push({ ...loc, length: null, width: null, quantity: null, sections });
        }
        continue;
      }
      // Nothing measured: one location, or for a service with no installation types, one per place in the yard the form was told.
      const targets: { m: Measurement | null; label: string }[] = mine.length ? mine.map((m) => ({ m, label: m.label }))
        : installType === "" && places.length > 1 ? places.map((label) => ({ m: null, label })) : [{ m: null, label: "" }];
      for (const { m, label } of targets) {
        const loc = base(label);
        const both = m !== null && m.length !== null && m.width !== null;
        const size = m ? sizeOf(m) : null;
        areas.push({
          ...loc, length: null, width: null, quantity: null,
          sections: [{ id: `${loc.id}s`, name: "", length: both ? m.length : null, width: both ? m.width : null, size: both ? null : size, photoIds: [] }],
        });
      }
    }
  }
  const addOns = addOnsFromAnswers(answers).filter((x) => answerService(x.question, added) !== "");
  const kept: SiteAnswer[] = answers
    .filter((a) => !isAddOn(a.question))
    .map((a) => ({ service: answerService(a.question, added), question: a.question, value: a.value }))
    .filter((a) => a.service !== "");
  return { areas, addOns, answers: kept };
}

/** The customer form's answers with each service answered on site taking that service's answers from the visit instead. */
export function withSiteAnswers(formAnswers: Answer[], site: readonly SiteAnswer[]): Answer[] {
  if (site.length === 0) return formAnswers;
  const covered = [...new Set(site.map((a) => a.service))];
  return [...formAnswers.filter((a) => answerService(a.question, covered) === ""), ...site.map(({ question, value }) => ({ question, value }))];
}

/** Only the answers of services still on the visit: a service taken off takes its answers with it. */
export const siteAnswersFor = (site: readonly SiteAnswer[], areas: readonly { service: string }[]) => {
  const on = new Set(areas.map((a) => a.service));
  return site.filter((a) => on.has(a.service));
};

export function checkSiteAnswers(site: readonly SiteAnswer[]): string | null {
  if (site.length > MAX_SITE_ANSWERS) return "The visit has too many answers. Remove a service and add it again.";
  for (const a of site) {
    if (!(services as readonly string[]).includes(a.service)) return "An answer belongs to a service that does not exist.";
    if (a.question.length > MAX_TEXT || a.value.length > MAX_TEXT || answerService(a.question, [a.service]) !== a.service) return "An answer could not be read. Add the service again.";
  }
  return null;
}

/** The answers given on site as labelled rows for the request's overview (D-181): the services first, then each question once with its
 *  answers joined, in the order they were given. */
export function siteFields(site: readonly SiteAnswer[]): { label: string; value: string }[] {
  if (site.length === 0) return [];
  const rows: { label: string; value: string }[] = [{ label: "Services", value: [...new Set(services.filter((s) => site.some((a) => a.service === s)))].map(serviceLabel).join(", ") }];
  const byQuestion = new Map<string, string[]>();
  for (const a of site) byQuestion.set(a.question, [...(byQuestion.get(a.question) ?? []), a.value]);
  for (const [question, values] of byQuestion) rows.push({ label: question.startsWith("Demo ") ? `Demolition ${question.slice(5)}` : question, value: [...new Set(values)].join(", ") });
  return rows;
}

/** The field id prefix of a service's sizes on the Add a service pages (D-183). */
export const sizesKey = (service: string) => fieldIdFor("measure", service);

/** What is wrong with the sizes typed for these services, by the planner's field id: half an L x W, or a 0. */
export function sizeProblems(sizes: Record<string, AreaDraft[]>, picked: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const service of picked.filter((s) => !hasFollowUp(s))) {
    for (const yard of sizes[service] ?? []) {
      yard.sections.forEach((x, at) => {
        const id = areaSizeId(sizesKey(service), yard.id, at);
        const half = (x.length.trim() === "") !== (x.width.trim() === "");
        const zero = [x.length, x.width, x.size].some((v) => v.trim() !== "" && !(Number(v) > 0));
        if (half) out[id] = `Enter both length and width for ${serviceLabel(service)}, or neither.`;
        else if (zero) out[id] = `Sizes for ${serviceLabel(service)} must be more than 0.`;
      });
    }
  }
  return out;
}

/** The sizes as the worksheet's locations: a location nobody placed or sized is left out. */
export function measuredOf(sizes: Record<string, AreaDraft[]>, picked: string[]): Record<string, MeasuredLocation[]> {
  const out: Record<string, MeasuredLocation[]> = {};
  for (const service of picked.filter((s) => !hasFollowUp(s))) {
    const list = (sizes[service] ?? []).filter((y) => y.place !== "" || y.sections.some((x) => x.size.trim() !== "" || x.length.trim() !== ""));
    const labels = areaLabels(list, serviceLabel(service));
    out[service] = list.map((y, i) => ({
      label: labels[i],
      sections: y.sections.map((x) => (workedSize(x) !== null
        ? { length: Number(x.length), width: Number(x.width), size: null }
        : { length: null, width: null, size: Number(x.size) > 0 ? Number(x.size) : null })),
    }));
  }
  return out;
}

