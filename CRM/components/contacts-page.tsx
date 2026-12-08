"use client";

/* Clients > Contacts (D-158): the people and companies the business deals with who are not clients (partners, contractors, realtors,
   vendors...), starting with Zoho Bigin's contacts. A contact can be made into a client, and one that matches a client links to it. */

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useKept, useWorkspace } from "@/lib/clients";
import { cleanEmail, isValidEmail } from "@/lib/fields";
import { clock, failure } from "@/lib/pipeline";
import { FilterMenu } from "./filter-menus";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { ContactsSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

type List = FunctionReturnType<typeof api.crm.contacts.list>;
type Row = List["rows"][number];

export function ContactsPage() {
  const staff = useStaff();
  const { popover } = useUI();
  const ws = useWorkspace();
  const businessId = ws.state === "ready" ? ws.business._id : undefined;
  const canView = staff.can("clients");
  const canEdit = staff.can("clients", "edit");
  const canFull = staff.can("clients", "full");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const list = useKept(useQuery(api.crm.contacts.list, businessId && canView ? { businessId, search, type, page } : "skip"));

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
  if (ws.state === "loading" || !businessId || list === undefined) return <ContactsSkeleton />;
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const current = Math.min(page, pages);

  return (
    <div className="fade-in cat">
      <div className="page-head">
        <h1>Contacts</h1>
        {canEdit && <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add Contact</button>}
      </div>
      <p className="au-lead">Leads you are working on before they become clients, and the partners, contractors, realtors and vendors you deal with. Press Make a client when one becomes a customer. Suppliers are in Settings.</p>
      {!list.anyAtAll ? (
        <div className="empty" style={{ margin: "20px 0" }}><p>No contacts yet.</p></div>
      ) : (
        <>
          <div className="toolbar">
            <div className="chips">
              <button
                type="button"
                className="chip"
                onClick={(e) =>
                  popover(
                    e.currentTarget,
                    (close) => (
                      <FilterMenu
                        placeholder="Search types"
                        options={["All types", ...list.usedTypes].map((label) => ({ label }))}
                        selected={type || "All types"}
                        onSelect={(o) => { setType(o === "All types" ? "" : o); setPage(1); }}
                        close={close}
                      />
                    ),
                    { className: "filter" },
                  )
                }
              >
                Type<span className="sep" /><b>{type || "All types"}</b>
              </button>
            </div>
            <div className="searchbox">
              <span><Icon name="search" size={20} /></span>
              <input type="search" placeholder="Search contacts..." aria-label="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} />
              {q && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQ("")}><Icon name="x" size={18} /></button>}
            </div>
          </div>
          <div className="table-wrap">
            <table className="table single cat-table">
              <colgroup><col style={{ width: "26%" }} /><col style={{ width: 160 }} /><col style={{ width: 150 }} /><col /><col style={{ width: 130 }} /><col style={{ width: 150 }} /></colgroup>
              <thead><tr><th>Name</th><th>Type</th><th>Phone</th><th>Email</th><th>City</th><th>Client</th></tr></thead>
              <tbody>
                {list.rows.length ? list.rows.map((r) => (
                  <tr key={r.id} className="click" tabIndex={0} onClick={() => setEditing(r)} onKeyDown={(e) => { if (e.key === "Enter") setEditing(r); }}>
                    <td title={r.company && r.company !== r.name ? `${r.name} · ${r.company}` : r.name}><b>{r.name}</b>{r.company && r.company !== r.name && <span className="muted"> · {r.company}</span>}</td>
                    <td data-label="Type">{r.contactType || <span className="muted">—</span>}</td>
                    <td data-label="Phone">{r.phone || <span className="muted">—</span>}</td>
                    <td data-label="Email" title={r.email}>{r.email || <span className="muted">—</span>}</td>
                    <td data-label="City">{r.city || <span className="muted">—</span>}</td>
                    <td data-label="Client" title={r.client?.name}>
                      {r.client ? <Link href={`/clients/${r.client.id}`} onClick={(e) => e.stopPropagation()}>{r.client.name}</Link>
                        : canEdit ? <MakeClientButton id={r.id} /> : <span className="muted">—</span>}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={6}><div className="empty" style={{ margin: "20px 0" }}>Nothing matches that search.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <div className="left"><span>{list.total} contact{list.total === 1 ? "" : "s"}</span></div>
            <div className="right pages">
              <button type="button" className="pg" disabled={current === 1} aria-label="Previous page" onClick={() => setPage(current - 1)}><Icon name="chevleft" size={20} /></button>
              <span className="gap">Page {current} of {pages}</span>
              <button type="button" className="pg" disabled={current === pages} aria-label="Next page" onClick={() => setPage(current + 1)}><Icon name="chevright" size={20} /></button>
            </div>
          </div>
        </>
      )}
      {editing && <ContactDialog businessId={businessId} row={editing === "new" ? null : editing} types={list.types} canEdit={canEdit} canDelete={canFull} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** The list's own Make a client (D-188), so a lead becomes a client without opening it; the same mutation as the dialog's. */
function MakeClientButton({ id }: { id: Id<"contacts"> }) {
  const { toast } = useUI();
  const router = useRouter();
  const makeClient = useMutation(api.crm.contacts.makeClient);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn small"
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        setBusy(true);
        makeClient({ id, now: clock() })
          .then((clientId) => { toast("Client made from this contact."); router.push(`/clients/${clientId}`); })
          .catch((err) => { toast(failure(err, "The client could not be made.")); setBusy(false); });
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {busy ? "Making…" : "Make a client"}
    </button>
  );
}

function ContactDialog({ businessId, row, types, canEdit, canDelete, onClose }: { businessId: Id<"businesses">; row: Row | null; types: string[]; canEdit: boolean; canDelete: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const router = useRouter();
  const save = useMutation(api.crm.contacts.save);
  const remove = useMutation(api.crm.contacts.remove);
  const makeClient = useMutation(api.crm.contacts.makeClient);
  const [f, setF] = useState({
    firstName: row?.firstName ?? "", lastName: row?.lastName ?? "", company: row?.company ?? "", title: row?.title ?? "", contactType: row?.contactType ?? "",
    email: row?.email ?? "", phone: row?.phone ?? "", otherPhone: row?.otherPhone ?? "", street: row?.street ?? "", city: row?.city ?? "", state: row?.state ?? "",
    zip: row?.zip ?? "", country: row?.country ?? "", leadSource: row?.leadSource ?? "", notes: row?.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((all) => ({ ...all, [k]: k === "email" ? cleanEmail(e.target.value) : e.target.value }));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const wrong = { name: !f.firstName.trim() && !f.lastName.trim() && !f.company.trim(), email: !!f.email.trim() && !isValidEmail(f.email.trim()) };
  const bad = (k: keyof typeof wrong) => (tried && wrong[k] ? " bad" : "");

  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    setTried(true);
    if (wrong.name) return document.getElementById("ct-first")?.focus();
    if (wrong.email) return document.getElementById("ct-email")?.focus();
    setBusy(true);
    setError("");
    try {
      await save({ ...(row ? { id: row.id } : {}), businessId, ...f, now: clock() });
      toast(row ? "Contact saved." : "Contact added.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  async function toClient() {
    if (!row) return;
    setBusy(true);
    setError("");
    try {
      const id = await makeClient({ id: row.id, now: clock() });
      toast("Client made from this contact.");
      router.push(`/clients/${id}`);
    } catch (err) {
      setError(failure(err, "The client could not be made."));
      setBusy(false);
    }
  }

  const text = (k: keyof typeof f, label: string, id: string, extra: { max?: number; type?: string; ph?: string } = {}) => (
    <div className={`field${k === "email" ? bad("email") : ""}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={extra.type ?? "text"} maxLength={extra.max ?? 100} placeholder={extra.ph} aria-invalid={k === "email" ? !!bad("email") : undefined} value={f[k]} onChange={set(k)} />
      {k === "email" && <span className="err">Check the email address.</span>}
    </div>
  );

  return (
    <PipelineModal title={row ? row.name : "New contact"} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate>
          {row?.client && <p className="ct-client">Client: <Link href={`/clients/${row.client.id}`}>{row.client.name}</Link></p>}
          <fieldset disabled={!canEdit} className="cat-fields">
            <div className="cat-money two">
              <div className={`field${bad("name")}`}><label htmlFor="ct-first">First name</label><input id="ct-first" maxLength={100} aria-invalid={!!bad("name")} value={f.firstName} onChange={set("firstName")} autoFocus={!row} /><span className="err">Enter a name or a company.</span></div>
              {text("lastName", "Last name", "ct-last")}
            </div>
            {/* Long values (company, lead source, email, street) get a line of their own; short ones share a line (user, 2026-12-08). */}
            {text("company", "Company", "ct-company", { max: 150 })}
            <div className="cat-money two">
              {text("title", "Job title", "ct-title")}
              <div className="field">
                <label htmlFor="ct-type">Contact type</label>
                <input id="ct-type" list="ct-types" maxLength={60} placeholder="Partner Contractor" value={f.contactType} onChange={set("contactType")} />
                <datalist id="ct-types">{types.map((t) => <option key={t} value={t} />)}</datalist>
              </div>
            </div>
            {text("leadSource", "Lead source", "ct-source")}
            {text("email", "Email", "ct-email", { max: 200, type: "email" })}
            <div className="cat-money two">
              {text("phone", "Phone", "ct-phone", { max: 40, type: "tel" })}
              {text("otherPhone", "Other phone", "ct-phone2", { max: 40, type: "tel" })}
            </div>
            {text("street", "Street", "ct-street", { max: 200 })}
            <div className="cat-money two">
              {text("city", "City", "ct-city")}
              {text("state", "State", "ct-state", { max: 60 })}
            </div>
            <div className="cat-money two">
              {text("zip", "ZIP", "ct-zip", { max: 12 })}
              {text("country", "Country", "ct-country", { max: 60 })}
            </div>
            <div className="field"><label htmlFor="ct-notes">Notes</label><textarea id="ct-notes" rows={3} maxLength={5000} value={f.notes} onChange={set("notes")} /></div>
          </fieldset>
          {error && <p className="modal-error" role="alert">{error}</p>}
          {confirming ? (
            <div className="modal-foot">
              <span className="muted" style={{ marginRight: "auto" }}>Delete this contact?</span>
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => { setBusy(true); remove({ id: row!.id }).then(() => { toast("Contact deleted."); close(); }).catch((err) => { setError(failure(err, "That could not be deleted.")); setConfirming(false); setBusy(false); }); }}>Yes, delete</button>
            </div>
          ) : (
            <div className="modal-foot">
              {row && canDelete && <button type="button" className="btn danger" disabled={busy} onClick={() => { setError(""); setConfirming(true); }}>Delete</button>}
              {row && canEdit && !row.client && <button type="button" className="btn" disabled={busy} onClick={() => void toClient()}>Make a client</button>}
              <span style={{ marginRight: "auto" }} />
              <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
              {canEdit && <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : row ? "Update" : "Add"}</button>}
            </div>
          )}
        </form>
      )}
    </PipelineModal>
  );
}
