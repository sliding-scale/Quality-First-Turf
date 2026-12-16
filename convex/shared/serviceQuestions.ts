/* The client's "services breakdown part 2" (D-240): the customer's questions for Natural Grass (stored as the service "SOD"), Underground
   and Low Voltage Lighting. The customer form, New Request and Add a service on the Visit tab ask these; the answers are kept as ordinary
   answers, and for the visit they are also turned into the priced items the worksheet and the quote already use (`installTypes` in
   discovery.ts), so the visit's pricing is unchanged. Pure TypeScript, shared by the backend, the forms app and the CRM. */

type Answer = { question: string; value: string };
type Problem = { error: string; fieldId: string };
export type QuestionMeasurement = {
  label: string;
  length: number | null;
  width: number | null;
  squareFeet: number | null;
  linearFeet: number | null;
  unmeasured: boolean;
  service?: string;
  installType?: string;
};
export type Option = { value: string; detail: string };

/** The same ids as discovery.ts's fieldIdFor (kept here so this file does not import it back). */
export function questionId(...parts: string[]): string {
  const id = parts
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return id.length > 0 ? id : "field";
}

function positive(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const values = (list: readonly Option[]) => list.map((option) => option.value);
const has = (list: readonly Option[], value: string) => list.some((option) => option.value === value);
const short = (text: string, max = 200) => text.trim().slice(0, max);

// ---------------------------------------------------------------- Natural Grass

/** The service keeps its stored name, "SOD", so older requests, the price list and Jobber stay as they are; it is shown as Natural Grass. */
export const naturalGrassService = "SOD";
export const naturalGrassLabel = "Natural Grass";

export const naturalGrassKinds: Option[] = [
  { value: "SOD", detail: "Ready-grown grass rolled out for an instant lawn." },
  { value: "Reseeding", detail: "Seed spread over the soil or a thin lawn to grow in." },
];

export const sodVarieties: Option[] = [
  { value: "Tall Fescue", detail: "A cool-season grass that stays green in partial shade." },
  { value: "Bermuda", detail: "A warm-season grass for full sun and heavy use." },
  { value: "St. Augustine", detail: "A broad-bladed warm-season grass that takes some shade." },
];

export const naturalGrassSizes = [
  "299 SF & under",
  "300 - 699 SF",
  "700 - 999 SF",
  "1000 - 1499 SF",
  "1500 - 1999 SF",
  "2000+ SF",
] as const;

export function naturalGrassSizeFor(squareFeet: number): string {
  if (squareFeet <= 299) return naturalGrassSizes[0];
  if (squareFeet <= 699) return naturalGrassSizes[1];
  if (squareFeet <= 999) return naturalGrassSizes[2];
  if (squareFeet <= 1499) return naturalGrassSizes[3];
  if (squareFeet <= 1999) return naturalGrassSizes[4];
  return naturalGrassSizes[5];
}

export type NaturalGrassAnswers = {
  kind: string;
  variety: string;
  known: "" | "yes" | "no";
  length: string;
  width: string;
  /** The area bracket, chosen or worked out from the length and width. */
  size: string;
};

export function emptyNaturalGrass(): NaturalGrassAnswers {
  return { kind: "", variety: "", known: "", length: "", width: "", size: "" };
}

/** Length × width, rounded to a whole square foot; null until both are given. */
export function naturalGrassArea(answers: NaturalGrassAnswers): number | null {
  const length = positive(answers.length);
  const width = positive(answers.width);
  return length !== null && width !== null ? Math.round(length * width) : null;
}

export function collectNaturalGrass(
  answers: NaturalGrassAnswers,
  options: { strict: boolean; sized: boolean },
  out: { answers: Answer[]; measurements: QuestionMeasurement[] },
): Problem | null {
  const { strict, sized } = options;
  const service = naturalGrassService;
  const kind = has(naturalGrassKinds, answers.kind) ? answers.kind : "";
  if (strict && kind === "") return { error: "Choose SOD or reseeding.", fieldId: "natural-grass-kind" };
  if (kind !== "") out.answers.push({ question: `${service} type`, value: kind });
  if (kind === "SOD") {
    const variety = has(sodVarieties, answers.variety) ? answers.variety : "";
    if (strict && variety === "") return { error: "Choose a grass variety.", fieldId: "natural-grass-variety" };
    if (variety !== "") out.answers.push({ question: `${service} grass variety`, value: variety });
  }
  if (!sized) return null;
  if (strict && answers.known === "") {
    return { error: "Tell us whether you know the size of the area.", fieldId: "natural-grass-known" };
  }
  if (answers.known !== "") out.answers.push({ question: `${service} area known`, value: answers.known });
  const area = answers.known === "yes" ? naturalGrassArea(answers) : null;
  if (strict && answers.known === "yes") {
    const half = (answers.length.trim() === "") !== (answers.width.trim() === "");
    const zero = [answers.length, answers.width].some((text) => text.trim() !== "" && positive(text) === null);
    if (half || zero) return { error: "Enter both the length and the width in feet.", fieldId: "natural-grass-length" };
    if (area === null && !(naturalGrassSizes as readonly string[]).includes(answers.size)) {
      return { error: "Enter the length and width, or choose the area size.", fieldId: "natural-grass-size" };
    }
  }
  const size = area !== null ? naturalGrassSizeFor(area) : (naturalGrassSizes as readonly string[]).includes(answers.size) ? answers.size : "";
  if (size !== "") out.answers.push({ question: `${service} area size`, value: size });
  if (area !== null && strict) {
    out.measurements.push({
      label: service,
      length: Number(answers.length),
      width: Number(answers.width),
      squareFeet: area,
      linearFeet: null,
      unmeasured: false,
      service,
      installType: "",
    });
  }
  return null;
}

// ---------------------------------------------------------------- Underground

export const drainageWork = "Drainage System";

export const undergroundWorks: Option[] = [
  { value: drainageWork, detail: "Repair existing drains or install new ones." },
  { value: '1" Mainline', detail: "PVC Schedule 40, 12\" deep. The main water line for irrigation." },
  { value: '3/4" Waterline', detail: "PVC Schedule 40. A secondary water line for irrigation." },
  { value: '1" Pipe Sleeve', detail: "Protects pipes where they run under hardscapes." },
  { value: '2" Conduit', detail: "18\" deep. For low voltage lighting or other utilities." },
  { value: '3/4" Gas Line', detail: "For fire features or outdoor appliances." },
];

export const drainWorks: Option[] = [
  { value: "Repairing Existing Drains", detail: "Fix drains that are already in the ground." },
  { value: "Installing New Drains", detail: "Put in a new drainage system." },
];

export const trenchSoils: Option[] = [
  { value: "Standard Soil", detail: "Typical, easy to dig." },
  { value: "Rocky Soil", detail: "Harder to dig, may require additional work." },
  { value: "Clay Soil", detail: "Dense and slow to dig, may require additional work." },
];

/** The soil the price list knows (and the visit's location records): rocky and clay are priced alike. */
export function pricedSoil(soil: string): string {
  if (soil === "Standard Soil") return "Standard soil";
  if (soil === "Rocky Soil" || soil === "Clay Soil") return "Rocky or clay soil";
  return "";
}

export const trenchSurfaces = ["Turf grass", "Mulch / planting beds", "Gravel", "Concrete", "Interlocking pavers"] as const;

export const drainHardware: Option[] = [
  { value: "Low-profile grate / channel", detail: "A flush or narrow grated linear inlet along hardscape or edges." },
  { value: "Catch basin", detail: "A box or domed grate inlet set in low spots or turf to collect surface runoff and sediment." },
  { value: "Pop-up emitter", detail: "A spring-loaded or hinged outlet cap in the lawn that opens under water pressure to release flow." },
  { value: "Concealed French drain (rock / turf)", detail: "A gravel and fabric trench hidden under rock or turf instead of an open grate." },
];

export const drainSizes: Option[] = [
  { value: "Micro channel drain", detail: "A tiny surface opening and a shallow channel. It looks clean in pavers or concrete." },
  { value: '3" Drains', detail: "The standard size." },
  { value: '4" Drains', detail: "More capacity for heavy water flow." },
  { value: "Not sure", detail: "We will recommend a size at the site visit." },
];

/** The priced item a micro channel drain is quoted as (added to the visit's Underground items). */
export const microChannelDrain = "Micro Channel Drain";

/** The visit's priced Underground item for a customer's choice. A drain size not known yet is quoted as the standard 3" drain. */
export function pricedUnderground(work: string, drainSize: string): string {
  if (work === drainageWork) {
    if (drainSize === "Micro channel drain") return microChannelDrain;
    if (drainSize === '4" Drains') return '4" Drains';
    return '3" Drains';
  }
  if (work === '1" Pipe Sleeve') return "Pipe Sleeve";
  return has(undergroundWorks, work) ? work : "";
}

export const estimateRun = "I have an estimate";
export const runLengths = [
  "Not sure — please measure on-site",
  "Under 25 LF",
  "25–50 LF",
  "50–100 LF",
  "100+ LF",
  estimateRun,
] as const;

export const runLengthNote =
  "Final linear footage is confirmed during the site walk once we verify slope, obstacles, and a legal discharge point—any online or phone estimate is preliminary.";

/** The services breakdown shows the note under the drainage and mainline lengths. */
export function showsRunNote(work: string): boolean {
  return work === drainageWork || work === '1" Mainline';
}

/** The run's name in the length question ("how long the drain run might be"). */
export function runName(work: string): string {
  if (work === drainageWork) return "drain";
  if (work === '1" Mainline') return "mainline";
  if (work === '3/4" Waterline') return "waterline";
  if (work === '1" Pipe Sleeve') return "pipe sleeve";
  if (work === '2" Conduit') return "conduit";
  if (work === '3/4" Gas Line') return "gas line";
  return "";
}

export type RunAnswers = { soil: string; surfaces: string[]; length: string; estimate: string };
export type UndergroundAnswers = {
  works: string[];
  runs: Record<string, RunAnswers>;
  drainWork: string;
  hardware: string[];
  drainSize: string;
};

export function emptyRun(): RunAnswers {
  return { soil: "", surfaces: [], length: "", estimate: "" };
}

export function emptyUnderground(): UndergroundAnswers {
  return { works: [], runs: {}, drainWork: "", hardware: [], drainSize: "" };
}

/** Trench surfaces are asked for every run except a drain repair (the breakdown asks them for new drains). */
export function asksSurfaces(work: string, answers: UndergroundAnswers): boolean {
  return work !== drainageWork || answers.drainWork === "Installing New Drains";
}

export function collectUnderground(
  answers: UndergroundAnswers,
  strict: boolean,
  out: { answers: Answer[]; measurements: QuestionMeasurement[]; priced: string[] },
): Problem | null {
  const works = values(undergroundWorks).filter((work) => answers.works.includes(work));
  if (strict && works.length === 0) return { error: "Choose the underground work you need.", fieldId: "underground-work" };
  for (const work of works) {
    const id = (part: string) => questionId("ug", work, part);
    const run = answers.runs[work] ?? emptyRun();
    out.answers.push({ question: "Underground service", value: work });
    if (work === drainageWork) {
      if (strict && !has(drainWorks, answers.drainWork)) {
        return { error: "Choose repairing existing drains or installing new drains.", fieldId: id("work") };
      }
      if (has(drainWorks, answers.drainWork)) out.answers.push({ question: "Underground drainage work", value: answers.drainWork });
    }
    if (strict && !has(trenchSoils, run.soil)) return { error: `Choose the soil for the ${runName(work)}.`, fieldId: id("soil") };
    if (has(trenchSoils, run.soil)) out.answers.push({ question: `Underground ${work} soil`, value: run.soil });
    if (asksSurfaces(work, answers)) {
      for (const surface of trenchSurfaces) {
        if (run.surfaces.includes(surface)) out.answers.push({ question: `Underground ${work} trench surfaces`, value: surface });
      }
    }
    if (work === drainageWork) {
      for (const item of values(drainHardware)) {
        if (answers.hardware.includes(item)) out.answers.push({ question: "Underground drain hardware", value: item });
      }
      if (strict && !has(drainSizes, answers.drainSize)) return { error: "Choose a drain size.", fieldId: id("size") };
      if (has(drainSizes, answers.drainSize)) out.answers.push({ question: "Underground drain size", value: answers.drainSize });
    }
    const length = (runLengths as readonly string[]).includes(run.length) ? run.length : "";
    if (strict && length === "") return { error: `Choose how long the ${runName(work)} run might be.`, fieldId: id("length") };
    const estimate = length === estimateRun ? positive(run.estimate) : null;
    if (strict && length === estimateRun && estimate === null) {
      return { error: `Enter your estimate in linear feet for the ${runName(work)}.`, fieldId: id("estimate") };
    }
    if (length !== "") {
      out.answers.push({ question: `Underground ${work} length`, value: estimate !== null ? `Estimate: ${estimate} LF` : length });
    }
    if (!strict) continue;
    const priced = pricedUnderground(work, answers.drainSize);
    if (priced !== "" && !out.priced.includes(priced)) out.priced.push(priced);
    if (priced !== "" && estimate !== null) {
      out.measurements.push({ label: priced, length: null, width: null, squareFeet: null, linearFeet: estimate, unmeasured: false, service: "Underground", installType: priced });
    }
  }
  return null;
}

/** The one priced soil for the whole service (the older single answer): the harder soil wins, so a mixed job is not under-quoted. */
export function undergroundPricedSoil(answers: UndergroundAnswers): string {
  const soils = answers.works.map((work) => pricedSoil(answers.runs[work]?.soil ?? "")).filter((soil) => soil !== "");
  if (soils.includes("Rocky or clay soil")) return "Rocky or clay soil";
  return soils[0] ?? "";
}

/** The priced soil the customer gave for the run quoted as `priced`, or "" when they did not say. */
export function soilForPricedType(answers: Answer[], priced: string): string {
  const size = answers.find((a) => a.question === "Underground drain size")?.value ?? "";
  for (const a of answers) {
    if (a.question !== "Underground service" || pricedUnderground(a.value, size) !== priced) continue;
    const soil = answers.find((s) => s.question === `Underground ${a.value} soil`)?.value ?? "";
    if (pricedSoil(soil) !== "") return pricedSoil(soil);
  }
  return "";
}

// ---------------------------------------------------------------- Low Voltage Lighting

export const lightingService = "Low Voltage Lighting";
export const powerOutletPick = "Power Outlet";
export const lightingPick = "Low Voltage Lighting";

export const lightingPicks: Option[] = [
  { value: powerOutletPick, detail: "A new outdoor outlet." },
  { value: lightingPick, detail: "Light fixtures, with the transformer that powers them." },
];

export type FixtureType = {
  name: string;
  /** Corona models, for reference only. */
  codes: string;
  /** Kinds the customer picks within the type (step and brick lights, multi-use lights). */
  options: { name: string; codes: string }[];
  /** The visit's priced item the type is quoted as. */
  priced: string;
};

export const otherLights = "Other Lights";

export const fixtureTypes: FixtureType[] = [
  { name: "Bullet Lights", codes: "CL-550B-BK", options: [], priced: "Corona Bullet Up Lights" },
  { name: "Path Lights", codes: "CL-647B-BK, CL-717B-BK, CL-659B-BK", options: [], priced: "Corona Path Lights" },
  {
    name: "Step & Brick Lights",
    codes: "",
    options: [
      { name: "Linear Rails for Caps & Steps", codes: "CL-287-BK, CL-288-BK, CL-289-BZ" },
      { name: "Surface Mount Walls & Steps", codes: "CL-345B-GM, CL-344B-AB, CL-343B-GM" },
    ],
    priced: "Corona Step & Brick Lights",
  },
  { name: "Under Lights", codes: "CL-287-BK, CL-288-BK, CL-289-BZ", options: [], priced: "Corona Under Lights" },
  { name: "Flood Lights", codes: "CL-551B-BK", options: [], priced: "Corona Flood Lights" },
  { name: "Architectural Grade Well Lights", codes: "CL-204B-BK, CL-205B-BK, CL-206B-BK, CL-207B-BK", options: [], priced: "Corona Well Lights" },
  { name: "Wall Sconces", codes: "CL-110B-GM, CL-110B-AB", options: [], priced: "Corona Wall Sconces" },
  {
    name: "Multi-Use Lights",
    codes: "",
    options: [
      { name: "Specialty Multi-Use Light", codes: "CL-Mini-BK" },
      { name: "Recessed Well / Multi-Use Light", codes: "CL-219-GM" },
      { name: "Recessed Louvered Multi-Use Light", codes: "CL-220-SI" },
    ],
    priced: "Corona Multi-Use Lights",
  },
  { name: otherLights, codes: "", options: [], priced: "Other Lights" },
];

/** The priced lighting items the fixture types add to the visit's list (the older items stay). */
export const fixturePricedTypes = fixtureTypes.map((type) => type.priced);

export const fixtureFinishes = ["Black", "Bronze"] as const;
export const lightColors = ["Soft white", "Bright white", "Colored"] as const;
export const coronaBrand = "Corona";
export const otherBrand = "Other brand";

export type FixtureAnswers = {
  options: string[];
  count: string;
  placement: string;
  finish: string;
  light: string;
  color: string;
  brand: string;
  brandName: string;
  /** Other Lights only: what kind of light. */
  type: string;
};

export function emptyFixture(): FixtureAnswers {
  return { options: [], count: "", placement: "", finish: "", light: "", color: "", brand: coronaBrand, brandName: "", type: "" };
}

export const powerSources: Option[] = [
  { value: "Existing outlet", detail: "There is an outlet the transformer can plug into." },
  { value: "New outlet needed", detail: "We add a power outlet to the quote." },
  { value: "Not sure", detail: "We check at the site visit." },
];

export const wireChannels: Option[] = [
  { value: "1 channel", detail: "All the lights on one run." },
  { value: "More than 1 channel", detail: "The lights split across separate runs or zones." },
];

export const concreteAnswers = ["Yes", "No", "Not sure"] as const;

export type LightingAnswers = {
  picks: string[];
  fixtures: string[];
  fixture: Record<string, FixtureAnswers>;
  transformerPlace: string;
  power: string;
  channels: string;
  channelCount: string;
  distance: string;
  distanceEstimate: string;
  concrete: string;
};

export function emptyLighting(): LightingAnswers {
  return {
    picks: [],
    fixtures: [],
    fixture: {},
    transformerPlace: "",
    power: "",
    channels: "",
    channelCount: "",
    distance: "",
    distanceEstimate: "",
    concrete: "",
  };
}

export const wattsPerLight = 8;
export const transformerSpare = 0.4;
/** The transformer sizes on the price list. */
export const transformerSizes = [150, 300, 600] as const;

export type TransformerPick = { lights: number; load: number; needed: number; watts: number; count: number; priced: string };

/** 8 W a light, with at least 40% of the transformer left free: the smallest size that does it, or several of the largest. */
export function transformerFor(lights: number): TransformerPick | null {
  if (!(lights > 0)) return null;
  const load = lights * wattsPerLight;
  const needed = Math.ceil(load / (1 - transformerSpare));
  const fits = transformerSizes.find((size) => size >= needed);
  const largest = transformerSizes[transformerSizes.length - 1];
  const watts = fits ?? largest;
  const count = fits !== undefined ? 1 : Math.ceil(needed / largest);
  return { lights, load, needed, watts, count, priced: `${watts} Watt Transformer` };
}

export function chosenFixtures(answers: LightingAnswers): FixtureType[] {
  return fixtureTypes.filter((type) => answers.fixtures.includes(type.name));
}

/** How many lights, when every chosen type has a count; null otherwise (the transformer is then sized at the visit). */
export function lightTotal(answers: LightingAnswers): number | null {
  const chosen = chosenFixtures(answers);
  if (chosen.length === 0) return null;
  let total = 0;
  for (const type of chosen) {
    const count = positive(answers.fixture[type.name]?.count ?? "");
    if (count === null) return null;
    total += count;
  }
  return total;
}

export function channelCount(answers: LightingAnswers): number | null {
  if (answers.channels === "1 channel") return 1;
  if (answers.channels !== "More than 1 channel") return null;
  const count = positive(answers.channelCount);
  return count !== null && Number.isInteger(count) && count >= 2 ? count : 2;
}

/** The wire run: the distance to the lights times the channels, when the customer gave a distance in feet. */
export function wireRun(answers: LightingAnswers): number | null {
  const distance = answers.distance === estimateRun ? positive(answers.distanceEstimate) : null;
  const channels = channelCount(answers);
  return distance !== null && channels !== null ? Math.round(distance * channels) : null;
}

export function wantsLights(answers: LightingAnswers): boolean {
  return answers.picks.includes(lightingPick);
}

/** A power outlet is quoted when picked, or when the transformer needs a new one. */
export function needsOutlet(answers: LightingAnswers): boolean {
  return answers.picks.includes(powerOutletPick) || (wantsLights(answers) && answers.power === "New outlet needed");
}

/** Wire through concrete needs 2" conduit, added from Underground. */
export function needsConduit(answers: LightingAnswers): boolean {
  return wantsLights(answers) && answers.concrete === "Yes";
}

export const conduitForLights = '2" Conduit';

export function transformerText(answers: LightingAnswers): string {
  const total = lightTotal(answers);
  const pick = total === null ? null : transformerFor(total);
  if (pick === null) return "Sized at the site visit from the number of lights";
  const size = pick.count > 1 ? `${pick.count} × ${pick.watts} W` : `${pick.watts} W`;
  return `${size} (${pick.lights} lights × ${wattsPerLight} W = ${pick.load} W; with ${transformerSpare * 100}% free capacity it needs at least ${pick.needed} W)`;
}

export function collectLighting(
  answers: LightingAnswers,
  strict: boolean,
  out: { answers: Answer[]; measurements: QuestionMeasurement[]; priced: { type: string; quantity: number | null }[] },
): Problem | null {
  const service = lightingService;
  const picks = values(lightingPicks).filter((pick) => answers.picks.includes(pick));
  if (strict && picks.length === 0) return { error: "Choose a power outlet, lighting, or both.", fieldId: "lighting-picks" };
  for (const pick of picks) out.answers.push({ question: `${service} service`, value: pick });
  if (picks.includes(lightingPick)) {
    const chosen = chosenFixtures(answers);
    if (strict && chosen.length === 0) return { error: "Choose at least one type of light.", fieldId: "lighting-fixtures" };
    for (const type of chosen) {
      const a = answers.fixture[type.name] ?? emptyFixture();
      const id = (part: string) => questionId("light", type.name, part);
      const ask = (part: string) => `${service} ${type.name} ${part}`;
      const other = type.name === otherLights;
      out.answers.push({ question: `${service} fixture type`, value: type.name });
      if (type.options.length > 0) {
        const kinds = type.options.map((option) => option.name).filter((name) => a.options.includes(name));
        if (strict && kinds.length === 0) return { error: `Choose which ${type.name.toLowerCase()} you want.`, fieldId: id("options") };
        for (const kind of kinds) out.answers.push({ question: ask("style"), value: kind });
      }
      if (other) {
        if (strict && a.type.trim() === "") return { error: "Tell us the type of light you want.", fieldId: id("type") };
        if (a.type.trim() !== "") out.answers.push({ question: ask("type"), value: short(a.type) });
      }
      const count = positive(a.count);
      if (strict && a.count.trim() !== "" && (count === null || !Number.isInteger(count))) {
        return { error: `Enter how many ${type.name.toLowerCase()}, or leave it blank.`, fieldId: id("count") };
      }
      if (count !== null) out.answers.push({ question: ask("count"), value: String(count) });
      if (a.placement.trim() !== "") out.answers.push({ question: ask("placement"), value: short(a.placement) });
      const finish = other ? short(a.finish, 80) : (fixtureFinishes as readonly string[]).includes(a.finish) ? a.finish : "";
      if (strict && finish === "") {
        return { error: other ? "Enter the fixture color." : `Choose black or bronze for the ${type.name.toLowerCase()}.`, fieldId: id("finish") };
      }
      if (finish !== "") out.answers.push({ question: ask("fixture color"), value: finish });
      const light = (lightColors as readonly string[]).includes(a.light) ? a.light : "";
      if (strict && light === "") return { error: `Choose the light color for the ${type.name.toLowerCase()}.`, fieldId: id("light") };
      if (strict && light === "Colored" && a.color.trim() === "") return { error: "Enter the light color you want.", fieldId: id("color") };
      if (light !== "") out.answers.push({ question: ask("light color"), value: light === "Colored" && a.color.trim() !== "" ? `Colored: ${short(a.color, 80)}` : light });
      const brand = a.brand === coronaBrand || a.brand === otherBrand ? a.brand : "";
      if (strict && brand === "") return { error: "Choose the brand.", fieldId: id("brand") };
      if (strict && brand === otherBrand && a.brandName.trim() === "") return { error: "Enter the brand you want.", fieldId: id("brand-name") };
      if (brand !== "") out.answers.push({ question: ask("brand"), value: brand === coronaBrand ? "Corona (standard)" : `Other: ${short(a.brandName, 80)}` });
      if (strict) out.priced.push({ type: type.priced, quantity: count });
    }

    const total = lightTotal(answers);
    const pick = total === null ? null : transformerFor(total);
    out.answers.push({ question: `${service} transformer`, value: transformerText(answers) });
    if (answers.transformerPlace.trim() !== "") {
      out.answers.push({ question: `${service} transformer placement`, value: short(answers.transformerPlace) });
    }
    if (strict && !has(powerSources, answers.power)) {
      return { error: "Tell us whether there is an outlet for the transformer.", fieldId: "lighting-power" };
    }
    if (has(powerSources, answers.power)) out.answers.push({ question: `${service} power source`, value: answers.power });
    if (strict && !has(wireChannels, answers.channels)) {
      return { error: "Choose one channel or more than one.", fieldId: "lighting-channels" };
    }
    if (strict && answers.channels === "More than 1 channel" && answers.channelCount.trim() !== "") {
      const count = positive(answers.channelCount);
      if (count === null || !Number.isInteger(count) || count < 2) {
        return { error: "Enter 2 or more channels, or leave it blank.", fieldId: "lighting-channel-count" };
      }
    }
    if (answers.channels === "1 channel") out.answers.push({ question: `${service} channels`, value: "1" });
    else if (answers.channels === "More than 1 channel") {
      const count = positive(answers.channelCount);
      out.answers.push({ question: `${service} channels`, value: count !== null && count >= 2 ? `More than 1: ${count}` : "More than 1" });
    }
    const distance = (runLengths as readonly string[]).includes(answers.distance) ? answers.distance : "";
    if (strict && distance === "") {
      return { error: "Choose roughly how far the lights are from the transformer.", fieldId: "lighting-distance" };
    }
    const distanceFeet = distance === estimateRun ? positive(answers.distanceEstimate) : null;
    if (strict && distance === estimateRun && distanceFeet === null) {
      return { error: "Enter your estimate in linear feet.", fieldId: "lighting-distance-estimate" };
    }
    if (distance !== "") {
      out.answers.push({ question: `${service} distance to lights`, value: distanceFeet !== null ? `Estimate: ${distanceFeet} LF` : distance });
    }
    const wire = wireRun(answers);
    if (wire !== null) {
      const channels = channelCount(answers) ?? 1;
      out.answers.push({ question: `${service} wire run`, value: `About ${wire} LF (${distanceFeet} LF × ${channels} ${channels === 1 ? "channel" : "channels"})` });
    }
    const concrete = (concreteAnswers as readonly string[]).includes(answers.concrete) ? answers.concrete : "";
    if (strict && concrete === "") {
      return { error: "Tell us whether the wire must pass through concrete.", fieldId: "lighting-concrete" };
    }
    if (concrete !== "") out.answers.push({ question: `${service} wire through concrete`, value: concrete });
    if (needsConduit(answers)) {
      out.answers.push({ question: `${service} conduit`, value: `Added ${conduitForLights} (Underground): the wire passes through concrete` });
    }
    if (strict) {
      if (pick !== null) out.priced.push({ type: pick.priced, quantity: pick.count });
      out.priced.push({ type: "Run Loose Lay Wire", quantity: wire });
      if (wire !== null) {
        out.measurements.push({ label: "Run Loose Lay Wire", length: null, width: null, squareFeet: null, linearFeet: wire, unmeasured: false });
      }
    }
  }
  if (needsOutlet(answers)) {
    if (!picks.includes(powerOutletPick)) {
      out.answers.push({ question: `${service} power outlet`, value: "Added: a new outlet is needed for the transformer" });
    }
    if (strict) out.priced.push({ type: "Install Outlet", quantity: 1 });
  }
  return null;
}

// ---------------------------------------------------------------- Reading the answers back

export type ServiceAnswers = { naturalGrass: NaturalGrassAnswers; underground: UndergroundAnswers; lighting: LightingAnswers };

export function emptyServiceAnswers(): ServiceAnswers {
  return { naturalGrass: emptyNaturalGrass(), underground: emptyUnderground(), lighting: emptyLighting() };
}

/** The answers above, read back from a saved request, so a draft, the visit and the sales form open with them. */
export function serviceAnswersFrom(
  answers: Answer[],
  measurements: { length: number | null; width: number | null; service?: string }[] = [],
): ServiceAnswers {
  const result = emptyServiceAnswers();
  const all = (question: string) => answers.filter((a) => a.question === question).map((a) => a.value);
  const one = (question: string) => all(question)[0] ?? "";

  const grass = result.naturalGrass;
  grass.kind = one(`${naturalGrassService} type`);
  grass.variety = one(`${naturalGrassService} grass variety`);
  const known = one(`${naturalGrassService} area known`);
  grass.known = known === "yes" || known === "no" ? known : "";
  grass.size = one(`${naturalGrassService} area size`);
  const dims = measurements.find((m) => m.service === naturalGrassService && m.length !== null && m.width !== null);
  if (dims) {
    grass.length = String(dims.length);
    grass.width = String(dims.width);
  }

  const ug = result.underground;
  ug.works = all("Underground service").filter((work) => has(undergroundWorks, work));
  ug.drainWork = one("Underground drainage work");
  ug.hardware = all("Underground drain hardware");
  ug.drainSize = one("Underground drain size");
  for (const work of ug.works) {
    const length = one(`Underground ${work} length`);
    const estimate = length.match(/^Estimate: (\d+(?:\.\d+)?) LF$/);
    ug.runs[work] = {
      soil: one(`Underground ${work} soil`),
      surfaces: all(`Underground ${work} trench surfaces`),
      length: estimate ? estimateRun : length,
      estimate: estimate ? estimate[1] : "",
    };
  }

  const lights = result.lighting;
  const service = lightingService;
  lights.picks = all(`${service} service`).filter((pick) => has(lightingPicks, pick));
  lights.fixtures = all(`${service} fixture type`).filter((name) => fixtureTypes.some((type) => type.name === name));
  for (const name of lights.fixtures) {
    const ask = (part: string) => `${service} ${name} ${part}`;
    const color = one(ask("light color"));
    const brand = one(ask("brand"));
    lights.fixture[name] = {
      options: all(ask("style")),
      count: one(ask("count")),
      placement: one(ask("placement")),
      finish: one(ask("fixture color")),
      light: color.startsWith("Colored") ? "Colored" : color,
      color: color.startsWith("Colored: ") ? color.slice("Colored: ".length) : "",
      brand: brand.startsWith("Other: ") ? otherBrand : brand === "" ? "" : coronaBrand,
      brandName: brand.startsWith("Other: ") ? brand.slice("Other: ".length) : "",
      type: one(ask("type")),
    };
  }
  lights.transformerPlace = one(`${service} transformer placement`);
  lights.power = one(`${service} power source`);
  const channels = one(`${service} channels`);
  lights.channels = channels === "1" ? "1 channel" : channels.startsWith("More than 1") ? "More than 1 channel" : "";
  lights.channelCount = channels.startsWith("More than 1: ") ? channels.slice("More than 1: ".length) : "";
  const distance = one(`${service} distance to lights`);
  const distanceEstimate = distance.match(/^Estimate: (\d+(?:\.\d+)?) LF$/);
  lights.distance = distanceEstimate ? estimateRun : distance;
  lights.distanceEstimate = distanceEstimate ? distanceEstimate[1] : "";
  lights.concrete = one(`${service} wire through concrete`);
  return result;
}

// ---------------------------------------------------------------- Drafts (anything read from the browser's storage is checked)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function textList(value: unknown, allowed?: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const list = value.filter((item): item is string => typeof item === "string");
  return [...new Set(allowed ? list.filter((item) => allowed.includes(item)) : list.map((item) => item.slice(0, 200)))].slice(0, 20);
}

