"use client";

/* Client page, copied from Jobber's (checked in the browser 2026-11-09, D-060): the header and its details, the three tabs, the cards
   (Properties, Contacts, Work overview, Billing, Client schedule) and the right-hand column (Overview, Tags, Last
   communication, Notes). Everything shown is the client's real data; a card with nothing to show is the one-line prompt Jobber draws. */

import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CLIENT_STATUS_LABEL, requestStatus } from "@/convex/crm/lib/stages";
import { startOfToday, useClient, useClientNotes, useClientProjects, type ClientDoc } from "@/lib/clients";
import { clientsReturnHref } from "@/lib/clients-place";
import { BUSINESS_TIME_ZONE, moneyCents, quoteDate, quoteDateTime, quoteMonthDayTime } from "@/lib/format";
import { QUOTE_DOT, QUOTE_OPEN_STATUSES } from "@/lib/quotes";
import { NoteEditor, useUploadPending, type PendingFile } from "./note-editor";
import { NoteBody } from "./note-view";
import { useStaff } from "./staff-context";
import { EditTagsDialog, SendEmailDialog } from "./client-dialogs";
import { ClientActivity } from "./client-activity";
import { ClientCommunication } from "./client-communication";
import { DeleteClientsDialog } from "./delete-clients-dialog";
import { FilterMenu } from "./filter-menus";
import { Icon } from "./icon";
import { ClientSkeleton, Sk } from "./skeletons";
import { useUI } from "./ui-provider";

type Tab = "info" | "communication" | "media" | "activity";
const TAB_PARAM: Record<Tab, string> = { info: "", communication: "communication", media: "media", activity: "activity" };
const requestDot = { New: "var(--blue)", Overdue: "var(--red)", Consultation: "var(--orange)", Converted: "var(--green)", Lost: "var(--muted)", Archived: "var(--muted)" } as const;

export function ClientPage({ id }: { id: string }) {
  const client = useClient(id);
  if (client === undefined) return <ClientSkeleton />;
  if (client === null) {
    return (
      <div className="empty-state">
        <h2>Client not found</h2>
        <p>This client does not exist, or it was removed.</p>
        <BackToClients className="btn primary">Back to clients</BackToClients>
      </div>
    );
  }
  return <ClientView c={client} />;
}

/** Back to the clients list on the page they came from. The address is filled in after paint so the server and the browser agree. */
function BackToClients({ className, children }: { className?: string; children: React.ReactNode }) {
  const [href, setHref] = useState("/clients");
  // The saved place lives in the tab's storage, which the server cannot read, so it can only be applied after the first paint.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setHref(clientsReturnHref()); }, []);
  return <Link className={className} href={href}>{children}</Link>;
}

const noteDate = quoteMonthDayTime;
const money = (cents: number) => (cents < 0 ? "-" : "") + moneyCents(Math.abs(cents));

/** "Main phone", "Other email": the label Jobber puts in front of each number and address. */
const label = (description: string, kind: "phone" | "email") => `${description || "Main"} ${kind}`;

