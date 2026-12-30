"use client";

/* Material kits on a job (user, 2026-11-30): every line of the approved quote is listed, the line on the left and its kits on the right, with a
   picker to add one. The quote gives the size; a small box appears for each number it does not give. Kits not tied to a quote line (or a job
   with no approved quote) go on the last row. */

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { quoteInput } from "@/convex/crm/lib/takeoffKits";
import { clock, failure } from "@/lib/pipeline";
import { Icon } from "./icon";
import { useUI } from "./ui-provider";

type Takeoff = NonNullable<FunctionReturnType<typeof api.crm.takeoff.get>>;
type Line = NonNullable<Takeoff["quote"]>["lines"][number];
export type KitChoice = { id: Id<"materialKits">; name: string; group: string; uses: string[] };

const qtyText = (l: Line) => `${l.quantity}${l.unit === "SF" ? " sq ft" : l.unit === "LF" ? " linear ft" : l.unit ? ` ${l.unit}` : ""}`;

export function TakeoffKits({ id, t, kits, canEdit }: { id: Id<"opportunities">; t: Takeoff; kits: KitChoice[]; canEdit: boolean }) {
  const lines = t.quote?.lines ?? [];
  const loose = t.kits.filter((k) => !k.quoteLineId || !lines.some((l) => l.id === k.quoteLineId));
  // Default kits from the quote lines' products (client feedback, 2026-12-29): the ones the quote sizes are added once, by themselves.
  const { toast } = useUI();
  const applyDefaults = useMutation(api.crm.takeoff.applyDefaultKits);
  const applying = useRef(false);
  const pending = t.kitDefaultsPending;
  useEffect(() => {
    if (!canEdit || pending === 0 || applying.current) return;
    applying.current = true;
    applyDefaults({ id, now: clock() })
      .then((r) => { if (r.added) toast(r.added === 1 ? "1 default kit added from the quote." : `${r.added} default kits added from the quote.`); })
      .catch((e) => toast(failure(e, "The default kits could not be added.")))
      .finally(() => { applying.current = false; });
  }, [applyDefaults, canEdit, id, pending, toast]);
  return (
    <section className="card op-card op-wide tk-noprint" aria-labelledby="tk-add">
      <h2 id="tk-add">Kits{t.quote ? <small className="op-sub"> · quote #{t.quote.number}</small> : null}</h2>
      <p className="muted">{t.quote ? "Choose the kit for each line of the approved quote. The quote gives the size." : "This job has no approved quote yet, so add kits below and type the numbers each one needs."}</p>
      <div className="tk-lines">
        <div className="tk-lhead" aria-hidden="true"><span>Quote line</span><span>Kits</span></div>
        {lines.map((l) => (
          <KitRow key={l.id} id={id} t={t} kits={kits} canEdit={canEdit} line={l} added={t.kits.filter((k) => k.quoteLineId === l.id)}
            suggested={canEdit ? t.kitSuggestions.filter((x) => x.quoteLineId === l.id).flatMap((x) => kits.filter((k) => k.id === x.kitId)) : []} />
        ))}
        {(lines.length === 0 || loose.length > 0 || canEdit) && <KitRow id={id} t={t} kits={kits} canEdit={canEdit} line={null} added={loose} />}
      </div>
    </section>
  );
}

function KitRow({ id, t, kits, canEdit, line, added, suggested = [] }: { id: Id<"opportunities">; t: Takeoff; kits: KitChoice[]; canEdit: boolean; line: Line | null; added: Takeoff["kits"]; suggested?: KitChoice[] }) {
  const { toast } = useUI();
  const set = useMutation(api.crm.takeoff.setKit);
  const remove = useMutation(api.crm.takeoff.removeKit);
  const [kitId, setKitId] = useState("");
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const measure = (key: string, value: number) => {
    const i = t.inputList.find((x) => x.key === key);
    return `${i?.label ?? key} ${value} ${i?.unit ?? ""}`.trim();
  };
  const missingFor = (k: KitChoice) => {
    const fromKey = line ? quoteInput(line.unit, k.uses) : null;
    return { fromKey, missing: t.inputList.filter((i) => k.uses.includes(i.key) && i.key !== fromKey) };
  };
  const kit = kits.find((k) => k.id === kitId);
  const { fromKey, missing } = kit ? missingFor(kit) : { fromKey: null, missing: [] };

  async function add(k: KitChoice, typed: Record<string, string>) {
    setBusy(true);
    setError("");
    try {
      const need = missingFor(k).missing;
      await set({
        id, kitId: k.id, ...(line ? { quoteLineId: line.id } : {}),
        numbers: Object.fromEntries(need.flatMap((i) => (Number(typed[i.key]) > 0 ? [[i.key, Number(typed[i.key])]] : []))), now: clock(),
      });
      toast(`${k.name} added.`);
      setKitId("");
      setNumbers({});
    } catch (err) {
      setError(failure(err, "The kit could not be added."));
    } finally {
      setBusy(false);
    }
  }

  // A kit the quote fully sizes is added as soon as it is picked; one that needs other numbers asks for them first.
  function pick(value: string) {
    setError("");
    setNumbers({});
    const k = kits.find((x) => x.id === value);
    if (k && missingFor(k).missing.length === 0) void add(k, {});
    else setKitId(value);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (kit) void add(kit, numbers);
  }

  const taken = new Set(added.map((k) => k.kitId as string));
  return (
    <div className="tk-line">
      <div className="tk-lname">
        {line ? <><b>{line.name}</b><small>{qtyText(line)}</small></> : <><b>Not on the quote</b><small>Numbers typed by hand</small></>}
      </div>
      <div className="tk-lkits">
        {added.map((k) => (
          <div key={`${k.kitId}-${k.quoteLineId ?? ""}`} className="tk-lkit">
            <div>
              <b>{k.name}</b>
              <small>{[k.fromQuote ? measure(k.fromQuote.key, k.fromQuote.value) : "", ...Object.entries(k.numbers).map(([key, value]) => measure(key, value))].filter(Boolean).join(" · ") || "No numbers"}</small>
            </div>
            {canEdit && (
              <button type="button" className="icon-btn" aria-label={`Remove ${k.name}`} data-tip="Remove" onClick={() => void remove({ id, kitId: k.kitId, ...(k.quoteLineId ? { quoteLineId: k.quoteLineId } : {}), now: clock() }).catch((e) => toast(failure(e, "The kit could not be removed.")))}>
                <Icon name="trash" size={18} />
              </button>
            )}
          </div>
        ))}
        {line && suggested.map((k) => <SuggestedKit key={k.id} id={id} t={t} line={line} kit={k} />)}
        {canEdit && (
          <form className="tk-kitform" onSubmit={submit} noValidate>
            <select aria-label={line ? `Kit for ${line.name}` : "Kit not on the quote"} value={kitId} disabled={busy} onChange={(e) => pick(e.target.value)}>
              <option value="">{kits.length === 0 ? "No kits yet" : added.length ? "Add another kit…" : "Choose a kit…"}</option>
              {[...new Set(kits.map((k) => k.group))].map((g) => (
                <optgroup key={g} label={g || "Other"}>
                  {kits.filter((k) => k.group === g).map((k) => <option key={k.id} value={k.id} disabled={taken.has(k.id)}>{k.name}</option>)}
                </optgroup>
              ))}
            </select>
            {kit && (
              <>
                {fromKey && line && <p className="tk-fromquote"><Icon name="check" size={16} /> From the quote: {measure(fromKey, line.quantity)}</p>}
                <fieldset className="tk-missing">
                  <legend>{fromKey ? "Numbers the quote does not give" : "Numbers this kit needs"}</legend>
                  {missing.map((i) => (
                    <div className="field" key={i.key}>
                      <label htmlFor={`tk-n-${line?.id ?? "x"}-${i.key}`}>{i.label} ({i.unit})</label>
                      <input id={`tk-n-${line?.id ?? "x"}-${i.key}`} inputMode="decimal" value={numbers[i.key] ?? ""} onChange={(e) => setNumbers((v) => ({ ...v, [i.key]: e.target.value.replace(/[^\d.]/g, "") }))} />
                    </div>
                  ))}
                  <p className="muted">Leave a box empty if this job has none.</p>
                </fieldset>
                <div className="tk-kitactions">
                  <button type="submit" className="btn primary" disabled={busy}>{busy ? "Adding…" : `Add ${kit.name}`}</button>
                  <button type="button" className="btn" disabled={busy} onClick={() => { setKitId(""); setNumbers({}); }}>Cancel</button>
                </div>
              </>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
          </form>
        )}
        {!canEdit && added.length === 0 && <span className="muted">No kit</span>}
      </div>
    </div>
  );
}

/** A default kit of the line's product that needs numbers the quote does not give (client feedback, 2026-12-29): the same boxes as the picker,
 *  with Add, or Not needed so it is not offered again. */
function SuggestedKit({ id, t, line, kit }: { id: Id<"opportunities">; t: Takeoff; line: Line; kit: KitChoice }) {
  const { toast } = useUI();
  const set = useMutation(api.crm.takeoff.setKit);
  const dismiss = useMutation(api.crm.takeoff.dismissDefaultKit);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fromKey = quoteInput(line.unit, kit.uses);
  const missing = t.inputList.filter((i) => kit.uses.includes(i.key) && i.key !== fromKey);
  const measure = (key: string, value: number) => {
    const i = t.inputList.find((x) => x.key === key);
    return `${i?.label ?? key} ${value} ${i?.unit ?? ""}`.trim();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await set({ id, kitId: kit.id, quoteLineId: line.id, numbers: Object.fromEntries(missing.flatMap((i) => (Number(numbers[i.key]) > 0 ? [[i.key, Number(numbers[i.key])]] : []))), now: clock() });
      toast(`${kit.name} added.`);
    } catch (err) {
      setError(failure(err, "The kit could not be added."));
      setBusy(false);
    }
  }

  return (
    <form className="tk-kitform tk-suggest fade-in" onSubmit={(e) => void submit(e)} noValidate>
      <p className="tk-fromquote"><Icon name="check" size={16} /> Default kit for this product: {kit.name}</p>
      {fromKey && line.quantity > 0 && <p className="muted" style={{ margin: 0 }}>From the quote: {measure(fromKey, line.quantity)}</p>}
      {missing.length > 0 && (
        <fieldset className="tk-missing">
          <legend>{fromKey ? "Numbers the quote does not give" : "Numbers this kit needs"}</legend>
          {missing.map((i) => (
            <div className="field" key={i.key}>
              <label htmlFor={`tk-s-${line.id}-${kit.id}-${i.key}`}>{i.label} ({i.unit})</label>
              <input id={`tk-s-${line.id}-${kit.id}-${i.key}`} inputMode="decimal" value={numbers[i.key] ?? ""} onChange={(e) => setNumbers((v) => ({ ...v, [i.key]: e.target.value.replace(/[^\d.]/g, "") }))} />
            </div>
          ))}
          <p className="muted">Leave a box empty if this job has none.</p>
        </fieldset>
      )}
      <div className="tk-kitactions">
        <button type="submit" className="btn primary" disabled={busy}>{busy ? "Adding…" : `Add ${kit.name}`}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => { setBusy(true); dismiss({ id, kitId: kit.id, quoteLineId: line.id, now: clock() }).catch((err) => { toast(failure(err, "That could not be saved.")); setBusy(false); }); }}>Not needed</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