export function serviceAnswersFromDraft(value: Record<string, unknown>): ServiceAnswers {
  const result = emptyServiceAnswers();
  const grass = isRecord(value.naturalGrass) ? value.naturalGrass : {};
  result.naturalGrass = {
    kind: text(grass.kind),
    variety: text(grass.variety),
    known: grass.known === "yes" || grass.known === "no" ? grass.known : "",
    length: text(grass.length, 8),
    width: text(grass.width, 8),
    size: text(grass.size),
  };
  const ug = isRecord(value.underground) ? value.underground : {};
  const runs: Record<string, RunAnswers> = {};
  if (isRecord(ug.runs)) {
    for (const work of values(undergroundWorks)) {
      const run = ug.runs[work];
      if (!isRecord(run)) continue;
      runs[work] = {
        soil: text(run.soil),
        surfaces: textList(run.surfaces, trenchSurfaces),
        length: text(run.length),
        estimate: text(run.estimate, 8),
      };
    }
  }
  result.underground = {
    works: textList(ug.works, values(undergroundWorks)),
    runs,
    drainWork: text(ug.drainWork),
    hardware: textList(ug.hardware, values(drainHardware)),
    drainSize: text(ug.drainSize),
  };
  const lights = isRecord(value.lighting) ? value.lighting : {};
  const fixture: Record<string, FixtureAnswers> = {};
  if (isRecord(lights.fixture)) {
    for (const type of fixtureTypes) {
      const a = lights.fixture[type.name];
      if (!isRecord(a)) continue;
      fixture[type.name] = {
        options: textList(a.options, type.options.map((option) => option.name)),
        count: text(a.count, 8),
        placement: text(a.placement),
        finish: text(a.finish, 80),
        light: text(a.light),
        color: text(a.color, 80),
        brand: text(a.brand),
        brandName: text(a.brandName, 80),
        type: text(a.type),
      };
    }
  }
  result.lighting = {
    picks: textList(lights.picks, values(lightingPicks)),
    fixtures: textList(lights.fixtures, fixtureTypes.map((type) => type.name)),
    fixture,
    transformerPlace: text(lights.transformerPlace),
    power: text(lights.power),
    channels: text(lights.channels),
    channelCount: text(lights.channelCount, 8),
    distance: text(lights.distance),
    distanceEstimate: text(lights.distanceEstimate, 8),
    concrete: text(lights.concrete),
  };
  return result;
}

/** What the service board's hover card lists for these services: the customer's choices, not the visit's priced items. */
export const customerIncludes: Record<string, string[]> = {
  [naturalGrassService]: ["SOD: Tall Fescue, Bermuda, St. Augustine", "Reseeding"],
  Underground: values(undergroundWorks),
  [lightingService]: [powerOutletPick, ...fixtureTypes.map((type) => type.name), "Transformer"],
};