/** One property's line: "35043 Hacienda Heights, Fallbrook, CA 92028". */
const propertyLine = (p: { street1: string; street2: string; city: string; state: string; zip: string }) =>
  [[p.street1, p.street2].filter(Boolean).join(" "), p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

function ClientView({ c }: { c: ClientDoc }) {
  const { canEdit } = useStaff();
  const router = useRouter();
  const { dropdown, toast } = useUI();
  const archive = useMutation(api.crm.clients.archive);
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(location.search).get("tab");
    return t === "communication" || t === "media" || t === "activity" ? t : "info";
  });
  const [tagging, setTagging] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Jobber's right-hand column runs the full height of the page, beside the header too, and folds away with the button at its top.
  const [sideOpen, setSideOpen] = useState(true);

  useEffect(() => {
    document.title = `${c.name} · Launchpad`;
  }, [c.name]);

  // Last communication opens the Communication tab on the newest email (user, 2026-12-08): a fresh time on each click, 0 for any other tab pick.
  const [jumpToLatest, setJumpToLatest] = useState(0);
  const pick = (t: Tab) => {
    setTab(t);
    setJumpToLatest(0);
    const q = TAB_PARAM[t];
    history.replaceState(null, "", q ? `?tab=${q}` : location.pathname);
  };

  // What Jobber lists: every phone and email with its label, in the order given. A client made here has just the one of each.
  const phones = c.phones ?? (c.phone ? [{ number: c.phone, description: "Main" }] : []);
  const emails = c.emails ?? (c.email ? [{ address: c.email, description: "Main" }] : []);
  const properties = c.properties ?? (c.street1 ? [{ street1: c.street1, street2: c.street2, city: c.city, state: c.state, zip: c.zip, country: "", lawnSize: "", lockedGate: false }] : []);
  const subtitle = c.isCompany ? [c.firstName, c.lastName].filter(Boolean).join(" ") : "";
  const company = c.isCompany ?? c.type === "contractor";
  const statusClass = c.status === "lead" ? "lead" : c.status === "active" ? "active" : "draft";
  const tags = c.tags ?? [];
  // The Create menu, also behind Work overview's plus. New Request starts with this client already chosen (it was greyed before, user 2026-11-26, D-130).
  const createItems = [
    { label: "Request", icon: "inbox", onSelect: () => router.push(`/requests/new?clientId=${c._id}`) },
    { label: "Quote", icon: "quote", onSelect: () => router.push(`/quotes/new?clientId=${c._id}`) },
    { label: "Job", icon: "hammer", onSelect: () => router.push(`/jobs/new?clientId=${c._id}`) },
    { label: "Invoice", icon: "receipt", disabled: true }, // greyed out for now (user, 2026-11-30)
  ];

  return (
    <div className={`fade-in cj cj-cols${sideOpen ? "" : " wide"}`}>
      <div className="cj-main">
      <BackToClients className="cj-back"><Icon name="arrowleft" size={18} /> Back</BackToClients>
      <div className="cj-top">
        <div className="cj-who">
          <Icon name="contact" size={22} />
          <span className={`pill jb-status ${statusClass}`}><span className="dot" />{CLIENT_STATUS_LABEL[c.status]}</span>
        </div>
        <div className="cj-actions">
          {c.email && (
            <button type="button" className="cj-btn" aria-label={`Send email to ${c.name}`} data-tip="Email" onClick={() => setEmailing(true)}><Icon name="mail" size={22} /></button>
          )}
          <button
            type="button"
            className="cj-btn"
            aria-label="More actions"
            aria-haspopup="menu"
            data-tip="More actions"
            onClick={(e) =>
              dropdown(
                e.currentTarget,
                [
                  ...(canEdit && c.status !== "archived"
                    ? [{ label: "Archive", onSelect: () => void archive({ ids: [c._id] }).then(() => toast(`${c.name} archived`)) }]
                    : []),
                  ...(canEdit ? [{ label: "Delete", danger: true, onSelect: () => setDeleting(true) }] : []),
                  { label: "Open in New Tab", icon: "newtab", onSelect: () => window.open(location.pathname, "_blank", "noopener") },
                ],
                { alignRight: true },
              )
            }
          >
            <Icon name="more" size={22} />
          </button>
          <button
            type="button"
            className="btn primary cj-create"
            onClick={(e) => dropdown(e.currentTarget, createItems, { alignRight: true })}
          >
            <Icon name="plus" size={18} /> Create
          </button>
        </div>
      </div>

      <div className="cj-name">
        <div>
          <h1>{c.name}</h1>
          {subtitle && <div className="cj-sub">{subtitle}</div>}
        </div>
        {canEdit && (
          <Link className="cj-pencil" href={`/clients/${c._id}/edit`} aria-label="Edit client" data-tip="Edit client"><Icon name="pencil" size={22} /></Link>
        )}
      </div>

      <div className="cj-fields">
        <dl>
          {phones.length ? phones.map((p, i) => (
            <div className="f" key={`p${i}`}><dt>{label(p.description, "phone")}</dt><dd><a href={`tel:${p.number}`}>{p.number}</a></dd></div>
          )) : <div className="f"><dt>Phone</dt><dd>—</dd></div>}
          {emails.length ? emails.map((e, i) => (
            <div className="f" key={`e${i}`}><dt>{label(e.description, "email")}</dt><dd><a href={`mailto:${e.address}`}>{e.address}</a></dd></div>
          )) : <div className="f"><dt>Email</dt><dd>—</dd></div>}
        </dl>
        <dl>
          <div className="f"><dt>Payment terms</dt><dd>{company ? "Commercial default (Net 30)" : "Residential default (Due upon receipt)"}</dd></div>
          <div className="f"><dt>Lead source</dt><dd>—</dd></div>
          <div className="f"><dt>Ask for a review</dt><dd>Yes</dd></div>
        </dl>
      </div>

          <div className="cj-tabs" role="tablist">
            <button className={`cj-tab${tab === "info" ? " active" : ""}`} role="tab" aria-selected={tab === "info"} onClick={() => pick("info")}>Client information</button>
            <button className={`cj-tab${tab === "communication" ? " active" : ""}`} role="tab" aria-selected={tab === "communication"} onClick={() => pick("communication")}>Communication</button>
            <button className={`cj-tab${tab === "media" ? " active" : ""}`} role="tab" aria-selected={tab === "media"} onClick={() => pick("media")}>Files and media</button>
            <button className={`cj-tab${tab === "activity" ? " active" : ""}`} role="tab" aria-selected={tab === "activity"} onClick={() => pick("activity")}>Activity history</button>
          </div>

          <div key={tab} className="fade-in cj-stack">
            {tab === "info" && (
              <>
                <PropertiesCard properties={properties} canEdit={canEdit} clientId={c._id} />
                <ContactsCard contacts={c.contacts ?? []} />
                <WorkOverview clientId={c._id} onCreate={(el) => dropdown(el, createItems, { alignRight: true })} />
                <BillingCard billing={c.billing ?? []} />
                <ScheduleCard items={c.scheduleItems ?? []} />
              </>
            )}
            {tab === "communication" && (
              <ClientCommunication
                clientId={c._id}
                hasEmail={emails.length > 0 || (c.contacts ?? []).some((person) => person.email.trim())}
                mainEmail={emails[0]?.address.trim() || (c.contacts ?? []).find((person) => person.email.trim())?.email.trim() || ""}
                lastCommunication={c.lastCommunication}
                jumpToLatest={jumpToLatest}
              />
            )}
            {tab === "activity" && <ClientActivity clientId={c._id} />}
            {tab === "media" && (
              <div className="cj-media">
                <div className="cj-media-empty">
                  <span className="cj-media-ic"><Icon name="image" size={26} /></span>
                  <span>Files and images added to this client&apos;s notes and checklists will appear here</span>
                </div>
                <div className="cj-tiles" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i}><Icon name="image" size={22} /></span>)}</div>
              </div>
            )}
          </div>
        </div>

        <aside className="cj-aside">
          <button type="button" className="cj-collapse" aria-label={sideOpen ? "Hide the side panel" : "Show the side panel"} aria-expanded={sideOpen} data-tip={sideOpen ? "Hide panel" : "Show panel"} onClick={() => setSideOpen((o) => !o)}>
            <Icon name="panel" size={24} />
          </button>
          {sideOpen && (
          <>
          <section className="cj-side">
            <h3>Overview</h3>
            <div className="cj-big">{money(c.lifetimeValueCents ?? 0)}<small>Lifetime value</small></div>
            <div className="cj-big">{money(c.balanceCents ?? 0)}<small>Current balance</small></div>
          </section>

          <section className="cj-side">
            <div className="cj-side-head">
              <h3>Tags</h3>
              {canEdit && (
                <button type="button" className={tags.length ? "cj-iconbtn" : "cj-plus"} aria-label="Edit tags" data-tip="Edit tags" onClick={() => setTagging(true)}>
                  <Icon name={tags.length ? "pencil" : "plus"} size={22} />
                </button>
              )}
            </div>
            {tags.length ? (
              <div className="cj-tags">{tags.map((t) => <span className="jb-tag" key={t}>{t}</span>)}</div>
            ) : (
              <p className="cj-muted">This client has no tags</p>
            )}
          </section>

          {c.lastCommunication && (
            <section className="cj-side cj-last">
              <button type="button" onClick={() => { pick("communication"); setJumpToLatest(Date.now()); }}>
                <span className="cj-side-head"><h3>Last communication</h3><Icon name="chevright" size={22} /></span>
                <span className="when">{quoteDateTime(c.lastCommunication.at)}</span>
                <span className="text">{c.lastCommunication.text} <b>Read more…</b></span>
              </button>
            </section>
          )}

          <NotesCard key={c._id} clientId={c._id} canEdit={canEdit} />
          </>
          )}
        </aside>

      {tagging && <EditTagsDialog client={c} onClose={() => setTagging(false)} onSaved={() => toast("Tags saved")} />}
      {emailing && <SendEmailDialog client={{ id: c._id, name: c.name, email: c.email }} onClose={() => setEmailing(false)} />}
      {deleting && (
        <DeleteClientsDialog ids={[c._id]} onClose={() => setDeleting(false)} onDeleted={() => { toast("Client deleted"); router.push("/clients"); }} />
      )}
    </div>
  );
}

