"use client";

/* Linking and unlinking one material's suppliers from the Stock page, without opening the whole material (user, 2026-11-30). The list itself
   is the one on the material form (D-139). */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { centsFromText } from "@/convex/crm/lib/catalogue";
import { clock, failure } from "@/lib/pipeline";
import { badEntry, MaterialSuppliers, type SupplierEntry } from "./material-suppliers";
import { PipelineModal } from "./pipeline-dialogs";
import { useUI } from "./ui-provider";

type Data = NonNullable<FunctionReturnType<typeof api.crm.materials.one>>;

export function MaterialSuppliersDialog({ businessId, id, name, onClose }: { businessId: Id<"businesses">; id: Id<"materials">; name: string; onClose: () => void }) {
  const data = useQuery(api.crm.materials.one, { id });
  return (
    <PipelineModal title={`Suppliers: ${name}`} onClose={onClose} className="au-modal cat-modal">
      {(close) => (data === undefined ? <div className="sk" style={{ height: 140 }} /> : data === null ? <p className="muted">That material no longer exists.</p> : <Form businessId={businessId} data={data} close={close} />)}
    </PipelineModal>
  );
}

function Form({ businessId, data, close }: { businessId: Id<"businesses">; data: Data; close: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.materials.setSuppliers);
  const m = data.material;
  const [list, setList] = useState<SupplierEntry[]>(() => m.suppliers.map((s) => ({
    supplierId: s.supplierId, name: s.name, active: s.active, cost: s.costCents === null ? "" : (s.costCents / 100).toFixed(2), lead: s.leadTimeDays === null ? "" : String(s.leadTimeDays), oftenOut: s.oftenOut,
  })));
  // The name typed on the material before there was a supplier list, until it is removed.
  const [typed, setTyped] = useState(m.suppliers.length === 0 ? m.typed : "");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (list.some((x) => { const b = badEntry(x); return (data.canSeeCosts && b.cost) || b.lead; })) return;
    setBusy(true);
    setError("");
    try {
      await save({
        id: m.id, now: clock(), ...(m.typed && !typed ? { removeTyped: true } : {}),
        suppliers: list.map((x) => {
          const cents = data.canSeeCosts && x.cost.trim() ? centsFromText(x.cost) : null;
          return { supplierId: x.supplierId, oftenOut: x.oftenOut, ...(typeof cents === "number" ? { costCents: cents } : {}), ...(x.lead.trim() ? { leadTimeDays: Number(x.lead) } : {}) };
        }),
      });
      toast("Suppliers saved.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <fieldset disabled={!data.canEdit} className="cat-fields">
        {typed && list.length === 0 && <button type="button" className="btn small" onClick={() => setTyped("")}>Remove “{typed}”</button>}
        <MaterialSuppliers businessId={businessId} value={list} onChange={setList} typed={typed} canCost={data.canSeeCosts} unit={m.unit} tried={tried} />
        <p className="muted">Takeoff lines already made keep the supplier they have until they are refreshed from the material.</p>
      </fieldset>
      {error && <p className="modal-error" role="alert">{error}</p>}
      <div className="modal-foot">
        <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || !data.canEdit}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}
