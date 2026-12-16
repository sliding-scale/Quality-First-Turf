import {
  areaPlaces,
  decimalInput,
  emptySection,
  withAreas,
  type AreaDraft,
  emailInput,
  canonicalService,
  emptyDiscovery,
  grassService,
  grassWork,
  grassWorkFromTypes,
  needsQuestions,
  normalizeDemoChoices,
  phoneInput,
  orderServices,
  projectBudgets,
  projectGoals,
  projectSizes,
  projectTimelines,
  projectScopes,
  projectTypes,
  yardPlaces,
  requiredContact,
  services,
  soilCondition,
  zipInput,
  type CustomerType,
  type DiscoveryState,
} from "@/convex/shared/discovery";
import { serviceAnswersFromDraft } from "@/convex/shared/serviceQuestions";

const storageKey = "qft-discovery-draft";
const draftVersion = 1;
const draftMaxAgeMs = 24 * 60 * 60 * 1000;

// Drafts saved before the spelling fixes still carry the old option names.
const legacySpellings: [string, string][] = [
  ["Entertaintment", "Entertainment"],
  ["Turf Stip", "Turf Strip"],
];

/** "property" is the first page, "Your details and project" (it was two pages until 2026-11-20; a draft saved on the old second page opens it).
 *  "choice" asks whether the customer picks services or has a professional reach out. */
export type DiscoveryStep = "property" | "choice" | "services" | "details" | "confirmation";

export type DiscoveryDraft = {
  step: DiscoveryStep;
  form: DiscoveryState;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mapValues(record: Record<string, string>, clean: (value: string) => string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) result[key] = clean(value);
  return result;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") result[key] = item;
  }
  return result;
}

function stringListRecord(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};
  const result: Record<string, string[]> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!Array.isArray(item)) continue;
    result[key] = item.filter((entry): entry is string => typeof entry === "string");
  }
  return result;
}

function yesNo(value: unknown): "" | "yes" | "no" {
  return value === "yes" || value === "no" ? value : "";
}

function yesNoRecord(value: unknown): Record<string, "" | "yes" | "no"> {
  if (!isRecord(value)) return {};
  const result: Record<string, "" | "yes" | "no"> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = yesNo(item);
  }
  return result;
}

const knownServices = new Set<string>(services);

function formFrom(value: unknown): DiscoveryState {
  const blank = emptyDiscovery();
  if (!isRecord(value)) return blank;
  const customerType: CustomerType | "" =
    value.customerType === "Contractor"
      ? "Contractor"
      : value.customerType === "Homeowner"
        ? "Homeowner"
        : value.customerType === ""
          ? ""
          : "Homeowner";
  const savedServices = Array.isArray(value.services)
    ? [
        ...new Set(
          value.services
            .filter((item): item is string => typeof item === "string")
            .map((item) => canonicalService(item))
            .filter((item) => knownServices.has(item)),
        ),
      ]
    : [];
  const installTypes = remapServiceKeys(stringListRecord(value.installTypes));
  const savedWork = grassWork(value.grassWork);
  return withAreas(normalizeDemoChoices({
    ...blank,
    firstName: text(value.firstName),
    lastName: text(value.lastName),
    phone: phoneInput(text(value.phone)),
    email: emailInput(text(value.email)),
    street1: text(value.street1),
    street2: text(value.street2),
    city: text(value.city),
    state: text(value.state),
    zip: zipInput(text(value.zip)),
    customerType,
    services: orderServices(savedServices),
    installTypes,
    areaNames: remapKeyed(stringRecord(value.areaNames)),
    areas: areasFrom(value.areas),
    replacementInstall: remapKeyed(stringRecord(value.replacementInstall)),
    product: remapKeyed(stringRecord(value.product)),
    addOns: remapServiceKeys(stringListRecord(value.addOns)),
    addOnQuantity: remapKeyed(mapValues(stringRecord(value.addOnQuantity), decimalInput)),
    lightingQuantity: remapKeyed(mapValues(stringRecord(value.lightingQuantity), decimalInput)),
    areaKnown: yesNoRecord(value.areaKnown),
    squareFeet: squareFeetFrom(value),
    length: mapValues(stringRecord(value.length), decimalInput),
    width: mapValues(stringRecord(value.width), decimalInput),
    lengthKnown: yesNo(value.lengthKnown),
    linearFeet: decimalInput(text(value.linearFeet)),
    soil: soilCondition(value.soil),
    notes: stringRecord(value.notes),
    grassWork: savedWork || grassWorkFromTypes(installTypes[grassService] ?? []),
    project: projectFrom(value.project),
    where: whereFrom(value.where),
    wantsCall: value.wantsCall === true,
    ...serviceAnswersFromDraft(value),
  }));
}

