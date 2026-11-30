"use client";

/* The project's purchase orders and material readiness (PRD 4.4, plan 2026-11-20-purchase-orders), on the Takeoff tab. Orders are made from the
   takeoff, one draft per supplier; each can be given an expected date, placed, marked delivered or cancelled. Readiness (In stock, Not ordered,
   Ordered, Delivered) is worked out by the backend from the takeoff and the live orders. */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PO_LABEL } from "@/convex/crm/lib/purchaseOrders";
import { arrangeChoices } from "@/convex/crm/lib/suppliers";
import { moneyCents } from "@/lib/format";
import { clock, failure } from "@/lib/pipeline";
import { todayKey } from "@/lib/schedule";
import { DeliverDialog } from "./stock-dialogs";
import { HowToOrder, SupplierPicker, useSupplierChoices } from "./supplier-picker";
import { useUI } from "./ui-provider";
import { dayFromKey, dayKey, dayLabel } from "./work-package-tab";

type Data = NonNullable<FunctionReturnType<typeof api.crm.purchaseOrders.list>>;
type Order = Data["orders"][number];

export function PurchaseOrders({ id, canEdit }: { id: Id<"opportunities">; canEdit: boolean }) {
  const { toast } = useUI();
  const data = useQuery(api.crm.purchaseOrders.list, { id });
  const create = useMutation(api.crm.purchaseOrders.createFromTakeoff);
  const [busy, setBusy] = useState(false);
  if (data === undefined) return <section className="card op-card"><div className="sk" style={{ height: 120 }} /></section>;
  if (data === null) return null;
  const r = data.readiness;

  async function make() {
    setBusy(true);
    try {
      const n = await create({ id, now: clock() });
      toast(n === 1 ? "1 draft order made." : `${n} draft orders made.`);
    } catch (e) {
      toast(failure(e, "The orders could not be made."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card op-card op-wide po">
      <div className="op-sechead">
        <h2>Purchase orders</h2>
        <span className="job-rowbtns tk-noprint">
          <Link className="btn" href="/stock?tab=orders">All orders</Link>
          {canEdit && <button type="button" className="btn primary" disabled={busy || data.toOrderCount === 0} onClick={() => void make()} data-tip={data.toOrderCount === 0 ? "Everything is in stock or already on an order" : "One draft per supplier"}>Order what&apos;s short</button>}
        </span>
      </div>

      <p className={`po-ready${r.ready ? " ok" : ""}`}>
        {r.lines.length === 0
          ? "Add materials to the takeoff to track their readiness."
          : r.ready
            ? "Materials are ready: everything is in stock or delivered."
            : `Materials not ready: ${r.open} not ordered, ${r.onTheWay} on the way${r.latestExpected ? `, the last expected ${dayLabel(r.latestExpected)}` : ""}.`}
      </p>

      {data.orders.length === 0 ? <p className="muted">No purchase orders yet.</p> : (
        <div className="po-list">
          {data.orders.map((o) => <OrderCard key={`${o.id}-${o.status}-${o.expectedDate}-${o.supplierId}-${o.supplier}`} o={o} canSeeCosts={data.canSeeCosts} canEdit={canEdit} />)}
        </div>
      )}
    </section>
  );
}

export function OrderCard({ o, canSeeCosts, canEdit, label }: { o: Order; canSeeCosts: boolean; canEdit: boolean; /** What the order is for, on the Orders tab. */ label?: ReactNode }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.purchaseOrders.save);
  const setStatus = useMutation(api.crm.purchaseOrders.setStatus);
  const remove = useMutation(api.crm.purchaseOrders.remove);
  const [supplier, setSupplier] = useState(o.supplier);
  const [supplierId, setSupplierId] = useState(o.supplierId);
  const [expected, setExpected] = useState(dayKey(o.expectedDate));
  const [notes, setNotes] = useState(o.notes);
  const [qtys, setQtys] = useState(o.lines.map((l) => String(l.qty)));
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const editable = canEdit && (o.status === "draft" || o.status === "ordered");
  const draft = o.status === "draft";
  const qtyBad = (q: string) => !(Number(q) > 0);
  // Every card asks the same question, so the page holds one list of suppliers; each card puts those carrying its materials first.
  const suppliers = useSupplierChoices(editable ? o.businessId : undefined, []);
  const choices = suppliers && arrangeChoices(suppliers, o.carriers);
  // The warnings are about the supplier on the saved order, so they go while another one is picked and not yet saved.
  const saved = supplierId === o.supplierId;
  const chosen = { supplier, supplierId };

  async function run(fn: () => Promise<unknown>, done: string, fallback: string) {
    setBusy(true);
    try {
      await fn();
      toast(done);
    } catch (e) {
      toast(failure(e, fallback));
    } finally {
      setBusy(false);
    }
  }
  const saveAll = async () => {
    setTried(true);
    if (draft && qtys.some(qtyBad)) return;
    await run(() => save({ id: o.id, ...chosen, expectedDate: dayFromKey(expected), notes, ...(draft ? { qtys: qtys.map(Number) } : {}) }), "Order saved.", "The order could not be saved.");
  };

  return (
    <article className="po-card">
      <header>
        <b>{o.number}</b>
        <span className={`po-chip ${o.status}`}>{PO_LABEL[o.status]}</span>
        {label}
        {o.orderedAt && <span className="muted">ordered {dayLabel(o.orderedAt)}</span>}
        {o.deliveredAt && <span className="muted">delivered {dayLabel(o.deliveredAt)}</span>}
        {canSeeCosts && o.totalCents !== null && <span className="po-total">{moneyCents(o.totalCents)}</span>}
      </header>
      <ul className="po-lines">
        {o.lines.map((l, i) => (
          <li key={i}>
            <span>{l.name} <span className="muted">({l.unit})</span>{saved && l.oftenOut && <span className="po-out">Often runs out</span>}</span>
            {draft && canEdit ? (
              <span className={`field${tried && qtyBad(qtys[i]) ? " bad" : ""}`}><input aria-label={`Quantity of ${l.name}`} inputMode="decimal" value={qtys[i]} onChange={(e) => setQtys((all) => all.map((q, j) => (j === i ? e.target.value.replace(/[^\d.]/g, "") : q)))} /></span>
            ) : <b>{l.qty}</b>}
          </li>
        ))}
      </ul>
      <div className="po-fields">
        <div className="field">
          <label htmlFor={`po-s-${o.id}`}>Supplier</label>
          <SupplierPicker id={`po-s-${o.id}`} choices={choices} several={o.lines.length > 1} supplierId={supplierId} name={supplier} disabled={!editable} onPick={(p) => { setSupplierId(p.supplierId); setSupplier(p.name); }} />
          {editable && <HowToOrder choice={choices?.find((c) => c.id === supplierId)} />}
        </div>
        <div className="field"><label htmlFor={`po-e-${o.id}`}>Expected delivery</label><input id={`po-e-${o.id}`} type="date" disabled={!editable} value={expected} onChange={(e) => setExpected(e.target.value)} /></div>
        <div className="field"><label htmlFor={`po-n-${o.id}`}>Notes</label><input id={`po-n-${o.id}`} maxLength={3000} disabled={!editable} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      </div>
      {saved && o.minimum && (
        <p className="sup-warn">
          {o.minimum.state === "under" ? `Total ${moneyCents(o.minimum.totalCents)} · ${moneyCents(o.minimum.shortCents)} under their ${moneyCents(o.minimum.minCents)} minimum` : `Add prices to check their ${moneyCents(o.minimum.minCents)} minimum`}
        </p>
      )}
      {canEdit && o.status !== "delivered" && o.status !== "cancelled" && (
        <div className="cat-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void saveAll()}>Save</button>
          {draft && <button type="button" className="btn primary" disabled={busy} onClick={() => { setTried(true); if (qtys.some(qtyBad)) return; void run(async () => { await save({ id: o.id, ...chosen, expectedDate: dayFromKey(expected), notes, qtys: qtys.map(Number) }); await setStatus({ id: o.id, status: "ordered", now: clock(), today: dayFromKey(todayKey(clock())) }); }, "Order placed.", "The order could not be placed."); }}>Place order</button>}
          {o.status === "ordered" && <button type="button" className="btn primary" disabled={busy} onClick={() => setReceiving(true)}>Mark delivered</button>}
          <button type="button" className="btn" disabled={busy} onClick={() => void run(() => setStatus({ id: o.id, status: "cancelled", now: clock() }), "Order cancelled.", "The order could not be cancelled.")}>Cancel order</button>
          {draft && <button type="button" className="btn" disabled={busy} onClick={() => void run(() => remove({ id: o.id }), "Order deleted.", "The order could not be deleted.")}>Delete</button>}
        </div>
      )}
      {canEdit && o.status === "cancelled" && <div className="cat-actions"><button type="button" className="btn" disabled={busy} onClick={() => void run(() => remove({ id: o.id }), "Order deleted.", "The order could not be deleted.")}>Delete</button></div>}
      {receiving && <DeliverDialog order={o} onClose={() => setReceiving(false)} />}
    </article>
  );
}
