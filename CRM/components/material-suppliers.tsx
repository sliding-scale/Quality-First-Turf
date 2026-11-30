"use client";

/* A material's suppliers (D-139): who carries it, in order of preference, with that supplier's own price and lead time where they differ from the
   material's. The first active one is suggested on takeoffs and orders. */

import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { centsFromText } from "@/convex/crm/lib/catalogue";
import { MAX_MATERIAL_SUPPLIERS } from "@/convex/crm/lib/suppliers";
import { Icon } from "./icon";

export type SupplierEntry = { supplierId: Id<"suppliers">; name: string; active: boolean; cost: string; lead: string; oftenOut: boolean };

export const badEntry = (e: SupplierEntry) => ({ cost: !!e.cost.trim() && centsFromText(e.cost) === null, lead: !!e.lead.trim() && Number(e.lead) > 365 });

export function MaterialSuppliers({ businessId, value, onChange, typed, canCost, unit, tried }: {
  businessId: Id<"businesses">; value: SupplierEntry[]; onChange: (next: SupplierEntry[]) => void;
  /** A name typed on the material before there was a supplier list. */
  typed: string; canCost: boolean; unit: string; tried: boolean;
}) {
  const choices = useQuery(api.crm.suppliers.choices, { businessId, materialIds: [] });
  const free = (choices ?? []).filter((c) => !value.some((v) => v.supplierId === c.id));
  const set = (i: number, patch: Partial<SupplierEntry>) => onChange(value.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };

  return (
    <fieldset className="ms">
      <legend>Suppliers, in order of preference</legend>
      {value.length === 0 && typed && <p className="muted">“{typed}” is not on the supplier list. Add a supplier to replace it.</p>}
      {value.length > 0 && (
        <ol className="ms-list">
          {value.map((v, i) => {
            const bad = badEntry(v);
            return (
              <li key={v.supplierId}>
                <div className="ms-head">
                  <b>{i + 1}. {v.name}{!v.active && <span className="muted"> (off)</span>}</b>
                  <span className="ms-btns">
                    <button type="button" className="icon-btn" aria-label={`Move ${v.name} up`} data-tip="Move up" disabled={i === 0} onClick={() => move(i, -1)}><span className="ms-turn"><Icon name="chevleft" size={20} /></span></button>
                    <button type="button" className="icon-btn" aria-label={`Move ${v.name} down`} data-tip="Move down" disabled={i === value.length - 1} onClick={() => move(i, 1)}><span className="ms-turn"><Icon name="chevright" size={20} /></span></button>
                    <button type="button" className="icon-btn" aria-label={`Remove ${v.name}`} data-tip="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button>
                  </span>
                </div>
                <div className="ms-fields">
                  {canCost && <div className={`field${tried && bad.cost ? " bad" : ""}`}><label htmlFor={`ms-c-${v.supplierId}`}>Their price per {unit || "unit"} ($)</label><input id={`ms-c-${v.supplierId}`} inputMode="decimal" aria-invalid={tried && bad.cost} placeholder="Same as above" value={v.cost} onChange={(e) => set(i, { cost: e.target.value.replace(/[^\d.]/g, "") })} /><span className="err">Enter dollars and cents.</span></div>}
                  <div className={`field${tried && bad.lead ? " bad" : ""}`}><label htmlFor={`ms-l-${v.supplierId}`}>Their lead time (days)</label><input id={`ms-l-${v.supplierId}`} inputMode="numeric" aria-invalid={tried && bad.lead} placeholder="Usual" value={v.lead} onChange={(e) => set(i, { lead: e.target.value.replace(/\D/g, "").slice(0, 3) })} /><span className="err">Between 0 and 365 days.</span></div>
                  <label className="sc-check ms-out"><input type="checkbox" checked={v.oftenOut} onChange={(e) => set(i, { oftenOut: e.target.checked })} /> Often runs out</label>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {choices !== undefined && choices.length === 0 && value.length === 0 ? (
        <p className="muted">No suppliers yet. <Link href="/settings/suppliers">Add them under Settings, Suppliers.</Link></p>
      ) : (
        <div className="field">
          <label htmlFor="ms-add">Add a supplier</label>
          <select
            id="ms-add" value="" disabled={choices === undefined || free.length === 0 || value.length >= MAX_MATERIAL_SUPPLIERS}
            onChange={(e) => {
              const s = free.find((c) => c.id === e.target.value);
              if (s) onChange([...value, { supplierId: s.id, name: s.name, active: true, cost: "", lead: "", oftenOut: false }]);
            }}
          >
            <option value="">Choose a supplier…</option>
            {free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}
    </fieldset>
  );
}