function oneOf(options: readonly { value: string }[], value: unknown): string {
  return options.find((option) => option.value === value)?.value ?? "";
}

function projectFrom(value: unknown): DiscoveryState["project"] {
  if (!isRecord(value)) return { type: "", scope: [], size: "", goal: "", timeline: "", budget: "" };
  const scope = Array.isArray(value.scope) ? value.scope.filter((item) => (projectScopes as readonly unknown[]).includes(item)) : [];
  return {
    type: oneOf(projectTypes, value.type),
    scope: [...new Set(scope as string[])],
    size: oneOf(projectSizes, value.size),
    goal: oneOf(projectGoals, value.goal),
    timeline: oneOf(projectTimelines, value.timeline),
    budget: oneOf(projectBudgets, value.budget),
  };
}

function whereFrom(value: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [service, places] of Object.entries(stringListRecord(value))) {
    if (!knownServices.has(service)) continue;
    const kept = yardPlaces.filter((place) => places.includes(place));
    if (kept.length > 0) result[service] = [...kept];
  }
  return result;
}

function areasFrom(value: unknown): Record<string, AreaDraft[]> {
  if (!isRecord(value)) return {};
  const result: Record<string, AreaDraft[]> = {};
  for (const [key, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const areas: AreaDraft[] = [];
    list.forEach((item, index) => {
      if (!isRecord(item)) return;
      const sections = Array.isArray(item.sections)
        ? item.sections.filter(isRecord).map((section) => ({
            length: decimalInput(text(section.length)),
            width: decimalInput(text(section.width)),
            size: decimalInput(text(section.size)),
          }))
        : [];
      areas.push({
        id: `a${index + 1}`,
        place: areaPlaces.find((place) => place === item.place) ?? "",
        other: text(item.other).slice(0, 60),
        sections: sections.length > 0 ? sections.slice(0, 20) : [emptySection()],
      });
    });
    if (areas.length > 0) result[remapServiceKey(key)] = areas.slice(0, 20);
  }
  return result;
}

function remapServiceKey(key: string): string {
  return key.replaceAll("Artificial Grass Installation", grassService);
}

function remapKeyed(record: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) result[remapServiceKey(key)] = value;
  return result;
}

function remapServiceKeys(record: Record<string, string[]>): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(record)) {
    const next = remapServiceKey(key);
    result[next] = [...(result[next] ?? []), ...value];
  }
  return result;
}

function squareFeetFrom(value: Record<string, unknown>): Record<string, string> {
  const squareFeet = mapValues(stringRecord(value.squareFeet), decimalInput);
  const lengths = mapValues(stringRecord(value.length), decimalInput);
  const widths = mapValues(stringRecord(value.width), decimalInput);
  for (const [key, length] of Object.entries(lengths)) {
    if ((squareFeet[key] ?? "") !== "") continue;
    const area = Number(length) * Number(widths[key] ?? "");
    if (Number.isFinite(area) && area > 0) squareFeet[key] = String(area);
  }
  const installTypes = stringListRecord(value.installTypes);
  for (const service of ["Demo", "Putting Green"]) {
    const legacy = squareFeet[service];
    if (legacy === undefined || legacy === "") continue;
    for (const type of installTypes[service] ?? []) {
      if ((squareFeet[type] ?? "") === "") squareFeet[type] = legacy;
    }
  }
  return squareFeet;
}

function stepFor(step: unknown, form: DiscoveryState): DiscoveryStep {
  const requested: DiscoveryStep =
    step === "choice" || step === "services" || step === "details" ? step : "property";
  if (requested !== "property" && requiredContact(form) !== null) return "property";
  if (requested === "details" && !needsQuestions(form.services)) {
    return form.services.length > 0 ? "services" : "choice";
  }
  return requested;
}

export function readDiscoveryDraft(): DiscoveryDraft | null {
  try {
    let raw = window.localStorage.getItem(storageKey);
    if (raw === null) return null;
    for (const [from, to] of legacySpellings) raw = raw.replaceAll(from, to);
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    // Contact details sit in this draft, so it expires instead of lingering on a shared device.
    if (typeof parsed.savedAt === "number" && Date.now() - parsed.savedAt > draftMaxAgeMs) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    const form = formFrom(parsed.form);
    return { form, step: stepFor(parsed.step, form) };
  } catch {
    return null;
  }
}

export function writeDiscoveryDraft(draft: DiscoveryDraft) {
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({ ...draft, version: draftVersion, savedAt: Date.now() }),
    );
  } catch {
    // Private mode or a full quota: the form still works, it just won't be restored.
  }
}

export function clearDiscoveryDraft() {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Nothing stored.
  }
}
