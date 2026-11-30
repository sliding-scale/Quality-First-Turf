"use client";

/* Adding material kits to a job (user, 2026-11-30): pick a kit and the quote line it belongs to; the quote gives the size, and a small box
   appears for each number it does not give. The added kits are listed under it. */

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { quoteInput } from "@/convex/crm/lib/takeoffKits";
import { clock, failure } from "@/lib/pipeline";
import { Icon } from "./icon";
import { useUI } from "./ui-provider";

type Takeoff = NonNullable<FunctionReturnType<typeof api.crm.takeoff.get>>;
export type KitChoice = { id: Id<"materialKits">; name: string; group: string; uses: string[] };

export function TakeoffKits({ id, t, kits, canEdit }: { id: Id<"opportunities">; t: Takeoff; kits: KitChoice[]; canEdit: boolean }) {
  const { toast } = useUI();
  const set = useMutation(api.crm.takeoff.setKit);
  const remove = useMutation(api.crm.takeoff.removeKit);
  const lines = t.quote?.lines ?? [];
  const [kitId, setKitId] = useState("");
  // With one line on the quote it is the one; otherwise the person picks.
  const [picked, setPicked] = useState<string | null>(null);
  const lineId = picked ?? (lines.length === 1 ? lines[0].id : "");
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const kit = kits.find((k) => k.id === kitId);
  const line = lines.find((l) => l.id === lineId);
  const fromKey = kit && line ? quoteInput(line.unit, kit.uses) : null;
  const missing = kit ? t.inputList.filter((i) => kit.uses.includes(i.key) && i.key !== fromKey) : [];
  const measure = (key: string, value: number) => {
    const i = t.inputList.find((x) => x.key === key);
    return `${i?.label ?? key} ${value} ${i?.unit ?? ""}`.trim();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!kit) return;
    setBusy(true);
    setError("");
    try {
      await set({
        id, kitId: kit.id, ...(line ? { quoteLineId: line.id } : {}),
        numbers: Object.fromEntries(missing.flatMap((i) => (Number(numbers[i.key]) > 0 ? [[i.key, Number(numbers[i.key])]] : []))), now: clock(),
      });
      toast(`${kit.name} added.`);
      setKitId("");
      setNumbers({});
    } catch (err) {
      setError(failure(err, "The kit could not be added."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card op-card op-wide tk-noprint" aria-labelledby="tk-add">
      <h2 id="tk-add">Add a kit</h2>
      {!t.quote && <p className="muted">This job has no approved quote yet, so type the numbers each kit needs.</p>}
      {canEdit && (
        <form className="tk-kitform" onSubmit={(e) => void submit(e)} noValidate>
          <div className="tk-kitrow">
            <div className="field">
              <label htmlFor="tk-kit">Kit</label>
              <select id="tk-kit" value={kitId} onChange={(e) => { setKitId(e.target.value); setNumbers({}); setError(""); }}>
                <option value="">{kits.length === 0 ? "No kits yet" : "Choose a kit…"}</option>
                {[...new Set(kits.map((k) => k.group))].map((g) => (
                  <optgroup key={g} label={g || "Other"}>{kits.filter((k) => k.group === g).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</optgroup>
                ))}
              </select>
            </div>
            {lines.length > 0 && (
              <div className="field">
                <label htmlFor="tk-line">For this line of quote #{t.quote!.number}</label>
                <select id="tk-line" value={lineId} onChange={(e) => { setPicked(e.target.value); setError(""); }}>
                  <option value="">Not on the quote</option>
                  {lines.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.quantity}{l.unit === "SF" ? " sq ft" : l.unit === "LF" ? " linear ft" : ""}</option>)}
                </select>
              </div>
            )}
          </div>
          {kit && (
            <>
              {fromKey && line && <p className="tk-fromquote"><Icon name="check" size={16} /> From the quote: {measure(fromKey, line.quantity)}</p>}
              {missing.length > 0 && (
                <fieldset className="tk-missing">
                  <legend>{fromKey ? "Numbers the quote does not give" : "Numbers this kit needs"}</legend>
                  {missing.map((i) => (
                    <div className="field" key={i.key}>
                      <label htmlFor={`tk-n-${i.key}`}>{i.label} ({i.unit})</label>
                      <input id={`tk-n-${i.key}`} inputMode="decimal" value={numbers[i.key] ?? ""} onChange={(e) => setNumbers((v) => ({ ...v, [i.key]: e.target.value.replace(/[^\d.]/g, "") }))} />
                    </div>
                  ))}
                  <p className="muted">Leave a box empty if this job has none.</p>
                </fieldset>
              )}
            </>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div><button type="submit" className="btn primary" disabled={!kit || busy}>{busy ? "Adding…" : "Add kit"}</button></div>
        </form>
      )}
      {t.kits.length > 0 && (
        <ul className="tk-added" aria-label="Kits on this job">
          {t.kits.map((k) => (
            <li key={`${k.kitId}-${k.quoteLineId ?? ""}`}>
              <div>
                <b>{k.name}</b>
                <small>{[k.service, k.fromQuote ? measure(k.fromQuote.key, k.fromQuote.value) : "", ...Object.entries(k.numbers).map(([key, value]) => measure(key, value))].filter(Boolean).join(" · ")}</small>
              </div>
              {canEdit && (
                <button type="button" className="btn small" onClick={() => void remove({ id, kitId: k.kitId, ...(k.quoteLineId ? { quoteLineId: k.quoteLineId } : {}), now: clock() }).catch((e) => toast(failure(e, "The kit could not be removed.")))}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
