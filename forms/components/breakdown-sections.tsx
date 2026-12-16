"use client";

/* The questions of the client's services breakdown, part 2 (D-240): Natural Grass, Underground and Low Voltage Lighting, as the customer
   answers them. The rules and the wording are in convex/shared/serviceQuestions.ts. The CRM has a copy of this file in
   components/intake/breakdown-sections.tsx (only the import paths differ): change both together. */

import { Droplets, Lightbulb, type LucideIcon, Plug, Sprout, Waves, Zap } from "lucide-react";
import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";
import { decimalInput, type DiscoveryState } from "@/convex/shared/discovery";
import {
  asksSurfaces,
  concreteAnswers,
  conduitForLights,
  coronaBrand,
  drainageWork,
  drainHardware,
  drainSizes,
  drainWorks,
  emptyFixture,
  emptyRun,
  estimateRun,
  fixtureFinishes,
  fixtureTypes,
  type FixtureAnswers,
  type FixtureType,
  lightColors,
  lightingPicks,
  type LightingAnswers,
  naturalGrassArea,
  naturalGrassKinds,
  naturalGrassSizeFor,
  naturalGrassSizes,
  type NaturalGrassAnswers,
  needsConduit,
  needsOutlet,
  type Option,
  otherBrand,
  otherLights,
  powerOutletPick,
  powerSources,
  questionId,
  type RunAnswers,
  runLengthNote,
  runLengths,
  runName,
  showsRunNote,
  sodVarieties,
  transformerText,
  trenchSoils,
  trenchSurfaces,
  type UndergroundAnswers,
  undergroundWorks,
  wantsLights,
  wireChannels,
  wireRun,
} from "@/convex/shared/serviceQuestions";
import { InstallCard } from "@/components/ui/install-card";
import { Collapse } from "@/components/ui/collapse";
import { RequiredStar, TextField } from "@/components/ui/fields";
import { toggleRadio } from "@/components/ui/inputs";

type Shared = {
  form: DiscoveryState;
  setForm: Dispatch<SetStateAction<DiscoveryState>>;
  problems: Record<string, string>;
  clearProblem: (id: string) => void;
};

/** Pictures for the choices, by value, under public/images/breakdown. None has come from the client yet (D-240): until then each choice
 *  shows a plain tile with an icon. Add a file and its entry here to show it. */
const pictures: Record<string, string> = {};

const plain = (list: readonly string[]): Option[] => list.map((value) => ({ value, detail: "" }));

