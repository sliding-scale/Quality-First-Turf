/* The quote planner's input for a visit saved in the CRM (D-172). The shared planner reads the services and their questions from the
   customer form; a visit may add services, change an installation type or measure under its own location names, so those are taken from the
   worksheet's locations here. The planner itself is shared with the live forms app and is not changed. Pure TypeScript. */

import { findCatalogueItem } from "../../shared/catalogue";
import { canonicalService, grassService, hasFollowUp, productsFor, services, turfInstallTypes } from "../../shared/discovery";
import { planQuoteLines, type PlannedLine, type QuoteProject } from "../../shared/quoteLines";
import { soils } from "./visitData";

type Area = QuoteProject["workAreas"][number] & { product?: string };
type Form = Omit<QuoteProject, "workAreas">;

const lighting = "Low Voltage Lighting";

const unique = (list: string[]) => [...new Set(list.filter((s) => s !== ""))];
const sizeOf = (a: Area) => a.quantity ?? (a.length !== null && a.width !== null ? a.length * a.width : null);
const total = (areas: Area[]) => areas.reduce((sum, a) => sum + (sizeOf(a) ?? 0), 0);

export function planVisitQuote(form: Form, workAreas: Area[]): { lines: PlannedLine[]; missing: string | null } {
  const areas = workAreas.map((a) => (a.service ? { ...a, service: canonicalService(a.service) } : a));
  const onVisit = unique(areas.map((a) => a.service ?? "")).filter((s) => (services as readonly string[]).includes(s));
  let answers = form.answers;
  const values = (question: string) => answers.filter((a) => a.question === question).map((a) => a.value);

  for (const service of onVisit.filter(hasFollowUp)) {
    const own = areas.filter((a) => a.service === service);
    const types = unique(own.map((a) => a.installType ?? ""));
    if (types.length === 0) continue;
    const questions = service === grassService ? [`${grassService} install type`, "Artificial Grass Installation install type"] : [`${service} install type`];
    // With every location typed, the worksheet says which types there are. Lighting sold by the piece may have no location, so its stay.
    const replace = service !== lighting && own.every((a) => a.installType);
    const kept = replace ? [] : questions.flatMap(values);
    answers = [...answers.filter((a) => !questions.includes(a.question)), ...unique([...kept, ...types]).map((value) => ({ question: questions[0], value }))];
  }

  const lit = areas.filter((a) => a.service === lighting && a.installType);
  for (const type of unique(lit.map((a) => a.installType!))) {
    const quantity = total(lit.filter((a) => a.installType === type));
    if (quantity <= 0) continue;
    const question = `${lighting} quantity`;
    answers = [...answers.filter((a) => !(a.question === question && a.value.startsWith(`${type}: `))), { question, value: `${type}: ${quantity}` }];
  }

  // A replacement added on site was never asked which turf goes in; the product picked says it.
  const newTurf = "Artificial Grass Replacement new installation";
  if (values(newTurf).length === 0) {
    const product = values("Artificial Grass Replacement product")[0];
    const type = product ? turfInstallTypes.find((t) => productsFor(grassService, t).some((p) => p.name === product)) : undefined;
    if (type) answers = [...answers, { question: newTurf, value: type }];
  }

  const gaps: string[] = [];
  const lines: PlannedLine[] = [];
  const customerType = values("Customer type")[0];

  // Underground is priced here, each type by its own locations; the planner would give every type the same length.
  const underground = areas.filter((a) => a.service === "Underground" && a.installType);
  if (underground.length > 0 && (customerType === "Homeowner" || customerType === "Contractor")) {
    const isSoil = (p: string) => (soils as readonly string[]).includes(p);
    const shared = underground.map((a) => a.product ?? "").find(isSoil) ?? values("Underground soil")[0] ?? "";
    if (!isSoil(shared)) gaps.push("Soil is still missing for Underground.");
    for (const installType of unique(underground.map((a) => a.installType!))) {
      const quantity = total(underground.filter((a) => a.installType === installType));
      if (quantity <= 0) { gaps.push(`Length is still missing for ${installType}.`); continue; }
      // Each run is priced on its own soil when its location has one (the services breakdown asks it per run, D-240).
      const soil = underground.filter((a) => a.installType === installType).map((a) => a.product ?? "").find(isSoil) ?? shared;
      if (!isSoil(soil)) continue;
      const item = findCatalogueItem({ customerType, service: "Underground", installType, soil });
      if (item) lines.push({ name: item.name, quantity });
      else gaps.push(`No catalogue item for Underground / ${installType} / ${soil}.`);
    }
  }

  const priced = underground.length > 0;
  const planServices = unique([...form.services.map(canonicalService), ...onVisit]).filter((s) => !(priced && s === "Underground"));
  // The planner finds a location by its service or type name, whatever the salesperson called it.
  const planAreas = areas.filter((a) => a.service !== lighting && !(priced && a.service === "Underground")).map((a) => {
    if (!a.service || !onVisit.includes(a.service)) return a;
    if (!hasFollowUp(a.service)) return { ...a, label: a.service };
    if (a.service === grassService || a.service === "Demo" || a.service === "Putting Green" || a.service === "Underground") return a;
    return { ...a, label: a.installType || a.label };
  });

  if (planServices.length > 0 || planAreas.length > 0 || lines.length + gaps.length === 0) {
    const planned = planQuoteLines({ ...form, answers, services: planServices, workAreas: planAreas });
    lines.push(...planned.lines);
    if (planned.missing) gaps.push(planned.missing.replace(/\bWork area /g, "Location "));
  }
  return gaps.length > 0 ? { lines: [], missing: gaps.join(" ").slice(0, 500) } : { lines, missing: null };
}
