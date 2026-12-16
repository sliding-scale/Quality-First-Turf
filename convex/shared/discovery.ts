import { isUsState } from "./usStates";
import {
  collectLighting,
  collectNaturalGrass,
  collectUnderground,
  conduitForLights,
  customerIncludes,
  emptyLighting,
  emptyNaturalGrass,
  emptyUnderground,
  fixturePricedTypes,
  microChannelDrain,
  naturalGrassLabel,
  needsConduit,
  serviceAnswersFrom,
  undergroundPricedSoil,
  type LightingAnswers,
  type NaturalGrassAnswers,
  type UndergroundAnswers,
} from "./serviceQuestions";

export const grassService = "Artificial Grass";

export const grassWorks = ["Installation", "Replacement", "Repair"] as const;

export type GrassWork = (typeof grassWorks)[number];

export function grassWork(value: unknown): GrassWork | "" {
  const match = grassWorks.find((item) => item === value);
  return match ?? "";
}

export function grassWorkFromTypes(types: string[]): GrassWork | "" {
  const hasInstall = types.some((type) => turfInstallTypes.includes(type));
  const hasReplacement = types.includes("Artificial Grass Replacement");
  const hasRepair = types.includes("Artificial Grass Repair");
  if (hasInstall) return "Installation";
  if (hasReplacement) return "Replacement";
  if (hasRepair) return "Repair";
  return "";
}

export function canonicalService(name: string): string {
  return name === "Artificial Grass Installation" ? grassService : name;
}

export const services = [
  "Demo",
  grassService,
  "Putting Green",
  "Underground",
  "Low Voltage Lighting",
  "SOD",
  "Patio Covers",
  "Concrete",
  "Retaining Walls",
  "Planter Walls",
  "Pavers",
  "Bar & Bbq",
  "Fire Pits",
  "Decomposite Granite",
  "Decorative Rock",
  "Irrigation",
  "Planting",
] as const;

export type ServiceName = (typeof services)[number];

export function orderServices(selected: readonly string[]): string[] {
  const chosen = new Set(selected);
  return services.filter((service) => chosen.has(service));
}

export function serviceLabel(service: string): string {
  if (service === "Demo") return "Demolition";
  if (service === "SOD") return naturalGrassLabel;
  return service;
}

/** What the service board's hover card lists: the customer's own choices where the services breakdown gives them (D-240). */
export function serviceIncludes(service: string): string[] | undefined {
  return customerIncludes[service] ?? installTypes[service];
}

const followUpServices = [
  "Demo",
  grassService,
  "Putting Green",
  "Underground",
  "Low Voltage Lighting",
] as const;

type ProductOption = { name: string; mark: string | null };

function marked(names: string[], mark: string | null): ProductOption[] {
  return names.map((name) => ({ name, mark }));
}

const budgetNames = [
  "Players Choice",
  "Olive Natural",
  "Cali's Finest Light",
  "Hollywood",
  "Spring Natural",
];

const standardNames = [
  "La Jolla Lush",
  "Pasadena",
  "Cali's Finest",
  "Hollywood Lush",
  "Central Park",
];

const premiumNames = [
  "Wimbledon",
  "Malibu",
  "Big Sur",
  "Monterey",
  "Sol Natural",
  "Brentwood",
  "Newport",
];

const petNames = ["Pets Choice", "Kennels Best", "Fringe"];

const budgetFriendly = marked(budgetNames, null);
const yardTurf = [...marked(standardNames, "Standard"), ...marked(premiumNames, "Premium")];
const petTurf = marked(petNames, null);
const playgroundTurf = marked(["Kids Play"], null);

const everyGrassProduct = [
  ...marked(budgetNames, "Budget Friendly"),
  ...marked(standardNames, "Standard"),
  ...marked(premiumNames, "Premium"),
  ...marked(petNames, "Pet"),
  ...marked(["Kids Play"], "Playground"),
];

const grassAddOns = [
  "Additional #16 / #20 Silica Sand",
  "Additional Pet Deodorizer",
  "Additional Camofill",
  "Additional Seam Tape",
  "Additional Weed Cloth",
  "Gopher Wire",
  "1 x 4 Bender Board",
  "2 x 4 Pressure Treated Lumber",
  "Black Aluminum Border",
  'Additional 2" of Base',
];

export const concreteRockAddOn = "Concrete / Rock";

const additionalDemo = 'Additional 2" of Demolition';
const additionalDemoRegrade = 'Additional 2" of Demolition & Regrade';

const demoAddOns: Record<string, string[]> = {
  Demolition: [concreteRockAddOn, additionalDemo],
  "Demolition & Regrade": [concreteRockAddOn, additionalDemoRegrade],
};

export const installTypeDetail: Record<string, string> = {
  Demolition:
    "Removal of natural elements like grass and vegetation. Includes haul and dump.",
  "Demolition & Regrade":
    "Removal of grass and vegetation, then reshaping and leveling the soil. Includes haul and dump.",
  '3" Drains': "Helps manage water drainage and prevent pooling.",
  '4" Drains': "Larger drainage capacity for heavy water flow.",
  [microChannelDrain]: "A tiny surface opening and a shallow channel, clean in pavers or concrete.",
  '1" Mainline': "PVC Schedule 40, 12\" deep. Primary water line for irrigation systems.",
  '3/4" Waterline': "PVC Schedule 40. Secondary waterline for irrigation.",
  "Pipe Sleeve": "PVC Schedule 40. Protects pipes when running under hardscapes.",
  '2" Conduit': "18\" deep. Electrical conduit for low voltage lighting or other utilities.",
  '3/4" Gas Line': "Gas line for fire features or outdoor appliances.",
  "Run Loose Lay Wire": "Low voltage wire run above or within the landscape (no conduit).",
  "Run Wire Through Conduit": "Wire run through protective conduit for added durability.",
  "Run Line Under Concrete": "Low voltage wire run beneath concrete surfaces.",
  "Install Outlet": "Outdoor outlet for lighting system.",
  "Install GFI": "Includes the circuit, and running and connecting the line.",
  "Install Conduit with 110V Line": "Conduit run with 110V power line.",
  "Install Controller": "Lighting controller for automated operation.",
  "150 Watt Transformer": "Transformer for a smaller set of lights.",
  "300 Watt Transformer": "Transformer for a mid-size lighting layout.",
  "600 Watt Transformer": "Transformer for a larger lighting layout.",
  "Corona Bullet Up Lights": "Up lights aimed at trees, walls, or features.",
  "Corona Path Lights": "Lights along a walkway or path.",
  "Step Lights, Pro-Trade LL1": "Lights set into steps.",
  "Step Lights, Alliance SL35": "Lights set into steps.",
  "Under Lights, Pro-Trade LL1": "Lights mounted under rails, benches, or overhangs.",
};

const lightingByLength = new Set([
  "Run Loose Lay Wire",
  "Run Wire Through Conduit",
  "Run Line Under Concrete",
  "Install Conduit with 110V Line",
]);

export function lightingUnit(installType: string): "lin ft" | "each" {
  return lightingByLength.has(installType) ? "lin ft" : "each";
}

const puttingProducts: ProductOption[] = [
  "Champions Choice",
  "Pro Putter",
  "Poa Annua Natural",
  "Poa Annua Max",
].map((name) => ({ name, mark: null }));

const puttingAddOns = [
  "Additional #60 Silica Sand",
  "Additional Seam Tape",
  "Additional Weed Cloth",
  "Gopher Wire",
  "1 x 4 Bender Board",
  "2 x 4 Pressure Treated Lumber",
  "Black Aluminum Border",
  "Aluminium Golf Cup / Flag Set",
  "Unique Cup Set / Flag Light Set",
];