/** A question with a list of answers, one or several, each with an optional line under it. */
function Choices({
  id,
  legend,
  hint,
  required = false,
  options,
  value = "",
  selected = [],
  multiple = false,
  error,
  onChange,
}: {
  id: string;
  legend: string;
  hint?: string;
  required?: boolean;
  options: Option[];
  value?: string;
  selected?: string[];
  multiple?: boolean;
  error?: string;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;
  return (
    <fieldset
      id={id}
      className={["ug-soil", multiple ? "ug-soil--multi" : "", error ? "is-invalid" : ""].filter(Boolean).join(" ")}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend>
        {legend}
        {required ? <RequiredStar /> : null}
        {hint ? <span className="breakdown-hint">{hint}</span> : null}
      </legend>
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {options.map((option) => {
        const checked = multiple ? selected.includes(option.value) : value === option.value;
        return (
          <label key={option.value} className={option.detail ? "ug-soil__option" : "ug-soil__option ug-soil__option--plain"}>
            <input
              type={multiple ? "checkbox" : "radio"}
              name={multiple ? undefined : id}
              {...(multiple
                ? { checked, onChange: () => onChange(option.value) }
                : toggleRadio(checked, () => onChange(option.value), () => onChange("")))}
            />
            <span className="ug-soil__mark" aria-hidden="true" />
            <span className="ug-soil__name">{option.value}</span>
            {option.detail ? <span className="ug-soil__detail">{option.detail}</span> : null}
          </label>
        );
      })}
    </fieldset>
  );
}

/** A question answered by picture cards (the breakdown's "show pictures"). */
function PictureChoices({
  id,
  legend,
  required = false,
  options,
  value = "",
  selected = [],
  multiple = false,
  icon: Icon,
  error,
  onChange,
}: {
  id: string;
  legend: string;
  required?: boolean;
  options: Option[];
  value?: string;
  selected?: string[];
  multiple?: boolean;
  icon: LucideIcon;
  error?: string;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;
  return (
    <fieldset
      id={id}
      className={error ? "breakdown-pictures is-invalid" : "breakdown-pictures"}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend>
        {legend}
        {required ? <RequiredStar /> : null}
      </legend>
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="breakdown-pictures__grid">
        {options.map((option) => {
          const checked = multiple ? selected.includes(option.value) : value === option.value;
          const src = pictures[option.value];
          return (
            <label key={option.value} className={checked ? "breakdown-picture is-selected" : "breakdown-picture"}>
              <input
                type={multiple ? "checkbox" : "radio"}
                name={multiple ? undefined : id}
                {...(multiple
                  ? { checked, onChange: () => onChange(option.value) }
                  : toggleRadio(checked, () => onChange(option.value), () => onChange("")))}
              />
              {src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" className="breakdown-picture__image" />
              ) : (
                <span className="breakdown-picture__image breakdown-picture__fallback" aria-hidden="true">
                  <Icon strokeWidth={1.5} />
                </span>
              )}
              <span className="breakdown-picture__name">{option.value}</span>
              {option.detail ? <span className="breakdown-picture__detail">{option.detail}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="breakdown-note">{children}</p>;
}

function Card({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="review-card breakdown-card">
      <h2>
        <span className="review-card__icon">
          <Icon strokeWidth={1.75} aria-hidden="true" />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
const wholeNumber = (text: string) => text.replace(/\D/g, "").slice(0, 5);

// ---------------------------------------------------------------- Natural Grass

export function NaturalGrassSection({ form, setForm, problems, clearProblem, sized }: Shared & { sized: boolean }) {
  const answers = form.naturalGrass;
  const set = (patch: Partial<NaturalGrassAnswers>, ...ids: string[]) => {
    for (const id of ids) clearProblem(id);
    setForm((current) => ({ ...current, naturalGrass: { ...current.naturalGrass, ...patch } }));
  };
  const area = naturalGrassArea(answers);
  const sizes = naturalGrassSizes.map((value) => ({ value, detail: "" }));
  return (
    <Card icon={Sprout} title="Natural Grass">
      <PictureChoices
        id="natural-grass-kind"
        legend="What type of natural grass do you want?"
        required
        icon={Sprout}
        options={naturalGrassKinds}
        value={answers.kind}
        error={problems["natural-grass-kind"]}
        onChange={(kind) => set({ kind, variety: kind === "SOD" ? answers.variety : "" }, "natural-grass-kind")}
      />
      <Collapse open={answers.kind === "SOD"}>
        <PictureChoices
          id="natural-grass-variety"
          legend="Which grass variety?"
          required
          icon={Sprout}
          options={sodVarieties}
          value={answers.variety}
          error={problems["natural-grass-variety"]}
          onChange={(variety) => set({ variety }, "natural-grass-variety")}
        />
      </Collapse>
      {sized ? (
        <>
          <Choices
            id="natural-grass-known"
            legend="Do you know the approximate measurement of the area?"
            required
            options={[
              { value: "Yes", detail: "Enter the length and width." },
              { value: "No", detail: "Choose a size if you have an idea, or we measure it on site." },
            ]}
            value={answers.known === "yes" ? "Yes" : answers.known === "no" ? "No" : ""}
            error={problems["natural-grass-known"]}
            onChange={(value) => set({ known: value === "Yes" ? "yes" : value === "No" ? "no" : "" }, "natural-grass-known")}
          />
          <Collapse open={answers.known === "yes"}>
            <div className="breakdown-row">
              <TextField
                id="natural-grass-length"
                label="Length (ft)"
                inputMode="decimal"
                placeholder="e.g. 20"
                value={answers.length}
                error={problems["natural-grass-length"]}
                onChange={(length) => set({ length: decimalInput(length) }, "natural-grass-length", "natural-grass-size")}
              />
              <TextField
                id="natural-grass-width"
                label="Width (ft)"
                inputMode="decimal"
                placeholder="e.g. 25"
                value={answers.width}
                onChange={(width) => set({ width: decimalInput(width) }, "natural-grass-length", "natural-grass-size")}
              />
            </div>
            {area !== null ? (
              <Note>
                {answers.length} × {answers.width} ft = <strong>{area.toLocaleString("en-US")} sq ft</strong>, area size {naturalGrassSizeFor(area)}.
              </Note>
            ) : null}
          </Collapse>
          <Collapse open={answers.known !== "" && area === null}>
            <Choices
              id="natural-grass-size"
              legend="Area size"
              hint={answers.known === "no" ? "Optional: leave it and we measure it on site." : "Or choose the size."}
              options={sizes}
              value={answers.size}
              error={problems["natural-grass-size"]}
              onChange={(size) => set({ size }, "natural-grass-size")}
            />
          </Collapse>
        </>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------- Underground

function RunLength({
  id,
  name,
  length,
  estimate,
  note,
  problems,
  onLength,
  onEstimate,
}: {
  id: (part: string) => string;
  name: string;
  length: string;
  estimate: string;
  note: boolean;
  problems: Record<string, string>;
  onLength: (value: string) => void;
  onEstimate: (value: string) => void;
}) {
  return (
    <div className="breakdown-stack">
      <Choices
        id={id("length")}
        legend={`Do you have a rough estimate of how long the ${name} run might be (in linear feet), or would you prefer we measure it on-site?`}
        required
        options={plain(runLengths).map((option) => (option.value === estimateRun ? { value: estimateRun, detail: "Enter it below." } : option))}
        value={length}
        error={problems[id("length")]}
        onChange={onLength}
      />
      <Collapse open={length === estimateRun}>
        <TextField
          id={id("estimate")}
          label="Your estimate (linear feet)"
          inputMode="numeric"
          placeholder="e.g. 40"
          value={estimate}
          error={problems[id("estimate")]}
          onChange={(value) => onEstimate(wholeNumber(value))}
        />
      </Collapse>
      {note ? <Note>{runLengthNote}</Note> : null}
    </div>
  );
}

export function UndergroundQuestions({ form, setForm, problems, clearProblem }: Shared) {
  const answers = form.underground;
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const set = (patch: Partial<UndergroundAnswers>, ...ids: string[]) => {
    for (const id of ids) clearProblem(id);
    setForm((current) => ({ ...current, underground: { ...current.underground, ...patch } }));
  };
  const setRun = (work: string, patch: Partial<RunAnswers>, ...ids: string[]) => {
    for (const id of ids) clearProblem(id);
    setForm((current) => {
      const runs = current.underground.runs;
      return { ...current, underground: { ...current.underground, runs: { ...runs, [work]: { ...(runs[work] ?? emptyRun()), ...patch } } } };
    });
  };
  return (
    <Card icon={Waves} title="Underground">
      <div className="demo-types breakdown-stack" id="underground-work">
        <span className="breakdown-question">
          What type of underground service is required?
          <RequiredStar />
        </span>
        {problems["underground-work"] ? (
          <p className="field-error" role="alert">
            {problems["underground-work"]}
          </p>
        ) : null}
        {undergroundWorks.map(({ value: work, detail }) => {
          const checked = answers.works.includes(work);
          const run = answers.runs[work] ?? emptyRun();
          const id = (part: string) => questionId("ug", work, part);
          return (
            <InstallCard
              key={work}
              title={work}
              detail={detail}
              checked={checked}
              expanded={!folded[work]}
              panelId={`${id("panel")}`}
              onSelect={() => {
                setFolded((current) => ({ ...current, [work]: false }));
                set({ works: toggle(answers.works, work) }, "underground-work");
              }}
              onFold={() => setFolded((current) => ({ ...current, [work]: !current[work] }))}
            >
              <div className="breakdown-stack">
                {work === drainageWork ? (
                  <Choices
                    id={id("work")}
                    legend="What do you need?"
                    required
                    options={drainWorks}
                    value={answers.drainWork}
                    error={problems[id("work")]}
                    onChange={(drainWork) => set({ drainWork }, id("work"))}
                  />
                ) : null}
                <Choices
                  id={id("soil")}
                  legend="What are the soil and ground conditions?"
                  required
                  options={trenchSoils}
                  value={run.soil}
                  error={problems[id("soil")]}
                  onChange={(soil) => setRun(work, { soil }, id("soil"))}
                />
                {asksSurfaces(work, answers) ? (
                  <Choices
                    id={id("surfaces")}
                    legend="Will trenches cut through any of the following surfaces?"
                    hint="Select all that apply."
                    multiple
                    options={plain(trenchSurfaces)}
                    selected={run.surfaces}
                    onChange={(surface) => setRun(work, { surfaces: toggle(run.surfaces, surface) })}
                  />
                ) : null}
                {work === drainageWork ? (
                  <>
                    <PictureChoices
                      id={id("hardware")}
                      legend="Do you have preferences on visible hardware? Select one or more."
                      multiple
                      icon={Droplets}
                      options={drainHardware}
                      selected={answers.hardware}
                      onChange={(item) => set({ hardware: toggle(answers.hardware, item) })}
                    />
                    <Choices
                      id={id("size")}
                      legend="Drain size"
                      required
                      options={drainSizes}
                      value={answers.drainSize}
                      error={problems[id("size")]}
                      onChange={(drainSize) => set({ drainSize }, id("size"))}
                    />
                  </>
                ) : null}
                <RunLength
                  id={id}
                  name={runName(work)}
                  length={run.length}
                  estimate={run.estimate}
                  note={showsRunNote(work)}
                  problems={problems}
                  onLength={(length) => setRun(work, { length }, id("length"), id("estimate"))}
                  onEstimate={(estimate) => setRun(work, { estimate }, id("estimate"))}
                />
              </div>
            </InstallCard>
          );
        })}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- Low Voltage Lighting

function FixtureQuestions({
  type,
  answers,
  problems,
  onChange,
}: {
  type: FixtureType;
  answers: FixtureAnswers;
  problems: Record<string, string>;
  onChange: (patch: Partial<FixtureAnswers>, ...ids: string[]) => void;
}) {
  const id = (part: string) => questionId("light", type.name, part);
  const other = type.name === otherLights;
  const src = pictures[type.name];
  return (
    <div className="breakdown-stack">
      <div className="breakdown-fixture">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`Example of ${type.name.toLowerCase()}`} className="breakdown-picture__image" />
        ) : (
          <span className="breakdown-picture__image breakdown-picture__fallback" aria-hidden="true">
            <Lightbulb strokeWidth={1.5} />
          </span>
        )}
        <span className="breakdown-codes">
          {type.codes ? `Corona models, for reference only: ${type.codes}.` : other ? "Tell us the type, brand, colors and where you want them." : "Choose the kinds you want below."}
        </span>
      </div>
      {type.options.length > 0 ? (
        <Choices
          id={id("options")}
          legend="Which kind?"
          required
          multiple
          options={type.options.map((option) => ({ value: option.name, detail: `Corona models for reference: ${option.codes}` }))}
          selected={answers.options}
          error={problems[id("options")]}
          onChange={(name) => onChange({ options: toggle(answers.options, name) }, id("options"))}
        />
      ) : null}
      {other ? (
        <TextField
          id={id("type")}
          label="What type of light?"
          required
          placeholder="e.g. string lights"
          maxLength={200}
          value={answers.type}
          error={problems[id("type")]}
          onChange={(value) => onChange({ type: value }, id("type"))}
        />
      ) : null}
      <div className="breakdown-row">
        <TextField
          id={id("count")}
          label="How many? (if you know)"
          inputMode="numeric"
          placeholder="e.g. 6"
          value={answers.count}
          error={problems[id("count")]}
          onChange={(value) => onChange({ count: wholeNumber(value) }, id("count"))}
        />
        <TextField
          id={id("placement")}
          label="Where do you want them?"
          placeholder="e.g. along the front walkway"
          maxLength={200}
          value={answers.placement}
          onChange={(value) => onChange({ placement: value })}
        />
      </div>
      {other ? (
        <TextField
          id={id("finish")}
          label="Color of the fixture"
          required
          placeholder="e.g. black"
          maxLength={80}
          value={answers.finish}
          error={problems[id("finish")]}
          onChange={(value) => onChange({ finish: value }, id("finish"))}
        />
      ) : (
        <Choices
          id={id("finish")}
          legend="Color of the fixture"
          required
          options={plain(fixtureFinishes)}
          value={answers.finish}
          error={problems[id("finish")]}
          onChange={(finish) => onChange({ finish }, id("finish"))}
        />
      )}
      <Choices
        id={id("light")}
        legend="Light color"
        required
        options={plain(lightColors)}
        value={answers.light}
        error={problems[id("light")]}
        onChange={(light) => onChange({ light }, id("light"), id("color"))}
      />
      <Collapse open={answers.light === "Colored"}>
        <TextField
          id={id("color")}
          label="Which color?"
          required
          placeholder="e.g. blue"
          maxLength={80}
          value={answers.color}
          error={problems[id("color")]}
          onChange={(color) => onChange({ color }, id("color"))}
        />
      </Collapse>
      <Choices
        id={id("brand")}
        legend="Brand preference"
        required
        options={[
          { value: coronaBrand, detail: "Our standard brand." },
          { value: otherBrand, detail: "Tell us which one." },
        ]}
        value={answers.brand}
        error={problems[id("brand")]}
        onChange={(brand) => onChange({ brand }, id("brand"), id("brand-name"))}
      />
      <Collapse open={answers.brand === otherBrand}>
        <TextField
          id={id("brand-name")}
          label="Which brand?"
          required
          maxLength={80}
          value={answers.brandName}
          error={problems[id("brand-name")]}
          onChange={(brandName) => onChange({ brandName }, id("brand-name"))}
        />
      </Collapse>
    </div>
  );
}

export function LightingQuestions({ form, setForm, problems, clearProblem }: Shared) {
  const answers = form.lighting;
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const set = (patch: Partial<LightingAnswers>, ...ids: string[]) => {
    for (const id of ids) clearProblem(id);
    setForm((current) => ({ ...current, lighting: { ...current.lighting, ...patch } }));
  };
  const setFixture = (name: string, patch: Partial<FixtureAnswers>, ...ids: string[]) => {
    for (const id of ids) clearProblem(id);
    setForm((current) => {
      const fixture = current.lighting.fixture;
      return { ...current, lighting: { ...current.lighting, fixture: { ...fixture, [name]: { ...(fixture[name] ?? emptyFixture()), ...patch } } } };
    });
  };
  const lights = wantsLights(answers);
  const outletAdded = needsOutlet(answers) && !answers.picks.includes(powerOutletPick);
  const wire = wireRun(answers);
  return (
    <Card icon={Lightbulb} title="Low Voltage Lighting">
      <PictureChoices
        id="lighting-picks"
        legend="Select the service. Select all that apply."
        required
        multiple
        icon={Plug}
        options={lightingPicks}
        selected={answers.picks}
        error={problems["lighting-picks"]}
        onChange={(pick) => set({ picks: toggle(answers.picks, pick) }, "lighting-picks")}
      />
      {outletAdded ? <Note>Power Outlet is added: the transformer needs a new outlet.</Note> : null}
      <Collapse open={lights}>
        <div className="breakdown-stack">
          <div className="demo-types breakdown-stack" id="lighting-fixtures">
            <span className="breakdown-question">
              Which types of light? Select all that apply.
              <RequiredStar />
            </span>
            {problems["lighting-fixtures"] ? (
              <p className="field-error" role="alert">
                {problems["lighting-fixtures"]}
              </p>
            ) : null}
            {fixtureTypes.map((type) => {
              const checked = answers.fixtures.includes(type.name);
              return (
                <InstallCard
                  key={type.name}
                  title={type.name === otherLights ? "Other type of lights" : type.name}
                  detail={type.codes ? `Corona ${type.codes}` : type.options.length > 0 ? type.options.map((o) => o.name).join(", ") : "Tell us the type, brand and colors."}
                  checked={checked}
                  expanded={!folded[type.name]}
                  panelId={questionId("light", type.name, "panel")}
                  onSelect={() => {
                    setFolded((current) => ({ ...current, [type.name]: false }));
                    set({ fixtures: toggle(answers.fixtures, type.name) }, "lighting-fixtures");
                  }}
                  onFold={() => setFolded((current) => ({ ...current, [type.name]: !current[type.name] }))}
                >
                  <FixtureQuestions
                    type={type}
                    answers={answers.fixture[type.name] ?? emptyFixture()}
                    problems={problems}
                    onChange={(patch, ...ids) => setFixture(type.name, patch, ...ids)}
                  />
                </InstallCard>
              );
            })}
          </div>

          <div className="breakdown-sub">
            <h3>
              <Zap size={18} aria-hidden="true" /> Transformer
            </h3>
            <p className="breakdown-hint">
              Required for low voltage lighting. We size it for you: about 8 W a light, keeping at least 40% of its capacity free.
            </p>
            <Note>
              <strong>Transformer:</strong> {transformerText(answers)}
            </Note>
            <TextField
              id="lighting-transformer-place"
              label="Where should the transformer go?"
              placeholder="We usually install it near the pool equipment"
              maxLength={200}
              value={answers.transformerPlace}
              onChange={(transformerPlace) => set({ transformerPlace })}
            />
            <Choices
              id="lighting-power"
              legend="The transformer plugs into an outlet. Is there one we can use?"
              required
              options={powerSources}
              value={answers.power}
              error={problems["lighting-power"]}
              onChange={(power) => set({ power }, "lighting-power")}
            />
            <Choices
              id="lighting-channels"
              legend="Do you want the lights on one channel or more than one?"
              required
              options={wireChannels}
              value={answers.channels}
              error={problems["lighting-channels"]}
              onChange={(channels) => set({ channels }, "lighting-channels", "lighting-channel-count")}
            />
            <Collapse open={answers.channels === "More than 1 channel"}>
              <TextField
                id="lighting-channel-count"
                label="How many channels? (if you know)"
                inputMode="numeric"
                placeholder="e.g. 2"
                value={answers.channelCount}
                error={problems["lighting-channel-count"]}
                onChange={(value) => set({ channelCount: wholeNumber(value).slice(0, 2) }, "lighting-channel-count")}
              />
            </Collapse>
            <Choices
              id="lighting-distance"
              legend="Roughly how far are the lights from the transformer (in linear feet)?"
              required
              options={plain(runLengths).map((option) => (option.value === estimateRun ? { value: estimateRun, detail: "Enter it below." } : option))}
              value={answers.distance}
              error={problems["lighting-distance"]}
              onChange={(distance) => set({ distance }, "lighting-distance", "lighting-distance-estimate")}
            />
            <Collapse open={answers.distance === estimateRun}>
              <TextField
                id="lighting-distance-estimate"
                label="Your estimate (linear feet)"
                inputMode="numeric"
                placeholder="e.g. 40"
                value={answers.distanceEstimate}
                error={problems["lighting-distance-estimate"]}
                onChange={(value) => set({ distanceEstimate: wholeNumber(value) }, "lighting-distance-estimate")}
              />
            </Collapse>
            {wire !== null ? (
              <Note>
                <strong>Wire run:</strong> about {wire} LF.
              </Note>
            ) : null}
            <Choices
              id="lighting-concrete"
              legend="Must the wire pass through concrete?"
              required
              options={plain(concreteAnswers)}
              value={answers.concrete}
              error={problems["lighting-concrete"]}
              onChange={(concrete) => set({ concrete }, "lighting-concrete")}
            />
            {needsConduit(answers) ? (
              <Note>{conduitForLights} from Underground is added for the wire under concrete.</Note>
            ) : null}
          </div>
        </div>
      </Collapse>
    </Card>
  );
}