/** The client's main address is edited on the client form, so Add Property (with none yet) and the first property's pencil open it (D-130).
 *  A second property cannot be added yet, so that plus stays greyed. */
function PropertiesCard({ properties, canEdit, clientId }: { properties: NonNullable<ClientDoc["properties"]>; canEdit: boolean; clientId: Id<"clients"> }) {
  if (!properties.length) {
    return (
      <div className="cj-strip">
        <Icon name="pin" size={22} />
        <span><b>Properties</b> - Add properties so you can organize work by location</span>
        {canEdit ? <Link className="cj-link" href={`/clients/${clientId}/edit`}>Add Property</Link> : <button type="button" className="cj-link" disabled>Add Property</button>}
      </div>
    );
  }
  return (
    <section className="cj-card">
      <div className="cj-card-head">
        <h3>Properties</h3>
        {canEdit && <button type="button" className="cj-plus" aria-label="Add property" data-tip="Add property" disabled><Icon name="plus" size={22} /></button>}
      </div>
      {properties.map((p, i) => (
        <div className="cj-prop" key={i}>
          <div className="top">
            <b>{propertyLine(p)}</b>
            <span>
              <a className="cj-iconbtn" aria-label="Open in maps" data-tip="View on map" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(propertyLine(p))}`} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={22} /></a>
              {canEdit && (i === 0
                ? <Link className="cj-iconbtn" aria-label="Edit property" data-tip="Edit property" href={`/clients/${clientId}/edit`}><Icon name="pencil" size={22} /></Link>
                : <button type="button" className="cj-iconbtn" aria-label="Edit property" data-tip="Only the main property can be edited for now" disabled><Icon name="pencil" size={22} /></button>)}
            </span>
          </div>
          <dl className="cj-fields2">
            <div className="f"><dt>Lawn Size</dt><dd>{p.lawnSize || "—"}</dd></div>
            <div className="f"><dt>Locked Gate</dt><dd>{p.lockedGate ? "Yes" : "No"}</dd></div>
          </dl>
        </div>
      ))}
    </section>
  );
}

function ContactsCard({ contacts }: { contacts: NonNullable<ClientDoc["contacts"]> }) {
  if (!contacts.length) {
    return (
      <div className="cj-strip">
        <Icon name="contact" size={22} />
        <span><b>Contacts</b> - Add contacts to keep track of everyone you communicate with</span>
        <button type="button" className="cj-link" disabled>Add Contact</button>
      </div>
    );
  }
  return (
    <section className="cj-card">
      <div className="cj-card-head">
        <h3>Contacts</h3>
        <button type="button" className="cj-plus" aria-label="Add contact" data-tip="Add contact" disabled><Icon name="plus" size={22} /></button>
      </div>
      <table className="table cj-table">
        <colgroup><col style={{ width: "30%" }} /><col style={{ width: "25%" }} /><col style={{ width: "40%" }} /><col style={{ width: "5%" }} /></colgroup>
        <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th /></tr></thead>
        <tbody>
          {contacts.map((p, i) => (
            <tr key={i}>
              <td><b>{p.name}</b>{p.role && <div>{p.role}</div>}</td>
              <td data-label="Phone">{p.phone && <a href={`tel:${p.phone}`}>{p.phone}</a>}</td>
              <td data-label="Email">{p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}</td>
              <td><button type="button" className="cj-iconbtn" aria-label="More actions" disabled><Icon name="more" size={22} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

type Kind = "requests" | "quotes" | "jobs" | "invoices";
const KINDS: { key: Kind; label: string; icon: string; color: string }[] = [
  { key: "requests", label: "Requests", icon: "inbox", color: "var(--orange)" },
  { key: "quotes", label: "Quotes", icon: "quote", color: "var(--burgundy)" },
  { key: "jobs", label: "Jobs", icon: "hammer", color: "var(--green)" },
  { key: "invoices", label: "Invoices", icon: "receipt", color: "var(--navy)" },
];

/** Requests and quotes of the client. Status (Active or All) and the type chips are separate filters: picking a type keeps the status
 *  that was chosen (user, 2026-12-08). */
function WorkOverview({ clientId, onCreate }: { clientId: Id<"clients">; onCreate: (el: HTMLElement) => void }) {
  const projects = useClientProjects(clientId);
  const quotes = useQuery(api.crm.quotes.byClient, { clientId });
  const { popover } = useUI();
  const [kind, setKind] = useState<Kind | null>(null);
  const [status, setStatus] = useState<"Active" | "All">("Active");
  const now = startOfToday();

  const rows = [
    ...(projects ?? []).map((p) => {
      const status = p.archivedAt === undefined && p.requestArchivedAt === undefined ? requestStatus(p.stage, p.requestedAt, now) : ("Archived" as const);
      return { key: p._id as string, kind: "requests" as Kind, icon: "inbox", color: "var(--orange)", title: `Request ${p.code}`, sub: p.title, date: `Created at ${quoteDate(p.requestedAt)}`, status: status as string, dot: requestDot[status] as string, active: status === "New" || status === "Overdue" || status === "Consultation", amount: "", href: "" };
    }),
    ...(quotes ?? []).map((q) => ({
      key: q._id as string, kind: "quotes" as Kind, icon: "quote", color: "var(--burgundy)", title: `Quote #${q.number}`, sub: q.title, date: `Created at ${quoteDate(q.createdAt)}`,
      status: q.status as string, dot: QUOTE_DOT[q.status] as string, active: (QUOTE_OPEN_STATUSES as readonly string[]).includes(q.status), amount: moneyCents(q.totalCents), href: `/quotes/${q._id}`,
    })),
  ];
  const shown = rows.filter((r) => (!kind || r.kind === kind) && (status === "All" || r.active));

  return (
    <section className="cj-card">
      <div className="cj-card-head">
        <h3>Work overview</h3>
        <button type="button" className="cj-plus" aria-label="Create work" data-tip="Create" aria-haspopup="menu" onClick={(e) => onCreate(e.currentTarget)}><Icon name="plus" size={22} /></button>
      </div>
      <div className="cj-chips">
        <button
          type="button"
          className="chip"
          aria-haspopup="menu"
          onClick={(e) =>
            popover(
              e.currentTarget,
              (close) => <FilterMenu placeholder="Search status" options={[{ label: "Active" }, { label: "All" }]} selected={status} onSelect={(o) => setStatus(o as "Active" | "All")} close={close} />,
              { className: "filter" },
            )
          }
        >
          Status<span className="sep" /><b>{status}</b>
        </button>
        {KINDS.map((k) => (
          <button key={k.key} type="button" className={`chip outline cj-kind${kind === k.key ? " on" : ""}`} aria-pressed={kind === k.key} onClick={() => setKind(kind === k.key ? null : k.key)}>
            <span style={{ color: k.color, display: "inline-flex" }}><Icon name={k.icon} size={18} /></span>{k.label}
            {kind === k.key && <span className="x" aria-hidden="true"><Icon name="x" size={14} /></span>}
          </button>
        ))}
      </div>
      <table className="table cj-table">
        <colgroup><col style={{ width: "40%" }} /><col style={{ width: "20%" }} /><col style={{ width: "25%" }} /><col style={{ width: "15%" }} /></colgroup>
        <thead><tr><th>Item</th><th>Date</th><th>Status</th><th className="num">Amount</th></tr></thead>
        <tbody key={`${kind}-${status}`} className="fade-in">
          {projects === undefined || quotes === undefined ? (
            <tr><td><Sk w="60%" h={16} /></td><td><Sk w="70%" h={16} /></td><td><Sk w="60%" h={22} r={999} /></td><td><Sk w="50%" h={16} /></td></tr>
          ) : shown.length ? (
            shown.map((r) => (
              <tr key={r.key} className={r.href ? "click" : undefined} onClick={r.href ? () => { location.href = r.href; } : undefined}>
                <td>
                  <div className="cj-item">
                    <span style={{ color: r.color, display: "inline-flex" }}><Icon name={r.icon} size={22} /></span>
                    <div><b>{r.title}</b><div>{r.sub}</div></div>
                  </div>
                </td>
                <td data-label="Date">{r.date}</td>
                <td data-label="Status"><span className="pill jb-status"><span className="dot" style={{ background: r.dot }} />{r.status}</span></td>
                <td className="num" data-label="Amount">{r.amount}</td>
              </tr>
            ))
          ) : (
            <tr><td colSpan={4} className="cj-none">No results match your search</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

function BillingCard({ billing }: { billing: NonNullable<ClientDoc["billing"]> }) {
  // Nothing billed yet: no card at all, since the Overview panel already shows the (zero) balance (user, 2026-12-08).
  if (!billing.length) return null;
  return (
    <section className="cj-card">
      <div className="cj-card-head">
        <h3>Billing</h3>
        <button type="button" className="cj-plus" aria-label="Add billing information" data-tip="Add billing" disabled><Icon name="plus" size={22} /></button>
      </div>
      <table className="table cj-table">
        <colgroup><col style={{ width: "25%" }} /><col style={{ width: "25%" }} /><col style={{ width: "25%" }} /><col style={{ width: "25%" }} /></colgroup>
        <thead><tr><th>Item</th><th>Applied to</th><th>Date</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {billing.map((b, i) => (
            <tr key={i}>
              <td><div className="cj-item"><span style={{ color: "var(--orange)", display: "inline-flex" }}><Icon name="card" size={22} /></span><b>{b.kind}</b></div></td>
              <td data-label="Applied to">{b.appliedTo}</td>
              <td data-label="Date">{quoteDate(b.at)}</td>
              <td className="num" data-label="Amount">{money(b.cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ScheduleCard({ items }: { items: NonNullable<ClientDoc["scheduleItems"]> }) {
  if (!items.length) {
    return (
      <div className="cj-strip">
        <Icon name="calendar" size={22} />
        <span><b>Client schedule</b> - Scheduled client tasks and events appear here</span>
        <button type="button" className="cj-link" disabled>Add</button>
      </div>
    );
  }
  return (
    <section className="cj-card">
      <div className="cj-card-head">
        <h3>Client schedule</h3>
        <button type="button" className="cj-plus" aria-label="Add to the schedule" data-tip="Add" disabled><Icon name="plus" size={22} /></button>
      </div>
      <div className="cj-chips">
        <span className="chip cj-status">Type<span className="sep" /><b>All</b></span>
        <span className="chip cj-status">Status<span className="sep" /><b>All</b></span>
      </div>
      <table className="table cj-table">
        <colgroup><col style={{ width: "40%" }} /><col style={{ width: "35%" }} /><col style={{ width: "20%" }} /><col style={{ width: "5%" }} /></colgroup>
        <thead><tr><th>Schedule</th><th>Title</th><th>Assigned</th><th /></tr></thead>
        <tbody>
          {items.map((s, i) => (
            <tr key={i}>
              <td>
                <div className="cj-item">
                  <span style={{ color: s.kind === "request" ? "var(--orange)" : "var(--ink)", display: "inline-flex" }}><Icon name={s.kind === "request" ? "inbox" : "tasks"} size={22} /></span>
                  <div><b>{quoteDateTime(s.at)}</b><div>{s.status}</div></div>
                </div>
              </td>
              <td data-label="Title">{s.title}</td>
              <td data-label="Assigned" className={s.assigned === "Unassigned" ? "cj-unassigned" : undefined}>{s.assigned}</td>
              <td><button type="button" className="cj-iconbtn" aria-label="More actions" disabled><Icon name="more" size={22} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function NotesCard({ clientId, canEdit }: { clientId: Id<"clients">; canEdit: boolean }) {
  const { toast } = useUI();
  const addNote = useMutation(api.crm.clients.addNote);
  const toggleLine = useMutation(api.crm.clients.toggleNoteLine);
  const upload = useUploadPending();
  const saved = useClientNotes(clientId);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [saving, setSaving] = useState(false);

  function close() {
    files.forEach((f) => URL.revokeObjectURL(f.url));
    setText("");
    setFiles([]);
    setOpen(false);
  }

  async function submit() {
    if (!text.trim() && files.length === 0) return;
    setSaving(true);
    try {
      await addNote({ clientId, text, files: await upload(files) });
      close();
    } catch (e) {
      toast(e instanceof ConvexError && typeof e.data === "string" ? e.data : "The note could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="cj-side">
      <h3>Notes</h3>
      {canEdit && (open ? (
        <div className="cj-note-box">
          <NoteEditor autoFocus value={text} onChange={setText} files={files} onFiles={setFiles} disabled={saving} rows={9} />
          <div className="cj-note-actions">
            <button type="button" className="btn plain" disabled={saving} onClick={close}>Cancel</button>
            <button type="button" className="btn primary" disabled={saving || (!text.trim() && files.length === 0)} onClick={() => void submit()}>{saving ? "Saving…" : "Save"}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="cj-note-empty" onClick={() => setOpen(true)}>
          <span className="ic"><Icon name="note" size={22} /></span>
          Leave an internal note for yourself or a team member
        </button>
      ))}
      {saved === undefined ? (
        <div className="note-item"><Sk w="80%" h={14} /></div>
      ) : (
        saved.map((n) => (
          <div className="note-item" key={n._id}>
            <NoteBody text={n.text} files={n.files} canEdit={canEdit} onToggle={(line) => void toggleLine({ noteId: n._id, line }).catch((e) => toast(e instanceof ConvexError && typeof e.data === "string" ? e.data : "The checkbox could not be changed."))} />
            <div className="d">{n.author} · {noteDate(n._creationTime)}</div>
          </div>
        ))
      )}
    </section>
  );
}