/** Units follow the price list: SF add-ons are measured length × width, LF by length, EA by count. */
const addOnUnits: Record<string, string> = {
  "Additional #16 / #20 Silica Sand": "sq ft",
  "Additional #60 Silica Sand": "sq ft",
  "Additional Pet Deodorizer": "sq ft",
  "Additional Camofill": "sq ft",
  "Additional Seam Tape": "linear ft",
  "Additional Weed Cloth": "sq ft",
  "Gopher Wire": "sq ft",
  "1 x 4 Bender Board": "linear ft",
  "2 x 4 Pressure Treated Lumber": "linear ft",
  "Black Aluminum Border": "linear ft",
  "Aluminium Golf Cup / Flag Set": "each",
  "Unique Cup Set / Flag Light Set": "each",
  // The price list charges every extra 2" of base or demolition per square foot.
  'Additional 2" of Base': "sq ft",
  [additionalDemo]: "sq ft",
  [additionalDemoRegrade]: "sq ft",
  "Concrete / Rock": "sq ft",
};

export function unitForAddOn(addOn: string): string {
  return addOnUnits[addOn] ?? "each";
}

const notesInstallTypes = new Set([
  "Artificial Grass Replacement",
  "Artificial Grass Repair",
]);

export const installTypes: Record<string, string[]> = {
  Demo: ["Demolition", "Demolition & Regrade"],
  [grassService]: [
    "Budget Friendly",
    "Standard",
    "Deluxe",
    "Basic Pet",
    "Premium Pet",
    "Playground",
    "Glue Down Over Concrete",
    "Turf Strip",
  ],
  "Putting Green": ["Entertainment Putting Green", "PGA Putting Green"],
  Underground: [
    '3" Drains',
    '4" Drains',
    '1" Mainline',
    '3/4" Waterline',
    "Pipe Sleeve",
    '2" Conduit',
    '3/4" Gas Line',
    microChannelDrain,
  ],
  "Low Voltage Lighting": [
    "Run Loose Lay Wire",
    "Run Wire Through Conduit",
    "Run Line Under Concrete",
    "Install Outlet",
    "Install GFI",
    "Install Conduit with 110V Line",
    "Install Controller",
    "150 Watt Transformer",
    "300 Watt Transformer",
    "600 Watt Transformer",
    "Corona Bullet Up Lights",
    "Corona Path Lights",
    "Step Lights, Pro-Trade LL1",
    "Step Lights, Alliance SL35",
    "Under Lights, Pro-Trade LL1",
    // The fixture types of the services breakdown (D-240) not already above, quoted by hand until they are priced.
    ...fixturePricedTypes.filter((type) => !["Corona Bullet Up Lights", "Corona Path Lights"].includes(type)),
  ],
};

const grassProducts: Record<string, ProductOption[]> = {
  "Budget Friendly": budgetFriendly,
  Standard: yardTurf,
  Deluxe: yardTurf,
  "Basic Pet": petTurf,
  "Premium Pet": petTurf,
  Playground: playgroundTurf,
  "Glue Down Over Concrete": everyGrassProduct,
  "Turf Strip": everyGrassProduct,
};

export type CustomerType = "Homeowner" | "Contractor";

export function grassUsesLinearFeet(installType: string, product: string): boolean {
  return installType === "Turf Strip" && product !== "Kids Play";
}

export const turfInstallTypes = [
  "Budget Friendly",
  "Standard",
  "Deluxe",
  "Basic Pet",
  "Premium Pet",
  "Playground",
  "Glue Down Over Concrete",
  "Turf Strip",
];

export const soilConditions = ["Standard soil", "Rocky or clay soil", "Not sure"] as const;

export type SoilCondition = (typeof soilConditions)[number];

export const soilDetail: Record<SoilCondition, string> = {
  "Standard soil": "Typical, easy to dig.",
  "Rocky or clay soil": "Harder to dig, may require additional work.",
  "Not sure": "We can assess during the site visit.",
};

export function soilCondition(value: unknown): SoilCondition | "" {
  const match = soilConditions.find((item) => item === value);
  return match ?? "";
}

/** The "Your project" step (D-087): which areas of the property the work is in (client, 2026-12-15, D-241). The services themselves are
 *  picked on the next page, so none is offered here. */
export const projectScopes = [
  "Front yard",
  "Backyard",
  "Side yard",
] as const;

export type ChoiceOption = { value: string; title: string; detail: string };

/** The first "Your project" question (client notes, 2026-11-24): is the project residential or commercial. */
export const projectTypes: ChoiceOption[] = [
  { value: "Residential", title: "Residential", detail: "" },
  { value: "Commercial", title: "Commercial", detail: "" },
];

export const projectSizes: ChoiceOption[] = [
  { value: "Small (Under 500 sq. ft.)", title: "Small", detail: "Under 500 sq. ft. For example a dog run or side yard" },
  { value: "Medium (500 - 1,500 sq. ft.)", title: "Medium", detail: "500 to 1,500 sq. ft. A standard yard" },
  { value: "Large (1,500+ sq. ft.)", title: "Large", detail: "1,500+ sq. ft. The full property" },
  { value: "Not sure yet (Needs a measurement)", title: "Not sure yet", detail: "We will measure it for you" },
];

export const projectGoals: ChoiceOption[] = [
  { value: "Cut down on water bills and maintenance", title: "Lower water bills and less upkeep", detail: "" },
  { value: "Pet-friendly, mud-free yard", title: "A pet-friendly, mud-free yard", detail: "" },
  { value: "Kids' play area", title: "A play area for the kids", detail: "" },
  { value: "Curb appeal and entertaining", title: "Curb appeal and entertaining", detail: "" },
  { value: "Practice my short game (Putting green)", title: "Practice my short game", detail: "A putting green" },
];

export const projectTimelines: ChoiceOption[] = [
  { value: "As soon as possible", title: "As soon as possible", detail: "" },
  { value: "Within 1-3 months", title: "Within 1 to 3 months", detail: "" },
  { value: "3+ months / Just budgeting right now", title: "3+ months", detail: "Just budgeting right now" },
];

export const projectBudgets: ChoiceOption[] = [
  { value: "$3,000 - $7,000", title: "$3,000 to $7,000", detail: "Smaller yards, side yards or putting greens" },
  { value: "$7,000 - $15,000", title: "$7,000 to $15,000", detail: "A standard full backyard or front yard transformation" },
  { value: "$15,000 - $25,000+", title: "$15,000 to $25,000+", detail: "A large property, a complex landscape design, or pavers and turf" },
  { value: "Not sure / Need a professional recommendation and quote", title: "I'm not sure", detail: "We will recommend an option and quote it" },
];

export type ProjectAnswers = { type: string; scope: string[]; size: string; goal: string; timeline: string; budget: string };

export function emptyProject(): ProjectAnswers {
  return { type: "", scope: [], size: "", goal: "", timeline: "", budget: "" };
}

/** The services a project scope already tells us about, so the next step can start with them ticked. Since D-241 the scope is only the
 *  areas of the property, which tell us no service, so nothing is ticked ahead. */
export const scopeServices: Record<string, string[]> = {};

/** Where in the yard a service goes (a service with its own yard-by-yard list, below, asks there instead). */
export const yardPlaces = ["Front yard", "Back yard", "Side yard", "Other"] as const;

/** Whether the Questions step asks "Where in your yard is this?" for a service. Demolition, putting greens and artificial grass already list their yards one by one. */
export function asksWhere(service: string): boolean {
  return service !== "Demo" && service !== "Putting Green" && service !== grassService;
}

/** Whether the Questions step has anything to ask for the chosen services. */
export function needsQuestions(selected: readonly string[]): boolean {
  return selected.some((service) => hasFollowUp(service) || asksWhere(service));
}

