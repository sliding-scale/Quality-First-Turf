"use client";

/* The project's Takeoff tab (PRD 4.2, redone in D-154): add kits sized from the approved quote, then one table of the materials with what is
   needed, in stock and to order, and the orders for what is short. The backend (convex/crm/takeoff.ts) does the arithmetic. */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { centsFromText } from "@/convex/crm/lib/catalogue";
import { READINESS_LABEL } from "@/convex/crm/lib/purchaseOrders";
import { moneyCents, quoteMonthDay } from "@/lib/format";
import { failure } from "@/lib/pipeline";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { PurchaseOrders } from "./purchase-orders";
import { useStaff } from "./staff-context";
import { CountDialog, UseDialog } from "./stock-dialogs";
import { SupplierPicker, useSupplierChoices } from "./supplier-picker";
import { TakeoffKits } from "./takeoff-kits";
import { useUI } from "./ui-provider";

type Takeoff = NonNullable<FunctionReturnType<typeof api.crm.takeoff.get>>;
type Line = Takeoff["lines"][number];
type PurchaseData = NonNullable<FunctionReturnType<typeof api.crm.purchaseOrders.list>>;

const csv = (v: string | number) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export function TakeoffTab({ id, businessId, title }: { id: Id<"opportunities">; businessId: Id<"businesses">; title: string }) {
  const staff = useStaff();
  const t = useQuery(api.crm.takeoff.get, { id });
  const kits = useQuery(api.crm.materialKits.list, { businessId });
  const po = useQuery(api.crm.purchaseOrders.list, { id });
  const canEdit = staff.can("pipelinePreplanning", "edit");
  if (t === undefined) return <div className="card op-card"><div className="sk" style={{ height: 160 }} /></div>;
  if (t === null) return <div className="card op-card"><p className="muted">A takeoff starts once the project is Closed Won.</p></div>;
  return (
    <div className="op-body one tk">
      <TakeoffKits id={id} t={t} kits={kits ?? []} canEdit={canEdit} />
      <Materials id={id} businessId={businessId} title={title} t={t} canEdit={canEdit} po={po} />
      <PurchaseOrders id={id} canEdit={canEdit} />
    </div>
  );
}

