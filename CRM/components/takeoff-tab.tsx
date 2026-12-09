"use client";

/* The project's Takeoff tab (PRD 4.2, redone in D-154): add kits sized from the approved quote, then one table of the materials with what is
   needed, in stock and to order, and the orders for what is short. The backend (convex/crm/takeoff.ts) does the arithmetic. */

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { READINESS_LABEL } from "@/convex/crm/lib/purchaseOrders";
import { moneyCents, quoteMonthDay } from "@/lib/format";
import { Icon } from "./icon";
import { PurchaseOrders } from "./purchase-orders";
import { useStaff } from "./staff-context";
import { CountDialog } from "./stock-dialogs";
import { TakeoffKits } from "./takeoff-kits";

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
  const usage = useQuery(api.crm.stock.usage, { id });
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
          {t.lines.length > 0 && <button type="button" className="btn" onClick={download}>Download CSV</button>}
          {t.lines.length > 0 && <button type="button" className="btn" onClick={() => window.print()}>Print</button>}
        </span>
      </div>
      {usage?.recordedAt && <p className="muted">Taken from stock when the job went to Construction, {quoteMonthDay(usage.recordedAt)}.</p>}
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
                <span className="tk-expandrow">
                  <button type="button" className="btn link" onClick={() => setClosed(new Set(headings))}>Collapse all</button>
                  <button type="button" className="btn link" onClick={() => setClosed(new Set())}>Expand all</button>
                </span>
              )}
            </span>
          </div>
          <table className="table op-table stack st-tr">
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
                    <table className="table op-table stack st-tr">
                      <colgroup><col /><col style={{ width: 100 }} /><col style={{ width: 90 }} /><col style={{ width: 80 }} /><col style={{ width: 80 }} />{t.canSeeCosts && <col style={{ width: 100 }} />}<col style={{ width: 130 }} /><col style={{ width: 196 }} /></colgroup>
                      <tbody>
                        {rows.map((l) => (
                          <tr key={l.id}>
                  <td><b>{l.name}</b>{l.sku && <span className="muted"> {l.sku}</span>}<div className="muted op-text">{l.supplier || "No supplier yet"}{l.leadTimeDays !== null ? ` · ${l.leadTimeDays} d lead time` : ""}</div>{l.calcError && <div className="cat-bad">{l.calcError}</div>}{l.notes && <div className="muted op-text">{l.notes}</div>}</td>
                  <td data-label="Unit">{l.unit}</td>
                  <td className="num" data-label="Needed">{l.qtyOverride !== null ? <><b>{l.qtyOverride}</b><div className="muted">typed</div></> : l.calcQty === null ? "—" : l.calcQty}</td>
                          <td className="num" data-label="In stock">{t.stockUsedAt !== null || l.onHand === null || l.inStock === null ? <span className="muted">—</span> : <>{l.inStock}{l.inStock < l.onHand && <div className="muted">of {l.onHand}</div>}</>}</td>
                          <td className="num" data-label="To order"><span className={(toOrder.get(l.name) ?? 0) > 0 ? "tk-short" : "muted"}>{toOrder.get(l.name) ?? 0}</span></td>
                          {t.canSeeCosts && <td className="num" data-label="Cost">{costOf.get(l.name) == null ? "—" : moneyCents(costOf.get(l.name)!)}</td>}
                          <td data-label="Status">{t.stockUsedAt !== null ? <span className="po-chip delivered">Used</span> : statusOf.get(l.id) ? <span className={`po-chip ${statusOf.get(l.id)}`}>{READINESS_LABEL[statusOf.get(l.id)!]}</span> : <span className="muted">—</span>}</td>
                  <td className="wide">
                    {canEdit && (
                      <span className="job-rowbtns tk-noprint">
                        <button type="button" className="btn icon" aria-label={`Count stock of ${l.name}`} data-tip="Count the stock" disabled={!l.materialId} onClick={() => setCounting(l)}><Icon name="package" size={18} /></button>
                        <Link className="btn icon" aria-label={`Open ${l.name} in the Stock page`} data-tip="Open in the Stock page" href="/stock"><Icon name="arrowupright" size={18} /></Link>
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
      {counting?.materialId && <CountDialog businessId={businessId} material={{ id: counting.materialId, name: counting.name, unit: counting.unit, inStock: counting.onHand ?? 0 }} onClose={() => setCounting(null)} />}
    </section>
  );
}