export function projectProblems(project: ProjectAnswers): Record<string, string> {
  const problems: Record<string, string> = {};
  const among = (options: ChoiceOption[], value: string) => options.some((option) => option.value === value);
  if (!among(projectTypes, project.type)) problems["project-type"] = "Choose whether the project is residential or commercial.";
  if (project.scope.length === 0) problems["project-scope"] = "Choose the area of the property.";
  if (!among(projectSizes, project.size)) problems["project-size"] = "Choose roughly how big the space is.";
  if (!among(projectGoals, project.goal)) problems["project-goal"] = "Choose your main goal.";
  if (!among(projectTimelines, project.timeline)) problems["project-timeline"] = "Choose when you hope to enjoy it.";
  if (!among(projectBudgets, project.budget)) problems["project-budget"] = "Choose a target investment range.";
  return problems;
}

export function whereProblems(form: DiscoveryState): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const service of form.services) {
    if (asksWhere(service) && (form.where[service] ?? []).length === 0) {
      problems[fieldIdFor("where", service)] = `Choose where in your yard ${serviceLabel(service)} goes.`;
    }
  }
  return problems;
}

/** How a request that asked to be called is marked in its answers (client notes, 2026-11-20): it has no services, and this answer says why. */
export const contactPreferenceQuestion = "Contact preference";
export const reachOutAnswer = "A professional will reach out";
export const wantsCallFromAnswers = (answers: { question: string; value: string }[]): boolean =>
  answers.some((a) => a.question === contactPreferenceQuestion && a.value === reachOutAnswer);

export type DiscoveryState = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  customerType: CustomerType | "";
  services: string[];
  installTypes: Record<string, string[]>;
  areaNames: Record<string, string>;
  /** The yards (areas) the customer listed for each installation type, each with its own sections. */
  areas: Record<string, AreaDraft[]>;
  replacementInstall: Record<string, string>;
  product: Record<string, string>;
  addOns: Record<string, string[]>;
  addOnQuantity: Record<string, string>;
  lightingQuantity: Record<string, string>;
  areaKnown: Record<string, "" | "yes" | "no">;
  squareFeet: Record<string, string>;
  length: Record<string, string>;
  width: Record<string, string>;
  lengthKnown: "" | "yes" | "no";
  linearFeet: string;
  soil: SoilCondition | "";
  notes: Record<string, string>;
  grassWork: GrassWork | "";
  /** The "Your project" answers (D-087). */
  project: ProjectAnswers;
  /** Where in the yard each service goes, for the services that ask (asksWhere). */
  where: Record<string, string[]>;
  /** The customer chose "have a professional reach out" instead of picking services (client notes, 2026-11-20). Such a request has no services. */
  wantsCall: boolean;
  /** The services breakdown's questions (D-240): Natural Grass (the service "SOD"), Underground and Low Voltage Lighting. */
  naturalGrass: NaturalGrassAnswers;
  underground: UndergroundAnswers;
  lighting: LightingAnswers;
};

export function emptyDiscovery(): DiscoveryState {
  return {
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    street1: "",
    street2: "",
    city: "",
    state: "",
    zip: "",
    customerType: "Homeowner",
    services: [],
    installTypes: {},
    areaNames: {},
    areas: {},
    replacementInstall: {},
    product: {},
    addOns: {},
    addOnQuantity: {},
    lightingQuantity: {},
    areaKnown: {},
    squareFeet: {},
    length: {},
    width: {},
    lengthKnown: "",
    linearFeet: "",
    soil: "",
    notes: {},
    grassWork: "",
    project: emptyProject(),
    where: {},
    wantsCall: false,
    naturalGrass: emptyNaturalGrass(),
    underground: emptyUnderground(),
    lighting: emptyLighting(),
  };
}

export function selectionKey(service: string, installType: string): string {
  return `${service}::${installType}`;
}

export const areaPlaces = ["Front yard", "Back yard", "Side yard", "Other"] as const;
export type AreaPlace = (typeof areaPlaces)[number];

/** One rectangle of a yard: its length and width, and the size they work out to (or a size typed in). */
export type AreaSection = { length: string; width: string; size: string };

/** One place the work happens (front yard, back yard...), made of one or more sections. */
export type AreaDraft = { id: string; place: AreaPlace | ""; other: string; sections: AreaSection[] };

export function emptySection(): AreaSection {
  return { length: "", width: "", size: "" };
}

export function emptyArea(id: string): AreaDraft {
  return { id, place: "", other: "", sections: [emptySection()] };
}

export function nextAreaId(list: AreaDraft[]): string {
  const highest = list.reduce((most, area) => Math.max(most, Number(area.id.slice(1)) || 0), 0);
  return `a${highest + 1}`;
}

/** The size a section's length and width make, rounded to a whole foot; null until both are given. */
export function workedSize(section: AreaSection): number | null {
  const length = Number(section.length);
  const width = Number(section.width);
  return length > 0 && width > 0 ? Math.round(length * width) : null;
}

export function sectionSize(section: AreaSection): number | null {
  const size = Number(section.size);
  return section.size.trim() !== "" && Number.isFinite(size) && size > 0 ? size : null;
}

/** The yard's total: its sections added together; null while none has a size. */
export function areaTotal(area: AreaDraft): number | null {
  let total = 0;
  let found = false;
  for (const section of area.sections) {
    const size = sectionSize(section);
    if (size === null) continue;
    total += size;
    found = true;
  }
  return found ? total : null;
}

export function areasTotal(list: AreaDraft[]): number | null {
  let total = 0;
  let found = false;
  for (const area of list) {
    const size = areaTotal(area);
    if (size === null) continue;
    total += size;
    found = true;
  }
  return found ? total : null;
}

/** What the customer called a yard; empty while they have not chosen. */
export function areaBaseName(area: AreaDraft): string {
  if (area.place === "Other") return area.other.trim() || "Other area";
  return area.place;
}

