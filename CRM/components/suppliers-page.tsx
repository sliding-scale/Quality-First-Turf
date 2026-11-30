"use client";

/* Settings → Suppliers (D-139, design 2026-11-27-suppliers): who the business buys from, with what is needed to order from them. Each branch is its
   own supplier. A supplier that is in use is switched off rather than deleted. The empty page can load the client's list from Zoho Bigin. */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { centsFromText } from "@/convex/crm/lib/catalogue";
import { ORDER_METHOD_LABEL, ORDER_METHODS, type OrderMethod } from "@/convex/crm/lib/suppliers";
import { useKept, useWorkspace } from "@/lib/clients";
import { cleanEmail, formatPhone, isValidEmail, phoneDigits } from "@/lib/fields";
import { moneyCents } from "@/lib/format";
import { clock, failure } from "@/lib/pipeline";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { SuppliersSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

type Row = FunctionReturnType<typeof api.crm.suppliers.list>["rows"][number];

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
const leadText = (days: number | null) => (days === null ? "—" : `${days} d`);

export function SuppliersPage() {
  const staff = useStaff();
  const { toast } = useUI();
  const ws = useWorkspace();
  const businessId = ws.state === "ready" ? ws.business._id : undefined;
  const canView = staff.can("pipelinePreplanning");
  const canEdit = staff.can("pipelinePreplanning", "edit");
  const canFull = staff.can("pipelinePreplanning", "full");
  const canCost = staff.can("prices");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [loading, setLoading] = useState(false);
  const list = useKept(useQuery(api.crm.suppliers.list, businessId && canView ? { businessId, search, page } : "skip"));
  const loadStarter = useMutation(api.crm.suppliers.loadStarter);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(q); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  if (!canView) {
    return (
      <div className="empty-state">
        <h2>You do not have access to this</h2>
        <Link className="btn primary" href="/home">Back to home</Link>
      </div>
    );
  }
  if (ws.state === "loading" || !businessId || list === undefined) return <SuppliersSkeleton />;
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const current = Math.min(page, pages);
  const columns = canCost ? 7 : 6;

  async function load() {
    setLoading(true);
    try {
      const r = await loadStarter({ businessId: businessId!, now: clock() });
      toast(`${r.added} supplier${r.added === 1 ? "" : "s"} added${r.linked ? `, ${r.linked} typed name${r.linked === 1 ? "" : "s"} linked` : ""}.`);
    } catch (e) {
      toast(failure(e, "The suppliers could not be loaded."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fade-in cat">
      <div className="page-head">
        <h1>Suppliers</h1>
        {canEdit && <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add Supplier</button>}
      </div>
      <p className="au-lead">Who this business buys from, with what is needed to order. Give each branch its own entry. A material lists the suppliers that carry it, and orders suggest the first one.</p>
      {!list.anyAtAll ? (
        <div className="empty" style={{ margin: "20px 0" }}>
          <p>No suppliers yet.</p>
          <div className="cat-actions">
            {canFull && <button type="button" className="btn primary" disabled={loading} onClick={() => void load()}>{loading ? "Loading…" : "Load the suppliers from Bigin"}</button>}
            {canEdit && <button type="button" className="btn" onClick={() => setEditing("new")}>Add Supplier</button>}
          </div>
          {canFull && <p className="muted">Loads the suppliers recorded in Zoho Bigin. How to order, minimum orders and lead times were not recorded there, so fill those in as you learn them.</p>}
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="searchbox">
              <span><Icon name="search" size={20} /></span>
              <input type="search" placeholder="Search" aria-label="Search suppliers" value={q} onChange={(e) => setQ(e.target.value)} />
              {q && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQ("")}><Icon name="x" size={18} /></button>}
            </div>
          </div>
          <div className="table-wrap">
            <table className="table single cat-table">
              <colgroup><col style={{ width: "24%" }} /><col /><col style={{ width: 140 }} /><col style={{ width: 120 }} /><col style={{ width: 100 }} />{canCost && <col style={{ width: 110 }} />}<col style={{ width: 90 }} /></colgroup>
              <thead><tr><th>Name</th><th>Supplies</th><th>Phone</th><th>How to order</th><th className="num">Lead time</th>{canCost && <th className="num">Minimum</th>}<th>Active</th></tr></thead>
              <tbody>
                {list.rows.length ? list.rows.map((r) => (
                  <tr key={r.id} className="click" tabIndex={0} onClick={() => setEditing(r)} onKeyDown={(e) => { if (e.key === "Enter") setEditing(r); }}>
                    <td title={r.name}><b>{r.name}</b></td>
                    <td data-label="Supplies" title={r.supplies}>{r.supplies || <span className="muted">—</span>}</td>
                    <td data-label="Phone">{r.phone || <span className="muted">—</span>}</td>
                    <td data-label="How to order">{r.orderMethod ? ORDER_METHOD_LABEL[r.orderMethod] : <span className="muted">—</span>}</td>
                    <td data-label="Lead time" className="num">{leadText(r.leadTimeDays)}</td>
                    {canCost && <td data-label="Minimum" className="num">{r.minOrderCents === null ? "—" : moneyCents(r.minOrderCents)}</td>}
                    <td data-label="Active">{r.active ? "Yes" : <span className="muted">Off</span>}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={columns}><div className="empty" style={{ margin: "20px 0" }}>Nothing matches that search.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <div className="left"><span>{list.total} supplier{list.total === 1 ? "" : "s"}</span></div>
            <div className="right pages">
              <button type="button" className="pg" disabled={current === 1} aria-label="Previous page" onClick={() => setPage(current - 1)}><Icon name="chevleft" size={20} /></button>
              <span className="gap">Page {current} of {pages}</span>
              <button type="button" className="pg" disabled={current === pages} aria-label="Next page" onClick={() => setPage(current + 1)}><Icon name="chevright" size={20} /></button>
            </div>
          </div>
        </>
      )}
      {editing && <SupplierDialog businessId={businessId} row={editing === "new" ? null : editing} canEdit={canEdit} canDelete={canFull} canCost={canCost} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SupplierDialog({ businessId, row, canEdit, canDelete, canCost, onClose }: { businessId: Id<"businesses">; row: Row | null; canEdit: boolean; canDelete: boolean; canCost: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.suppliers.save);
  const remove = useMutation(api.crm.suppliers.remove);
  const [name, setName] = useState(row?.name ?? "");
  const [contactName, setContact] = useState(row?.contactName ?? "");
  const [phone, setPhone] = useState(row?.phone ?? "");
  const [email, setEmail] = useState(row?.email ?? "");
  const [website, setWebsite] = useState(row?.website ?? "");
  const [address, setAddress] = useState(row?.address ?? "");
  const [supplies, setSupplies] = useState(row?.supplies ?? "");
  const [method, setMethod] = useState<OrderMethod | "">(row?.orderMethod ?? "");
  const [portalUrl, setPortal] = useState(row?.portalUrl ?? "");
  const [minimum, setMinimum] = useState(dollars(row?.minOrderCents ?? null));
  const [lead, setLead] = useState(row?.leadTimeDays == null ? "" : String(row.leadTimeDays));
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [active, setActive] = useState(row?.active ?? true);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const minCents = minimum.trim() ? centsFromText(minimum) : undefined;
  const wrong = {
    name: !name.trim(),
    phone: !!phone.trim() && phoneDigits(phone) !== 10,
    email: !!email.trim() && !isValidEmail(email.trim()),
    min: minCents === null,
    lead: !!lead.trim() && Number(lead) > 365,
  };
  const bad = (k: keyof typeof wrong) => (tried && wrong[k] ? " bad" : "");

  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    setTried(true);
    const first = (Object.keys(wrong) as (keyof typeof wrong)[]).find((k) => wrong[k]);
    if (first) {
      document.getElementById(`sp-${first}`)?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await save({
        ...(row ? { id: row.id } : {}), businessId, name, contactName, phone, email, website, address, supplies, portalUrl: method === "portal" ? portalUrl : "", notes, active, now: clock(),
        ...(method ? { orderMethod: method } : {}), ...(lead.trim() ? { leadTimeDays: Number(lead) } : {}), ...(typeof minCents === "number" && canCost ? { minOrderCents: minCents } : {}),
      });
      toast(row ? "Supplier saved." : "Supplier added.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <PipelineModal title={row ? `Edit ${row.name}` : "New supplier"} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate>
          <fieldset disabled={!canEdit} className="cat-fields">
            <div className={`field${bad("name")}`}><label htmlFor="sp-name">Name</label><input id="sp-name" aria-invalid={!!bad("name")} maxLength={100} placeholder="SiteOne – Riverside" value={name} onChange={(e) => setName(e.target.value)} autoFocus /><span className="err">Give the supplier a name.</span></div>
            <div className="cat-money two">
              <div className="field"><label htmlFor="sp-contact">Contact person</label><input id="sp-contact" maxLength={100} value={contactName} onChange={(e) => setContact(e.target.value)} /></div>
              <div className={`field${bad("phone")}`}><label htmlFor="sp-phone">Phone</label><input id="sp-phone" type="tel" inputMode="tel" aria-invalid={!!bad("phone")} value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} /><span className="err">A phone number has 10 digits.</span></div>
            </div>
            <div className="cat-money two">
              <div className={`field${bad("email")}`}><label htmlFor="sp-email">Email</label><input id="sp-email" type="email" aria-invalid={!!bad("email")} maxLength={200} value={email} onChange={(e) => setEmail(cleanEmail(e.target.value))} /><span className="err">Check the email address.</span></div>
              <div className="field"><label htmlFor="sp-web">Website</label><input id="sp-web" maxLength={300} value={website} onChange={(e) => setWebsite(e.target.value.replace(/\s/g, ""))} /></div>
            </div>
            <div className="field"><label htmlFor="sp-address">Address</label><input id="sp-address" maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} /></div>
            <div className="field"><label htmlFor="sp-supplies">What they supply</label><input id="sp-supplies" maxLength={500} placeholder="Artificial grass, infill" value={supplies} onChange={(e) => setSupplies(e.target.value)} /></div>
            <div className="cat-money two">
              <div className="field"><label htmlFor="sp-method">How to order</label><select id="sp-method" value={method} onChange={(e) => setMethod(e.target.value as OrderMethod | "")}><option value="">Not set</option>{ORDER_METHODS.map((m) => <option key={m} value={m}>{ORDER_METHOD_LABEL[m]}</option>)}</select></div>
              {method === "portal" && <div className="field"><label htmlFor="sp-portal">Portal link</label><input id="sp-portal" maxLength={300} placeholder="https://" value={portalUrl} onChange={(e) => setPortal(e.target.value.replace(/\s/g, ""))} /></div>}
            </div>
            <div className="cat-money two">
              {canCost && <div className={`field${bad("min")}`}><label htmlFor="sp-min">Minimum order ($)</label><input id="sp-min" inputMode="decimal" aria-invalid={!!bad("min")} placeholder="None" value={minimum} onChange={(e) => setMinimum(e.target.value.replace(/[^\d.]/g, ""))} /><span className="err">Enter dollars and cents.</span></div>}
              <div className={`field${bad("lead")}`}><label htmlFor="sp-lead">Usual lead time (days)</label><input id="sp-lead" inputMode="numeric" aria-invalid={!!bad("lead")} value={lead} onChange={(e) => setLead(e.target.value.replace(/\D/g, "").slice(0, 3))} /><span className="err">Between 0 and 365 days.</span></div>
            </div>
            <div className="field"><label htmlFor="sp-notes">Notes</label><textarea id="sp-notes" rows={3} maxLength={3000} placeholder="Account number, delivery days…" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <div className="cat-switch">
              <span id="sp-active-label"><b>Active</b><br /><span className="muted">Off hides this supplier from pickers and suggestions. Its history stays.</span></span>
              <label className="sc-switch">
                <input type="checkbox" role="switch" aria-labelledby="sp-active-label" checked={active} onChange={(e) => setActive(e.target.checked)} />
                <span className="track" aria-hidden="true" />
              </label>
            </div>
          </fieldset>
          {error && <p className="modal-error" role="alert">{error}</p>}
          {confirming ? (
            <div className="modal-foot">
              <span className="muted" style={{ marginRight: "auto" }}>Delete this supplier?</span>
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => { setBusy(true); remove({ id: row!.id }).then(() => { toast("Supplier deleted."); close(); }).catch((err) => { setError(failure(err, "That could not be deleted.")); setConfirming(false); setBusy(false); }); }}>Yes, delete</button>
            </div>
          ) : (
            <div className="modal-foot">
              {row && canDelete && <button type="button" className="btn danger" style={{ marginRight: "auto" }} disabled={busy} onClick={() => { setError(""); setConfirming(true); }}>Delete</button>}
              <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
              {canEdit && <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : row ? "Update" : "Add"}</button>}
            </div>
          )}
        </form>
      )}
    </PipelineModal>
  );
}