function Materials({ id, businessId, title, t, canEdit, po }: { id: Id<"opportunities">; businessId: Id<"businesses">; title: string; t: Takeoff; canEdit: boolean; po: PurchaseData | null | undefined }) {
  const { toast } = useUI();
  const refresh = useMutation(api.crm.takeoff.refreshLine);
  const remove = useMutation(api.crm.takeoff.removeLine);
  const usage = useQuery(api.crm.stock.usage, { id });
  const [using, setUsing] = useState(false);
  const [editing, setEditing] = useState<Line | null>(null);
  const [counting, setCounting] = useState<Line | null>(null);
  // Which sections are folded away. Kept per project in this browser; with no saved choice, a long takeoff starts with every section but the first folded.
  const storeKey = `tk-closed-${id}`;
  const [closed, setClosed] = useState<Set<string>>(() => {
    try {
      const saved = window.localStorage.getItem(storeKey);
      if (saved !== null) return new Set(JSON.parse(saved) as string[]);
    } catch { /* private window or blocked storage: start from the default */ }
    const groups = [...new Set(t.lines.map((l) => l.category))];
    return t.lines.length > 15 ? new Set(groups.slice(1)) : new Set();
  });
  useEffect(() => {
    try { window.localStorage.setItem(storeKey, JSON.stringify([...closed])); } catch { /* not saved, nothing breaks */ }
  }, [closed, storeKey]);
  // The table is split under headings, as the kits list is: each material's heading, in the order the headings first appear, with the lines inside one keeping their order.
  // One table for what to order, what is short, what it costs and whether it is on its way: the three lists this tab used to have, joined.
  const [groupBy, setGroupBy] = useState<"job" | "supplier">("job");
  const groupOf = (l: Line) => (groupBy === "job" ? l.category : l.supplierGroup || "No supplier yet");
  const headings = [...new Set(t.lines.map(groupOf))];
  const costOf = new Map(t.summary.suppliers.flatMap((g) => g.lines.map((l) => [l.name, l.costCents] as const)));
  const statusOf = new Map((po?.readiness.lines ?? []).map((l) => [l.id, l.state] as const));
  const sumCost = (rows: Line[]) => rows.reduce((n, l) => n + (costOf.get(l.name) ?? 0), 0);
  const toOrder = new Map(t.summary.suppliers.flatMap((s) => s.lines.map((l) => [l.name, l.toOrder] as const)));
  const fail = (e: unknown, fallback: string) => toast(failure(e, fallback));

  function download() {
    const rows: (string | number)[][] = [["Material requirements", title], [], ["Supplier", "Material", "Unit", "Needed", "In stock", "To order", ...(t.canSeeCosts ? ["Unit cost", "Cost"] : []), "Lead time (days)"]];
    for (const g of t.summary.suppliers) for (const l of g.lines) rows.push([g.supplier, l.name, l.unit, l.qty, l.inStock ?? "", l.toOrder, ...(t.canSeeCosts ? [l.unitCostCents === null ? "" : (l.unitCostCents / 100).toFixed(2), l.costCents === null ? "" : (l.costCents / 100).toFixed(2)] : []), l.leadTimeDays ?? ""]);
    if (t.canSeeCosts) rows.push([], ["Total", "", "", "", "", "", "", (t.summary.totalCents / 100).toFixed(2)]);
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(csv).join(",")).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "material-requirements.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="card op-card op-wide">
      <div className="op-sechead">
        <h2>Materials</h2>
        <span className="job-rowbtns tk-noprint">
          <Link className="btn" href="/stock"><Icon name="package" size={16} /> Open stock</Link>
          {canEdit && t.lines.length > 0 && usage && usage.recordedAt === null && <button type="button" className={`btn${usage.finished ? " primary" : ""}`} onClick={() => setUsing(true)}>Record materials used</button>}
          {t.lines.length > 0 && <button type="button" className="btn" onClick={download}>Download CSV</button>}
          {t.lines.length > 0 && <button type="button" className="btn" onClick={() => window.print()}>Print</button>}
        </span>
      </div>
      {usage?.recordedAt ? <p className="muted">What this job used was recorded {quoteMonthDay(usage.recordedAt)} by {usage.recordedBy}.</p> : usage?.finished && <p className="au-warn" role="status">This job is finished. Record what it used so stock stays right.</p>}
      {po && po.readiness.lines.length > 0 && t.stockUsedAt === null && (
        <p className={`po-ready${po.readiness.ready ? " ok" : ""}`}>{po.readiness.ready ? "Materials are ready: everything is in stock or delivered." : "Materials not ready: order what is short below."}</p>
      )}
      {t.lines.length === 0 ? (
        <p className="muted">No materials yet. Add a kit above.</p>
      ) : (
        <div className="op-scroll">
          <div className="tk-groupbar">
            <span className="muted">{t.lines.length} material{t.lines.length === 1 ? "" : "s"} in {headings.length} section{headings.length === 1 ? "" : "s"}</span>
            <span className="tk-noprint">
              <span className="tk-seg" role="group" aria-label="Group the materials by">
                <button type="button" aria-pressed={groupBy === "job"} className={groupBy === "job" ? "on" : undefined} onClick={() => setGroupBy("job")}>Kind of job</button>
                <button type="button" aria-pressed={groupBy === "supplier"} className={groupBy === "supplier" ? "on" : undefined} onClick={() => setGroupBy("supplier")}>Supplier</button>
              </span>
              {headings.length > 1 && (
                <>
                  <button type="button" className="btn link" onClick={() => setClosed(new Set(headings))}>Collapse all</button>
                  <button type="button" className="btn link" onClick={() => setClosed(new Set())}>Expand all</button>
                </>
              )}
            </span>
          </div>
          <table className="table op-table">
            <colgroup><col /><col style={{ width: 100 }} /><col style={{ width: 90 }} /><col style={{ width: 80 }} /><col style={{ width: 80 }} />{t.canSeeCosts && <col style={{ width: 100 }} />}<col style={{ width: 130 }} /><col style={{ width: 196 }} /></colgroup>
            <thead><tr><th>Material</th><th>Unit</th><th className="num">Needed</th><th className="num">In stock</th><th className="num">To order</th>{t.canSeeCosts && <th className="num">Cost</th>}<th>Status</th><th /></tr></thead>
          </table>
          {headings.map((h) => {
            const rows = t.lines.filter((l) => groupOf(l) === h);
            const open = !closed.has(h);
            return (
              <section className="tk-block" key={h}>
                <button type="button" className="tk-grouphead" aria-expanded={open} onClick={() => setClosed((c) => { const n = new Set(c); if (n.has(h)) n.delete(h); else n.add(h); return n; })}>
                  <span className={`tk-chev${open ? " open" : ""}`}><Icon name="chevright" size={16} /></span>
                  <b>{h || "Other"}</b>
                  <span className="muted">{rows.length} material{rows.length === 1 ? "" : "s"}{groupBy === "supplier" && rows.some((l) => l.leadTimeDays !== null) ? ` · ${Math.max(...rows.map((l) => l.leadTimeDays ?? 0))} d lead time` : ""}{t.canSeeCosts && sumCost(rows) > 0 ? ` · ${moneyCents(sumCost(rows))}` : ""}</span>
                </button>
                <div className="tk-collapse" data-open={open}>
                  <div className="tk-collapse-inner">
                    <table className="table op-table">
                      <colgroup><col /><col style={{ width: 100 }} /><col style={{ width: 90 }} /><col style={{ width: 80 }} /><col style={{ width: 80 }} />{t.canSeeCosts && <col style={{ width: 100 }} />}<col style={{ width: 130 }} /><col style={{ width: 196 }} /></colgroup>
                      <tbody>
                        {rows.map((l) => (
                          <tr key={l.id}>
                  <td><b>{l.name}</b>{l.sku && <span className="muted"> {l.sku}</span>}<div className="muted op-text">{l.supplier || "No supplier yet"}{l.leadTimeDays !== null ? ` · ${l.leadTimeDays} d lead time` : ""}</div>{l.calcError && <div className="cat-bad">{l.calcError}</div>}{l.notes && <div className="muted op-text">{l.notes}</div>}</td>
                  <td>{l.unit}</td>
                  <td className="num">{l.qtyOverride !== null ? <><b>{l.qtyOverride}</b><div className="muted">typed</div></> : l.calcQty === null ? "—" : l.calcQty}</td>
                          <td className="num">{t.stockUsedAt !== null || l.onHand === null || l.inStock === null ? <span className="muted">—</span> : <>{l.inStock}{l.inStock < l.onHand && <div className="muted">of {l.onHand}</div>}</>}</td>
                          <td className="num"><span className={(toOrder.get(l.name) ?? 0) > 0 ? "tk-short" : "muted"}>{toOrder.get(l.name) ?? 0}</span></td>
                          {t.canSeeCosts && <td className="num">{costOf.get(l.name) == null ? "—" : moneyCents(costOf.get(l.name)!)}</td>}
                          <td>{t.stockUsedAt !== null ? <span className="po-chip delivered">Used</span> : statusOf.get(l.id) ? <span className={`po-chip ${statusOf.get(l.id)}`}>{READINESS_LABEL[statusOf.get(l.id)!]}</span> : <span className="muted">—</span>}</td>
                  <td>
                    {canEdit && (
                      <span className="job-rowbtns tk-noprint">
                        <button type="button" className="btn icon" aria-label={`Count stock of ${l.name}`} data-tip="Count the stock" disabled={!l.materialId} onClick={() => setCounting(l)}><Icon name="package" size={18} /></button>
                        <button type="button" className="btn icon" aria-label="Edit line" data-tip="Quantity, supplier and lead time" onClick={() => setEditing(l)}><Icon name="pencil" size={18} /></button>
                        <button type="button" className="btn icon" aria-label="Refresh from the material" data-tip="Read the material and its formula again" disabled={!l.materialId} onClick={() => void refresh({ lineId: l.id as Id<"takeoffLines"> }).catch((e) => fail(e, "That could not be refreshed."))}><Icon name="timeline" size={18} /></button>
                        <button type="button" className="btn icon" aria-label="Remove line" data-tip="Remove" onClick={() => void remove({ lineId: l.id as Id<"takeoffLines"> }).catch((e) => fail(e, "That could not be removed."))}><Icon name="trash" size={18} /></button>
                      </span>
                    )}
                  </td>
                  </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
      {using && <UseDialog id={id} title={title} onClose={() => setUsing(false)} />}
      {editing && <LineDialog line={editing} businessId={businessId} canCost={t.canSeeCosts} onClose={() => setEditing(null)} />}
      {counting?.materialId && <CountDialog businessId={businessId} material={{ id: counting.materialId, name: counting.name, unit: counting.unit, inStock: counting.onHand ?? 0 }} onClose={() => setCounting(null)} />}
    </section>
  );
}

function LineDialog({ line, businessId, canCost, onClose }: { line: Line; businessId: Id<"businesses">; canCost: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.takeoff.updateLine);
  const [qty, setQty] = useState(line.qtyOverride === null ? "" : String(line.qtyOverride));
  const [supplier, setSupplier] = useState(line.supplier);
  const [supplierId, setSupplierId] = useState(line.supplierId);
  const choices = useSupplierChoices(businessId, line.materialId ? [line.materialId] : []);
  const [lead, setLead] = useState(line.leadTimeDays === null ? "" : String(line.leadTimeDays));
  const [cost, setCost] = useState(line.unitCostCents === null ? "" : (line.unitCostCents / 100).toFixed(2));
  const [notes, setNotes] = useState(line.notes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const costCents = cost.trim() ? centsFromText(cost) : null;

  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    if (costCents === null && cost.trim()) { setError("Enter the cost as dollars and cents."); return; }
    setBusy(true);
    setError("");
    try {
      await save({ lineId: line.id as Id<"takeoffLines">, qtyOverride: qty.trim() ? Number(qty) : null, supplier, supplierId, leadTimeDays: lead.trim() ? Number(lead) : null, unitCostCents: costCents, notes });
      toast("Line saved.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <PipelineModal title={line.name} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate className="cat-fields">
          <p className="muted">Worked out: {line.calcQty === null ? "not yet" : `${line.calcQty} ${line.unit}`}. Type your own quantity to use that instead; clear it to use the worked-out one.</p>
          <div className="field"><label htmlFor="tl-qty">Quantity to order ({line.unit})</label><input id="tl-qty" inputMode="decimal" placeholder={line.calcQty === null ? "" : String(line.calcQty)} value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} /></div>
          <div className="field">
            <label htmlFor="tl-supplier">Supplier</label>
            <SupplierPicker
              id="tl-supplier" choices={choices} several={false} supplierId={supplierId} name={supplier}
              onPick={(p) => {
                setSupplierId(p.supplierId);
                setSupplier(p.name);
                // Their lead time and price come with them; both can still be changed here.
                if (p.supplierId === line.supplierId && p.name === line.supplier) {
                  setLead(line.leadTimeDays === null ? "" : String(line.leadTimeDays));
                  if (canCost) setCost(line.unitCostCents === null ? "" : (line.unitCostCents / 100).toFixed(2));
                } else if (p.choice?.forMaterial) {
                  setLead(p.choice.leadTimeDays === null ? "" : String(p.choice.leadTimeDays));
                  if (canCost) setCost(p.choice.costCents === null ? "" : (p.choice.costCents / 100).toFixed(2));
                }
              }}
            />
          </div>
          <div className="field"><label htmlFor="tl-lead">Lead time (days)</label><input id="tl-lead" inputMode="numeric" value={lead} onChange={(e) => setLead(e.target.value.replace(/\D/g, ""))} /></div>
                    {canCost && <div className="field"><label htmlFor="tl-cost">Cost per {line.unit} ($)</label><input id="tl-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></div>}
          <div className="field"><label htmlFor="tl-notes">Notes</label><textarea id="tl-notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </form>
      )}
    </PipelineModal>
  );
}