/** One distinct label per yard: its name, the installation type while unnamed, a number after a repeat. */
export function areaLabels(list: AreaDraft[], fallback: string): string[] {
  const seen = new Map<string, number>();
  return list.map((area) => {
    const base = areaBaseName(area) || fallback;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} ${count}`;
  });
}

/** The names the customer gave this installation type's areas, whichever way they were recorded. */
export function areaNamesFor(form: DiscoveryState, service: string, installType: string): string[] {
  const key = selectionKey(service, installType);
  const names = areaLabels(form.areas[key] ?? [], installType).filter((name) => name !== installType);
  const single = (form.areaNames[key] ?? "").trim();
  if (single !== "" && !names.includes(single)) names.push(single);
  return names;
}

export function areaSizeId(key: string, areaId: string, index: number): string {
  return fieldIdFor("area-size", key, areaId, String(index));
}

/** Installation types whose areas are listed yard by yard, each with sections. */
export function usesAreaList(service: string, installType: string): boolean {
  if (service === "Demo" || service === "Putting Green") return true;
  return (
    service === grassService &&
    installType !== "Artificial Grass Repair" &&
    installType !== "Artificial Grass Replacement"
  );
}

/** A yard drawn from a name and a size, as the on-site visit records them. */
export function areaFromName(id: string, name: string, size: string): AreaDraft {
  const named = name.trim() === "" ? { place: "" as const, other: "" } : placeAndOther(name);
  return { id, place: named.place, other: named.other, sections: [{ length: "", width: "", size }] };
}

function placeAndOther(name: string): { place: AreaPlace; other: string } {
  const match = areaPlaces.find((place) => place.toLowerCase() === name.trim().toLowerCase());
  if (match !== undefined && match !== "Other") return { place: match, other: "" };
  return { place: "Other", other: name.trim() };
}

/**
 * Turns the older single-name, single-size entries into a one-yard list, so drafts and projects saved
 * before yards existed still open with what the customer typed.
 */
export function withAreas(form: DiscoveryState): DiscoveryState {
  const areas = { ...form.areas };
  let changed = false;
  for (const service of services) {
    if (!form.services.includes(service)) continue;
    for (const type of form.installTypes[service] ?? []) {
      if (!usesAreaList(service, type)) continue;
      const key = selectionKey(service, type);
      if ((areas[key] ?? []).length > 0) continue;
      const name = (form.areaNames[key] ?? "").trim();
      const size = (form.squareFeet[service === grassService ? key : type] ?? "").trim();
      if (name === "" && size === "") continue;
      const place = name === "" ? { place: "" as const, other: "" } : placeAndOther(name);
      areas[key] = [
        {
          id: "a1",
          place: place.place,
          other: place.other,
          sections: [{ length: form.length[type] ?? "", width: form.width[type] ?? "", size }],
        },
      ];
      changed = true;
    }
  }
  return changed ? { ...form, areas } : form;
}

export function grassJobAreaKey(installType: string): string {
  return `${selectionKey(grassService, installType)}::job`;
}

const retiredDemoAddOns: Record<string, string> = {
  'Additional 2" of Demo': additionalDemo,
  'Additional 2" of Demo & Regrade': additionalDemoRegrade,
};

function demolitionAddOnName(name: string): string {
  return retiredDemoAddOns[name] ?? name;
}

function withDemolitionAddOnNames(form: DiscoveryState): DiscoveryState {
  let changed = false;
  const addOns: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(form.addOns)) {
    const next: string[] = [];
    for (const value of values) {
      const name = demolitionAddOnName(value);
      if (name !== value) changed = true;
      if (!next.includes(name)) next.push(name);
    }
    addOns[key] = next;
  }
  const addOnQuantity: Record<string, string> = {};
  for (const [key, value] of Object.entries(form.addOnQuantity)) {
    const split = key.indexOf("::");
    const nextKey =
      split < 0 ? key : `${key.slice(0, split)}::${demolitionAddOnName(key.slice(split + 2))}`;
    if (nextKey !== key) changed = true;
    addOnQuantity[nextKey] = value;
  }
  return changed ? { ...form, addOns, addOnQuantity } : form;
}

const retiredDemoTypes: Record<string, { installType: string; concrete: boolean }> = {
  Demo: { installType: "Demolition", concrete: false },
  "Demo & Regrade": { installType: "Demolition & Regrade", concrete: false },
  "Concrete / Rock Demo": { installType: "Demolition", concrete: true },
  "Concrete / Rock Demo & Regrade": { installType: "Demolition & Regrade", concrete: true },
};

export function normalizeDemoChoices(form: DiscoveryState): DiscoveryState {
  form = withDemolitionAddOnNames(form);
  const selected = form.installTypes.Demo;
  if (selected === undefined) return form;
  const allowed = new Set(installTypes.Demo ?? []);
  const nextTypes: string[] = [];
  let concrete = (form.addOns.Demo ?? []).includes(concreteRockAddOn);
  let concreteFeet = "";
  for (const type of selected) {
    const retired = retiredDemoTypes[type];
    const name = retired?.installType ?? type;
    if (retired?.concrete) {
      concrete = true;
      if (concreteFeet === "") concreteFeet = form.squareFeet[type] ?? "";
    }
    if (allowed.has(name) && !nextTypes.includes(name)) nextTypes.push(name);
  }
  const squareFeet = { ...form.squareFeet };
  for (const [oldName, mapped] of Object.entries(retiredDemoTypes)) {
    const value = squareFeet[oldName];
    if (value && (squareFeet[mapped.installType] ?? "") === "") {
      squareFeet[mapped.installType] = value;
    }
  }
  const addOns = [...(form.addOns.Demo ?? [])];
  if (concrete && !addOns.includes(concreteRockAddOn)) addOns.push(concreteRockAddOn);
  const quantityKey = `Demo::${concreteRockAddOn}`;
  const addOnQuantity = { ...form.addOnQuantity };
  if (concrete && concreteFeet !== "" && (addOnQuantity[quantityKey] ?? "") === "") {
    addOnQuantity[quantityKey] = concreteFeet;
  }
  return {
    ...form,
    installTypes: { ...form.installTypes, Demo: nextTypes },
    squareFeet,
    addOns: { ...form.addOns, Demo: addOns },
    addOnQuantity,
  };
}

export function allowsMultipleInstallTypes(service: string): boolean {
  return service !== "Putting Green";
}

export function hasFollowUp(service: string): boolean {
  return (followUpServices as readonly string[]).includes(service);
}

export function productsFor(service: string, installType: string): ProductOption[] {
  if (service === grassService) {
    return grassProducts[installType] ?? [];
  }
  if (service === "Putting Green" && installType !== "") {
    return puttingProducts;
  }
  return [];
}

export function addOnsFor(service: string, installType: string): string[] {
  if (installType === "" || installType === "Artificial Grass Repair") {
    return [];
  }
  if (service === grassService) {
    return grassAddOns;
  }
  if (service === "Putting Green") {
    return puttingAddOns;
  }
  if (service === "Demo") {
    return demoAddOns[installType] ?? [];
  }
  return [];
}

function grassAddOnOwner(owner: string): boolean {
  return (
    owner === grassService ||
    owner === "Artificial Grass Installation" ||
    owner === "Artificial Grass Replacement" ||
    owner === "Artificial Grass Repair" ||
    turfInstallTypes.includes(owner)
  );
}

export function withAddOn(
  form: DiscoveryState,
  service: string,
  addOn: string,
  on: boolean,
): DiscoveryState {
  const addOns: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(form.addOns)) {
    const sameService = key === service || key.startsWith(`${service}::`);
    addOns[key] = sameService ? values.filter((item) => item !== addOn) : values;
  }
  if (on) addOns[service] = [...(addOns[service] ?? []), addOn];
  const addOnQuantity = { ...form.addOnQuantity };
  if (!on) {
    for (const key of Object.keys(addOnQuantity)) {
      if (key === `${service}::${addOn}` || (key.startsWith(`${service}::`) && key.endsWith(`::${addOn}`))) {
        delete addOnQuantity[key];
      }
    }
  }
  return { ...form, addOns, addOnQuantity };
}

export function addOnsForSelected(service: string, selected: string[]): string[] {
  const addOns: string[] = [];
  for (const installType of selected) {
    for (const addOn of addOnsFor(service, installType)) {
      if (!addOns.includes(addOn)) addOns.push(addOn);
    }
  }
  return addOns;
}

export function asksForArea(service: string, installType: string): boolean {
  if (installType === "" || notesInstallTypes.has(installType)) {
    return false;
  }
  return (
    service === "Demo" ||
    service === grassService ||
    service === "Putting Green"
  );
}

export function asksForNotes(installType: string): boolean {
  return notesInstallTypes.has(installType);
}

type Measurement = {
  label: string;
  length: number | null;
  width: number | null;
  squareFeet: number | null;
  linearFeet: number | null;
  unmeasured: boolean;
  service?: string;
  installType?: string;
};

export type DiscoveryPayload = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  services: string[];
  products: string[];
  addOns: string[];
  answers: { question: string; value: string }[];
  notes: string;
  measurements: Measurement[];
};

export function fieldIdFor(...parts: string[]): string {
  const id = parts
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return id.length > 0 ? id : "field";
}

export type DiscoveryBuild = {
  error: string | null;
  fieldId: string | null;
  payload: DiscoveryPayload | null;
};

function invalid(error: string, fieldId: string): DiscoveryBuild {
  return { error, fieldId, payload: null };
}

/** `requireProject` is true for the customer form and New Request, which always ask the project questions. The sales form leaves it off, so
 *  a visit on a project that was submitted before those questions existed can still be saved.
 *  `customer` is true where the customer's questions of the services breakdown are asked (D-240: the customer form, New Request, Add a
 *  service on the Visit tab): Natural Grass, Underground and Low Voltage Lighting are then checked and answered from them, and turned into
 *  the visit's priced items. The sales form leaves it off: it keeps picking the priced items itself, and the customer's answers are kept as
 *  they were. `onSite` (Add a service) leaves out the Natural Grass size, which the visit measures itself. */
export function buildDiscovery(
  input: DiscoveryState,
  options: { requireProject?: boolean; customer?: boolean; onSite?: boolean } = {},
): DiscoveryBuild {
  const customer = options.customer === true;
  // A customer who asked to be called has no services: anything ticked before they chose that is left out.
  if (input.wantsCall) input = { ...input, services: [], where: {} };
  const contact = contactProblems(input);
  const contactId = Object.keys(contact)[0];
  if (contactId !== undefined) {
    return invalid(contact[contactId], contactId);
  }
  if (input.services.length === 0 && !input.wantsCall) {
    return invalid("Choose at least one service.", "services");
  }

  if (options.requireProject) {
    const project = projectProblems(input.project);
    const projectId = Object.keys(project)[0];
    if (projectId !== undefined) return invalid(project[projectId], projectId);
    const where = whereProblems(input);
    const whereId = Object.keys(where)[0];
    if (whereId !== undefined) return invalid(where[whereId], whereId);
  }

  // The project answers and the yard locations come first, so they are never cut off where Jobber's request keeps only the first answers.
  const answers: { question: string; value: string }[] = [
    { question: "Customer type", value: input.customerType },
  ];
  if (input.wantsCall) answers.push({ question: contactPreferenceQuestion, value: reachOutAnswer });
  if (input.project.type !== "") answers.push({ question: "Project type", value: input.project.type });
  for (const scope of input.project.scope) answers.push({ question: "Project scope", value: scope });
  for (const [question, value] of [
    ["Space size", input.project.size],
    ["Main goal", input.project.goal],
    ["Timeline", input.project.timeline],
    ["Investment range", input.project.budget],
  ] as const) {
    if (value !== "") answers.push({ question, value });
  }
  for (const service of services) {
    if (!input.services.includes(service) || !asksWhere(service)) continue;
    for (const place of yardPlaces) {
      if ((input.where[service] ?? []).includes(place)) answers.push({ question: `${service} location`, value: place });
    }
  }
  const products: string[] = [];
  const addOns: string[] = [];
  const measurements: Measurement[] = [];
  const noteLines: string[] = [];
  const outServices = new Set(input.services);

  // The services breakdown's questions (D-240). For the customer they are checked and give the priced items; on the sales form they are
  // only kept, so a salesperson's save does not lose what the customer said.
  const breakdown = (service: string) => input.services.includes(service);
  const undergroundPriced: string[] = [];
  if (breakdown("Underground")) {
    const problem = collectUnderground(input.underground ?? emptyUnderground(), customer, { answers, measurements, priced: undergroundPriced });
    if (problem !== null) return invalid(problem.error, problem.fieldId);
  }
  const lightingPriced: { type: string; quantity: number | null }[] = [];
  if (breakdown("Low Voltage Lighting")) {
    const lighting = input.lighting ?? emptyLighting();
    const problem = collectLighting(lighting, customer, { answers, measurements, priced: lightingPriced });
    if (problem !== null) return invalid(problem.error, problem.fieldId);
    // Wire through concrete adds 2" conduit from Underground, whether or not the customer chose Underground.
    if (customer && needsConduit(lighting) && !undergroundPriced.includes(conduitForLights)) {
      undergroundPriced.push(conduitForLights);
      outServices.add("Underground");
    }
  }
  // Checked in the order the services are listed on the questions page.
  if (breakdown("SOD")) {
    const problem = collectNaturalGrass(input.naturalGrass ?? emptyNaturalGrass(), { strict: customer, sized: !options.onSite }, { answers, measurements });
    if (problem !== null) return invalid(problem.error, problem.fieldId);
  }
  if (customer) {
    for (const type of undergroundPriced) answers.push({ question: "Underground install type", value: type });
    const soil = breakdown("Underground") ? undergroundPricedSoil(input.underground ?? emptyUnderground()) : "";
    if (soil !== "") answers.push({ question: "Underground soil", value: soil });
    const lightingTypes: string[] = [];
    for (const { type } of lightingPriced) if (!lightingTypes.includes(type)) lightingTypes.push(type);
    for (const type of lightingTypes) answers.push({ question: "Low Voltage Lighting install type", value: type });
    for (const type of lightingTypes) {
      const quantity = lightingPriced.filter((item) => item.type === type && item.quantity !== null).reduce((sum, item) => sum + (item.quantity ?? 0), 0);
      if (quantity > 0) answers.push({ question: "Low Voltage Lighting quantity", value: `${type}: ${quantity}` });
    }
  }

  for (const service of services) {
    if (!input.services.includes(service) || !hasFollowUp(service)) {
      continue;
    }
    if (customer && (service === "Underground" || service === "Low Voltage Lighting")) continue;
    let selected = input.installTypes[service] ?? [];
    if (service === grassService) {
      const work = grassWork(input.grassWork);
      if (work === "") {
        return invalid(
          "Choose installation, replacement, or repair.",
          fieldIdFor("grass-work", service),
        );
      }
      answers.push({ question: `${service} work`, value: work });
      if (work === "Replacement") selected = ["Artificial Grass Replacement"];
      else if (work === "Repair") selected = ["Artificial Grass Repair"];
      else selected = selected.filter((type) => turfInstallTypes.includes(type));
      input = {
        ...input,
        installTypes: { ...input.installTypes, [service]: selected },
      };
    }
    if (selected.length === 0) {
      return invalid(`Choose an installation type for ${serviceLabel(service)}.`, fieldIdFor("install", service));
    }
    if (service === grassService) {
      const grassError = collectGrass(
        input,
        selected,
        answers,
        products,
        addOns,
        measurements,
        noteLines,
      );
      if (grassError !== null) {
        return invalid(grassError.error, grassError.fieldId);
      }
      continue;
    }

    for (const installType of selected) {
      answers.push({ question: `${service} install type`, value: installType });
    }
    for (const type of selected) {
      if ((input.areas[selectionKey(service, type)] ?? []).length > 0 && usesAreaList(service, type)) continue;
      const areaName = (input.areaNames[selectionKey(service, type)] ?? "").trim();
      if (areaName !== "") {
        answers.push({ question: `${service} area`, value: `${type}: ${areaName}` });
      }
    }
    if (service === "Low Voltage Lighting") {
      for (const type of selected) {
        const key = selectionKey(service, type);
        const text = (input.lightingQuantity[key] ?? "").trim();
        if (text === "") continue;
        const quantity = Number(text);
        const fieldId = fieldIdFor("qty", key);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          return invalid(
            lightingUnit(type) === "lin ft"
              ? `Enter the linear feet for ${type}, or leave it blank.`
              : `Enter how many for ${type}, or leave it blank.`,
            fieldId,
          );
        }
        answers.push({ question: `${service} quantity`, value: `${type}: ${text}` });
        if (lightingUnit(type) === "lin ft") {
          measurements.push({
            label: type,
            length: null,
            width: null,
            squareFeet: null,
            linearFeet: quantity,
            unmeasured: false,
          });
        }
      }
    }
    const installType = selected[0];

    const productChoices = productsFor(service, installType);
    if (productChoices.length > 0) {
      const product = input.product[service] ?? "";
      if (!productChoices.some((choice) => choice.name === product)) {
        return invalid(`Choose a product for ${serviceLabel(service)}.`, fieldIdFor("product", service));
      }
      products.push(product);
    }

    if (asksForNotes(installType)) {
      const note = (input.notes[installType] ?? "").trim();
      if (note !== "") {
        noteLines.push(`${installType}: ${note}`);
      }
    }

    if (asksForArea(service, installType)) {
      for (const type of selected) {
        const listed = input.areas[selectionKey(service, type)] ?? [];
        if (listed.length > 0 && usesAreaList(service, type)) {
          const listError = collectAreas(input, service, type, selectionKey(service, type), false, answers, measurements);
          if (listError !== null) return invalid(listError.error, listError.fieldId);
          continue;
        }
        const areaName = (input.areaNames[selectionKey(service, type)] ?? "").trim();
        const areaError = optionalSquareFeet(
          areaName || type,
          input.squareFeet[type] ?? "",
          measurements,
          fieldIdFor("square-feet", service, type),
        );
        if (areaError !== null) {
          return invalid(areaError.error, areaError.fieldId);
        }
      }
    }

    for (const addOn of input.addOns[service] ?? []) {
      if (!selected.some((type) => addOnsFor(service, type).includes(addOn))) {
        continue;
      }
      answers.push({ question: `${service} add-on`, value: addOn });
      if (!addOns.includes(addOn)) {
        addOns.push(addOn);
      }
      const quantityError = collectQuantity(
        input,
        `${service}::${addOn}`,
        addOn,
        `${service} add-on quantity`,
        answers,
      );
      if (quantityError !== null) {
        return invalid(quantityError.error, quantityError.fieldId);
      }
    }
  }

  if (!customer && input.services.includes("Underground")) {
    const soil = soilCondition(input.soil);
    if (soil === "") {
      return invalid("Tell us the soil conditions.", "underground-soil");
    }
    answers.push({ question: "Underground soil", value: soil });
    const lengthError = optionalLinearFeet(
      "Underground",
      input.linearFeet,
      measurements,
      "underground-feet",
    );
    if (lengthError !== null) {
      return invalid(lengthError.error, lengthError.fieldId);
    }
  }

  return {
    error: null,
    fieldId: null,
    payload: {
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      phone: phoneInput(input.phone),
      email: input.email.trim(),
      street1: input.street1.trim(),
      street2: input.street2.trim(),
      city: input.city.trim(),
      state: input.state.trim(),
      zip: zipInput(input.zip),
      services: services.filter((service) => outServices.has(service)),
      products,
      addOns,
      answers,
      notes: noteLines.join("\n"),
      measurements,
    },
  };
}

function collectGrass(
  input: DiscoveryState,
  selected: string[],
  answers: { question: string; value: string }[],
  products: string[],
  addOns: string[],
  measurements: Measurement[],
  noteLines: string[],
): { error: string; fieldId: string } | null {
  const service = grassService;
  for (const installType of selected) {
    const key = selectionKey(service, installType);
    const areaName = (input.areaNames[key] ?? "").trim();
    const listed = usesAreaList(service, installType) && (input.areas[key] ?? []).length > 0;
    answers.push({ question: `${service} install type`, value: installType });
    if (areaName !== "" && !listed) {
      answers.push({
        question: `${service} area`,
        value: `${installType}: ${areaName}`,
      });
    }
    const note = (input.notes[installType] ?? "").trim();
    if (note !== "" && asksForNotes(installType)) {
      noteLines.push(`${installType}: ${note}`);
    }
    if (installType === "Artificial Grass Repair" || installType === "Artificial Grass Replacement") {
      const jobKey = installType === "Artificial Grass Repair" ? key : grassJobAreaKey(installType);
      const jobLabel =
        installType === "Artificial Grass Repair" ? installType : `${installType} job`;
      const jobError = optionalSquareFeet(
        jobLabel,
        input.squareFeet[jobKey] ?? "",
        measurements,
        fieldIdFor("square-feet", jobKey),
      );
      if (jobError !== null) {
        return jobError;
      }
    }
    if (installType === "Artificial Grass Repair") {
      continue;
    }

    const productInstall =
      installType === "Artificial Grass Replacement"
        ? (input.replacementInstall[key] ?? "")
        : installType;
    if (installType === "Artificial Grass Replacement") {
      if (!turfInstallTypes.includes(productInstall)) {
        return {
          error: "Choose the new turf installation for the replacement.",
          fieldId: fieldIdFor("replacement", key),
        };
      }
      answers.push({
        question: "Artificial Grass Replacement new installation",
        value: productInstall,
      });
    }

    const product = input.product[key] ?? "";
    if (!productsFor(service, productInstall).some((choice) => choice.name === product)) {
      return {
        error: `Choose a turf product for ${installType}.`,
        fieldId: fieldIdFor("product", key),
      };
    }
    products.push(product);
    answers.push({ question: `${installType} product`, value: product });

    if (listed) {
      const listError = collectAreas(
        input,
        service,
        installType,
        key,
        grassUsesLinearFeet(productInstall, product),
        answers,
        measurements,
      );
      if (listError !== null) return listError;
      continue;
    }
    const measureText = input.squareFeet[key] ?? "";
    const areaError = grassUsesLinearFeet(productInstall, product)
      ? optionalLinearFeet(
          areaName || installType,
          measureText,
          measurements,
          fieldIdFor("square-feet", key),
        )
      : optionalSquareFeet(
          areaName || installType,
          measureText,
          measurements,
          fieldIdFor("square-feet", key),
        );
    if (areaError !== null) {
      return areaError;
    }
  }

  const offered = new Set(addOnsForSelected(service, selected));
  if (offered.size === 0) return null;
  for (const addOn of input.addOns[service] ?? []) {
    if (!offered.has(addOn)) continue;
    answers.push({ question: `${service} add-on`, value: addOn });
    if (!addOns.includes(addOn)) addOns.push(addOn);
    const quantityError = collectQuantity(
      input,
      `${service}::${addOn}`,
      addOn,
      `${service} add-on quantity`,
      answers,
    );
    if (quantityError !== null) return quantityError;
  }
  return null;
}

/** Records every yard listed for one installation type: its name, its sections, and its total. */
function collectAreas(
  input: DiscoveryState,
  service: string,
  type: string,
  key: string,
  linear: boolean,
  answers: { question: string; value: string }[],
  measurements: Measurement[],
): { error: string; fieldId: string } | null {
  const list = input.areas[key] ?? [];
  const labels = areaLabels(list, type);
  for (let index = 0; index < list.length; index += 1) {
    const area = list[index];
    const label = labels[index];
    const parts: string[] = [];
    let total = 0;
    for (let at = 0; at < area.sections.length; at += 1) {
      const section = area.sections[at];
      const text = section.size.trim();
      if (text === "") continue;
      const value = Number(text);
      if (!Number.isFinite(value) || value <= 0) {
        return {
          error: `Enter the ${linear ? "length" : "size"} for ${label}, or leave it blank.`,
          fieldId: areaSizeId(key, area.id, at),
        };
      }
      total += value;
      parts.push(
        !linear && workedSize(section) !== null
          ? `${section.length} x ${section.width} ft`
          : `${value} ${linear ? "ft" : "sq ft"}`,
      );
    }
    if (areaBaseName(area) !== "") {
      answers.push({ question: `${service} area`, value: `${type}: ${label}` });
    }
    if (parts.length > 1 || (parts.length === 1 && parts[0].includes(" x "))) {
      answers.push({
        question: `${service} area detail`,
        value: `${type}: ${label}: ${parts.join(" + ")} = ${total} ${linear ? "linear ft" : "sq ft"}`,
      });
    }
    const owner = { service, installType: type };
    // One rectangle measured by length and width: keep both numbers, not only the size they make, so the visit shows what was entered.
    const sized = area.sections.filter((section) => section.size.trim() !== "");
    const single = !linear && sized.length === 1 && workedSize(sized[0]) !== null ? sized[0] : null;
    measurements.push(
      parts.length === 0
        ? { ...blankMeasurement(label), ...owner }
        : {
            label,
            length: single ? Number(single.length) : null,
            width: single ? Number(single.width) : null,
            squareFeet: linear ? null : total,
            linearFeet: linear ? total : null,
            unmeasured: false,
            ...owner,
          },
    );
  }
  return null;
}

function optionalSquareFeet(
  label: string,
  squareFeetText: string,
  measurements: Measurement[],
  fieldId: string,
): { error: string; fieldId: string } | null {
  if (squareFeetText.trim() === "") {
    measurements.push(blankMeasurement(label));
    return null;
  }
  const squareFeet = Number(squareFeetText);
  if (!Number.isFinite(squareFeet) || squareFeet <= 0) {
    return {
      error: `Enter the square footage for ${label}, or leave it blank.`,
      fieldId,
    };
  }
  measurements.push({
    label,
    length: null,
    width: null,
    squareFeet,
    linearFeet: null,
    unmeasured: false,
  });
  return null;
}

function optionalLinearFeet(
  label: string,
  linearFeetText: string,
  measurements: Measurement[],
  fieldId: string,
): { error: string; fieldId: string } | null {
  if (linearFeetText.trim() === "") {
    measurements.push(blankMeasurement(label));
    return null;
  }
  const linearFeet = Number(linearFeetText);
  if (!Number.isFinite(linearFeet) || linearFeet <= 0) {
    return {
      error: `Enter the linear feet for ${label}, or leave it blank.`,
      fieldId,
    };
  }
  measurements.push({
    label,
    length: null,
    width: null,
    squareFeet: null,
    linearFeet,
    unmeasured: false,
  });
  return null;
}

function collectQuantity(
  input: DiscoveryState,
  key: string,
  addOn: string,
  question: string,
  answers: { question: string; value: string }[],
): { error: string; fieldId: string } | null {
  const quantity = (input.addOnQuantity[key] ?? "").trim();
  const parsed = Number(quantity);
  if (quantity === "" || !Number.isFinite(parsed) || parsed <= 0) {
    return {
      error: `Enter how many ${unitForAddOn(addOn)} for ${addOn}.`,
      fieldId: fieldIdFor("qty", key),
    };
  }
  answers.push({ question, value: `${addOn}: ${quantity}` });
  return null;
}

const emailPattern =
  /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

export function phoneInput(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return digits.slice(0, 10);
}

/** Digits (at most 10) shown as the person types: 555 → (555, 5551234 → (555) 123-4. */
export function formatPhone(value: string): string {
  const digits = phoneInput(value);
  if (digits.length === 0) return "";
  if (digits.length <= 3) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export function emailInput(value: string): string {
  return value.replace(/\s/g, "").slice(0, 254);
}

export function zipInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 9);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function decimalInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  if (dot === -1) return cleaned.slice(0, 8);
  const whole = cleaned.slice(0, dot).slice(0, 8);
  const fraction = cleaned.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return `${whole}.${fraction}`;
}

function hasLetter(value: string): boolean {
  return /\p{L}/u.test(value);
}

export type ContactFields = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  street1: string;
  city: string;
  state: string;
  zip: string;
};

export function contactProblems(input: ContactFields): Record<string, string> {
  const problems: Record<string, string> = {};
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const phone = phoneInput(input.phone);
  const email = input.email.trim();
  const street1 = input.street1.trim();
  const city = input.city.trim();
  if (firstName === "") problems.firstName = "Enter a first name.";
  else if (!hasLetter(firstName)) problems.firstName = "Use letters in the first name.";
  if (lastName === "") problems.lastName = "Enter a last name.";
  else if (!hasLetter(lastName)) problems.lastName = "Use letters in the last name.";
  if (phone.length !== 10) problems.phone = "Enter a 10-digit phone number.";
  else if (phone[0] === "0" || phone[0] === "1") {
    problems.phone = "Enter a 10-digit phone number that does not start with 0 or 1.";
  }
  if (!emailPattern.test(email)) {
    problems.email = "Enter an email like name@gmail.com.";
  }
  if (street1 === "") problems.street1 = "Enter a street address.";
  else if (!hasLetter(street1)) problems.street1 = "Enter a street name.";
  if (city === "") problems.city = "Enter a city.";
  else if (!hasLetter(city)) problems.city = "Use letters in the city.";
  if (!isUsState(input.state)) problems.state = "Choose a state.";
  if (!/^\d{5}(?:-\d{4})?$/.test(input.zip.trim())) {
    problems.zip = "Enter a 5-digit ZIP, or a ZIP+4.";
  }
  return problems;
}

export function requiredContact(input: DiscoveryState): string | null {
  const first = Object.values(contactProblems(input))[0];
  return first ?? null;
}

function storedSquareFeet(measurement: {
  length: number | null;
  width: number | null;
  squareFeet: number | null;
  unmeasured: boolean;
}): number | null {
  if (measurement.unmeasured) return null;
  if (measurement.squareFeet !== null && measurement.squareFeet > 0) return measurement.squareFeet;
  if (
    measurement.length !== null &&
    measurement.width !== null &&
    measurement.length > 0 &&
    measurement.width > 0
  ) {
    return measurement.length * measurement.width;
  }
  return null;
}

function blankMeasurement(label: string): Measurement {
  return {
    label,
    length: null,
    width: null,
    squareFeet: null,
    linearFeet: null,
    unmeasured: true,
  };
}

export function areaBandFor(squareFeet: number): string {
  if (squareFeet <= 299) return "299 SF & under";
  if (squareFeet <= 699) return "300-699";
  if (squareFeet <= 999) return "700-999";
  if (squareFeet <= 1499) return "1000-1499";
  if (squareFeet <= 1999) return "1500-1999";
  return "2000+";
}

export type SavedProject = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  services: string[];
  products: string[];
  answers: { question: string; value: string }[];
  notes: string;
  measurements: {
    label: string;
    length: number | null;
    width: number | null;
    squareFeet: number | null;
    linearFeet: number | null;
    unmeasured: boolean;
    service?: string;
    installType?: string;
  }[];
};

/** The yards the customer listed, rebuilt from the saved answers and their sizes. */
function restoreAreas(form: DiscoveryState, project: SavedProject): Record<string, AreaDraft[]> {
  const result: Record<string, AreaDraft[]> = {};
  const named: Record<string, string[]> = {};
  for (const answer of project.answers) {
    if (!answer.question.endsWith(" area")) continue;
    const service = canonicalService(answer.question.slice(0, -" area".length));
    const separator = answer.value.indexOf(": ");
    if (separator <= 0 || !(services as readonly string[]).includes(service)) continue;
    const key = selectionKey(service, answer.value.slice(0, separator));
    (named[key] ??= []).push(answer.value.slice(separator + 2));
  }
  const sizeOf = (label: string): string => {
    const measurement = project.measurements.find((item) => item.label === label);
    if (measurement === undefined) return "";
    const feet = storedSquareFeet(measurement);
    if (feet !== null) return String(feet);
    return measurement.linearFeet !== null && measurement.linearFeet > 0 ? String(measurement.linearFeet) : "";
  };
  for (const service of services) {
    if (!form.services.includes(service)) continue;
    for (const type of form.installTypes[service] ?? []) {
      if (!usesAreaList(service, type)) continue;
      const key = selectionKey(service, type);
      const names = named[key] ?? [];
      if (names.length === 0) {
        const size = sizeOf(type);
        if (size !== "") {
          result[key] = [{ id: "a1", place: "", other: "", sections: [{ length: "", width: "", size }] }];
        }
        continue;
      }
      result[key] = names.map((name, index) => ({
        id: `a${index + 1}`,
        ...placeAndOther(name),
        sections: [{ length: "", width: "", size: sizeOf(name) }],
      }));
    }
  }
  return result;
}

export function projectToForm(project: SavedProject): {
  form: DiscoveryState;
  visitNote: string;
} {
  const form = emptyDiscovery();
  form.firstName = project.firstName;
  form.lastName = project.lastName;
  form.phone = phoneInput(project.phone);
  form.email = emailInput(project.email);
  form.street1 = project.street1;
  form.street2 = project.street2;
  form.city = project.city;
  form.state = project.state;
  form.zip = zipInput(project.zip);
  form.services = orderServices([
    ...new Set(
      project.services
        .map((name) => canonicalService(name))
        .filter((name) => (services as readonly string[]).includes(name)),
    ),
  ]);

  const customerType = project.answers.find((answer) => answer.question === "Customer type")?.value;
  if (customerType === "Homeowner" || customerType === "Contractor") {
    form.customerType = customerType;
  }

  for (const answer of project.answers) {
    if (answer.question === "Project type") form.project.type = answer.value;
    else if (answer.question === "Project scope") {
      if (!form.project.scope.includes(answer.value)) form.project.scope.push(answer.value);
    } else if (answer.question === "Space size") form.project.size = answer.value;
    else if (answer.question === "Main goal") form.project.goal = answer.value;
    else if (answer.question === "Timeline") form.project.timeline = answer.value;
    else if (answer.question === "Investment range") form.project.budget = answer.value;
    else if (answer.question.endsWith(" location")) {
      const service = answer.question.slice(0, -" location".length);
      if ((services as readonly string[]).includes(service)) form.where[service] = [...(form.where[service] ?? []), answer.value];
    }
  }

  const grassTypes = installTypes[grassService] ?? [];
  for (const service of services) {
    const questions =
      service === grassService
        ? [`${grassService} install type`, "Artificial Grass Installation install type"]
        : [`${service} install type`];
    const selected = project.answers
      .filter((answer) => questions.includes(answer.question))
      .map((answer) => answer.value);
    if (selected.length > 0) {
      form.installTypes[service] = selected;
    }
  }

  for (const answer of project.answers) {
    if (answer.question.endsWith(" area")) {
      const service = canonicalService(answer.question.slice(0, -" area".length));
      const separator = answer.value.indexOf(": ");
      if (separator > 0 && (services as readonly string[]).includes(service)) {
        const installType = answer.value.slice(0, separator);
        form.areaNames[selectionKey(service, installType)] = answer.value.slice(separator + 2);
      }
    }
    if (answer.question === `${grassService} work` || answer.question === "Artificial Grass Installation work") {
      form.grassWork = grassWork(answer.value);
    }
    if (answer.question === "Artificial Grass Replacement new installation") {
      form.replacementInstall[
        selectionKey(grassService, "Artificial Grass Replacement")
      ] = answer.value;
    }
    if (answer.question.endsWith(" product")) {
      const installType = answer.question.slice(0, -" product".length);
      if (grassTypes.includes(installType) || installType === "Artificial Grass Replacement") {
        form.product[selectionKey(grassService, installType)] = answer.value;
      }
    }
    if (answer.question.endsWith(" add-on")) {
      const owner = answer.question.slice(0, -" add-on".length);
      const key = grassAddOnOwner(owner) ? grassService : owner;
      const chosen = form.addOns[key] ?? [];
      if (!chosen.includes(answer.value)) form.addOns[key] = [...chosen, answer.value];
    }
    if (answer.question === "Low Voltage Lighting quantity") {
      const separator = answer.value.indexOf(": ");
      if (separator > 0) {
        const installType = answer.value.slice(0, separator);
        form.lightingQuantity[selectionKey("Low Voltage Lighting", installType)] =
          answer.value.slice(separator + 2);
      }
    }
    if (answer.question.endsWith(" add-on quantity")) {
      const owner = answer.question.slice(0, -" add-on quantity".length);
      const separator = answer.value.indexOf(": ");
      if (separator > 0) {
        const addOn = answer.value.slice(0, separator);
        const key = grassAddOnOwner(owner) ? `${grassService}::${addOn}` : `${owner}::${addOn}`;
        form.addOnQuantity[key] = answer.value.slice(separator + 2);
      }
    }
    if (answer.question.endsWith(" area known")) {
      const service = answer.question.slice(0, -" area known".length);
      if (answer.value === "yes" || answer.value === "no") {
        form.areaKnown[service] = answer.value;
      }
    }
    if (
      answer.question === "Underground length known" &&
      (answer.value === "yes" || answer.value === "no")
    ) {
      form.lengthKnown = answer.value;
    }
    if (answer.question === "Underground soil") {
      form.soil = soilCondition(answer.value);
    }
  }

  const puttingNames = new Set(
    productsFor("Putting Green", "PGA Putting Green").map((product) => product.name),
  );
  const puttingProduct = project.products.find((name) => puttingNames.has(name));
  if (puttingProduct !== undefined) {
    form.product["Putting Green"] = puttingProduct;
  }

  for (const measurement of project.measurements) {
    if (measurement.label === "Underground" && measurement.linearFeet !== null) {
      form.linearFeet = String(measurement.linearFeet);
    }
    if (
      (installTypes["Low Voltage Lighting"] ?? []).includes(measurement.label) &&
      measurement.linearFeet !== null &&
      measurement.linearFeet > 0
    ) {
      const key = selectionKey("Low Voltage Lighting", measurement.label);
      if ((form.lightingQuantity[key] ?? "") === "") {
        form.lightingQuantity[key] = String(measurement.linearFeet);
      }
    }
    const feet = storedSquareFeet(measurement);
    if (feet !== null) {
      form.squareFeet[measurement.label] = String(feet);
      if (measurement.label === "Demo" || measurement.label === "Putting Green") {
        for (const type of form.installTypes[measurement.label] ?? []) {
          form.squareFeet[type] ??= String(feet);
        }
      }
      for (const service of ["Demo", "Putting Green"] as const) {
        for (const type of form.installTypes[service] ?? []) {
          const areaName = form.areaNames[selectionKey(service, type)] ?? "";
          if (measurement.label === type || (areaName !== "" && measurement.label === areaName)) {
            form.squareFeet[type] = String(feet);
          }
        }
      }
    }
    for (const installType of grassTypes) {
      const key = selectionKey(grassService, installType);
      const areaName = form.areaNames[key] ?? "";
      const matches =
        measurement.label === installType || (areaName !== "" && measurement.label === areaName);
      if (matches && feet !== null) form.squareFeet[key] = String(feet);
      if (
        matches &&
        feet === null &&
        measurement.linearFeet !== null &&
        measurement.linearFeet > 0
      ) {
        form.squareFeet[key] = String(measurement.linearFeet);
      }
    }
    if (measurement.label === "Artificial Grass Repair" && feet !== null) {
      form.squareFeet[selectionKey(grassService, "Artificial Grass Repair")] = String(feet);
    }
    if (measurement.label === "Artificial Grass Replacement" && feet !== null) {
      form.squareFeet[selectionKey(grassService, "Artificial Grass Replacement")] = String(feet);
    }
    if (measurement.label === "Artificial Grass Replacement job" && feet !== null) {
      form.squareFeet[grassJobAreaKey("Artificial Grass Replacement")] = String(feet);
    }
  }

  form.areas = restoreAreas(form, project);

  const visitLines: string[] = [];
  for (const line of project.notes.split("\n")) {
    const separator = line.indexOf(": ");
    const prefix = separator > 0 ? line.slice(0, separator) : "";
    if (separator > 0 && asksForNotes(prefix)) {
      form.notes[prefix] = line.slice(separator + 2);
    } else if (line.trim() !== "") {
      visitLines.push(line);
    }
  }

  if (form.grassWork === "") {
    form.grassWork = grassWorkFromTypes(form.installTypes[grassService] ?? []);
  }
  Object.assign(form, serviceAnswersFrom(project.answers, project.measurements));
  return { form: normalizeDemoChoices(form), visitNote: visitLines.join("\n") };
}
