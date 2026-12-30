"use client";

/* The opportunity page (D-077, PRD 3.4): one page per project, at its own address (/opportunities/<id>), opened from "View opportunity" in
   the card window. Overview, Quotes, Visit, Files and Activity, all read from what already exists; the Request page stays as it is and is where
   a request's details are edited. Files are the one new thing kept here: site plans, photos and contract papers on the project. */

import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useRequest, usePeople } from "@/lib/requests";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { moneyCents, quoteDate, quoteDateTime } from "@/lib/format";
import { clock, failure, timeLabel, useMinute } from "@/lib/pipeline";
import { useActiveInView } from "@/lib/use-active-in-view";
import { QUOTE_DOT, QUOTE_PILL, estimateOf } from "@/lib/quotes";
import { pipelineLabel } from "@/convex/crm/lib/stages";
import { ConstructionTab } from "./construction-tab";
import { AssessmentSection } from "./assessment-section";
import { Icon } from "./icon";
import { QuoteContent } from "./quote-content";
import { usePdfDownload } from "./pdf-download";
import { StageMoveDialog } from "./stage-move-dialog";
import { StageSteps } from "./stage-steps";
import { CloseWonDialog } from "./won-dialog";
import { pipelineModule } from "@/convex/crm/lib/permissions";
import { ProjectDriveSection } from "./project-drive-section";
import { ProjectNotes } from "./project-notes";
import { TakeoffTab } from "./takeoff-tab";
import { VisitTab } from "./visit-tab";
import { WorkPackageTab } from "./work-package-tab";
import { SitePlanTab } from "./site-plan-tab";
import { OpportunitySkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";
import { SiteAnswers } from "./site-answers";

// In the order the work happens: Sales (visit, quote), Preplanning (takeoff, work package), Construction, Backend (billing); then what spans them all.
const TABS = ["overview", "visit", "siteplan", "quotes", "takeoff", "package", "construction", "billing", "files", "activity"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { overview: "Overview", takeoff: "Takeoff", package: "Work package", construction: "Construction", billing: "Billing", quotes: "Quotes", visit: "Visit", siteplan: "Site plan", files: "Files", activity: "Activity" };
/** A project in Construction opens on its Construction tab; the others on Overview. Billing shows once the sale is won, greyed out for now
 *  (user, 2026-11-30). */
const firstTab = (pipeline: string): Tab => (pipeline === "Construction" ? "construction" : "overview");
const hasTab = (t: Tab, pipeline: string) => (t === "construction" ? pipeline === "Construction" : t === "billing" ? pipeline !== "Sales" : (t === "takeoff" || t === "package") ? pipeline !== "Sales" : true);
const parseTab = (s: string | null, pipeline: string): Tab => {
  const wanted = (TABS as readonly string[]).includes(s ?? "") ? (s as Tab) : firstTab(pipeline);
  return wanted !== "billing" && hasTab(wanted, pipeline) ? wanted : "overview";
};

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : n ? `${n} B` : "");

export function OpportunityPage({ id }: { id: string }) {
  const overview = useQuery(api.crm.opportunityPage.overview, { id: id as Id<"opportunities"> });
  if (overview === undefined) return <OpportunitySkeleton />;
  if (overview === null) {
    return (
      <div className="empty-state">
        <h2>Opportunity not found</h2>
        <p>This opportunity does not exist, or it was removed.</p>
        <Link className="btn primary" href="/pipeline">Back to the pipeline</Link>
      </div>
    );
  }
  return <OpportunityView key={overview.id} o={overview} />;
}

type Overview = NonNullable<FunctionReturnType<typeof api.crm.opportunityPage.overview>>;

function OpportunityView({ o }: { o: Overview }) {
  const router = useRouter();
  const params = useSearchParams();
  const tab = parseTab(params.get("tab"), o.pipeline);
  // The Visit tab stays mounted once opened, hidden while another tab shows, so a visit's unsaved edits (a service just added, measurements,
  // photos) are still there when the person comes back to it (user, 2026-12-14).
  const [visitOpened, setVisitOpened] = useState(tab === "visit");
  if (tab === "visit" && !visitOpened) setVisitOpened(true);
  const now = useMinute();
  const staff = useStaff();
  // Quotes are prices: a person without the Quotes module (an Installer) neither sees the tab nor asks for the list.
  const seesQuotes = staff.can("quotes");
  const quotes = useQuery(api.crm.opportunityPage.quotes, seesQuotes ? { id: o.id } : "skip");
  const files = useQuery(api.crm.opportunityPage.files, { id: o.id });
  // The first tab of the project has the plain address; every other tab has ?tab=.
  const first: Tab = firstTab(o.pipeline);
  const go = (t: Tab) => router.replace(t === first ? `/opportunities/${o.id}` : `/opportunities/${o.id}?tab=${t}`, { scroll: false });
  const tabs = TABS.filter((t) => hasTab(t, o.pipeline) && (t !== "quotes" || seesQuotes) && (t !== "billing" || staff.can("invoices")) && (t !== "takeoff" || staff.can("pipelinePreplanning")) && (t !== "package" || staff.can("pipelinePreplanning")));
  const canMove = o.archivedAt === null && staff.can(pipelineModule(o.pipeline), "edit");
  const [movingTo, setMovingTo] = useState<string | null>(null);
  const timeIn = Math.max(0, now - o.stageEnteredAt);
  const tabStrip = useActiveInView<HTMLDivElement>(tab);

  return (
    <div className="fade-in op">
      <div className="op-top">
        <Link className="rq-back" href={o.pipeline === "Preplanning" ? "/pipeline/preplanning" : o.pipeline === "Construction" ? "/pipeline/construction" : o.pipeline === "Finance" ? "/pipeline/backend" : "/pipeline"}><Icon name="chevleft" size={18} /> {pipelineLabel(o.pipeline)}</Link>
        <div className="op-actions">
          {/* A won project keeps its request page after it moves on to Preplanning or Construction; a project that never was a request has none. */}
          {staff.can("requests") && (o.pipeline === "Sales" || o.outcome === "won") && <Link className="btn" href={`/requests/${o.id}`}><Icon name="inbox" size={18} /> View request</Link>}
          {o.outcome === "won" && staff.can("jobs") && <Link className="btn" href={`/jobs/${o.id}`}><Icon name="hammer" size={18} /> View job</Link>}
        </div>
      </div>
      <div className="op-title">
        <h1>{o.title}</h1>
        <span className="op-code">{o.code}</span>
        {o.archivedAt !== null && <span className="pill tag draft"><span className="dot" />Archived</span>}
      </div>
      <StageSteps stages={o.stages} stage={o.stage} label={`${pipelineLabel(o.pipeline)} pipeline`} onPick={canMove ? setMovingTo : undefined} />
      {/* Closed Won has its own checklist (the signed contract and any deposit), which is the confirmation. */}
      {movingTo === "Closed Won" && <CloseWonDialog projectId={o.id} businessId={o.businessId} title={o.title} onClose={() => setMovingTo(null)} />}
      {movingTo !== null && movingTo !== "Closed Won" && <StageMoveDialog id={o.id} from={o.stage} to={movingTo} onClose={() => setMovingTo(null)} />}
      <div ref={tabStrip} className="tabs op-tabs" role="tablist" aria-label="Opportunity sections">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab${tab === t ? " active" : ""}`} disabled={t === "billing"} title={t === "billing" ? "Billing is not available yet" : undefined} onClick={() => go(t)}>
            {TAB_LABEL[t]}
            {t === "quotes" && quotes && quotes.length > 0 && <small>{quotes.length}</small>}
            {t === "files" && files && files.length > 0 && <small>{files.length}</small>}
          </button>
        ))}
      </div>
      {tab === "overview" && <OverviewTab o={o} timeIn={timeIn} quotes={seesQuotes ? quotes : null} />}
      {tab === "takeoff" && staff.can("pipelinePreplanning") && <TakeoffTab id={o.id} businessId={o.businessId} title={o.title} />}
      {tab === "package" && staff.can("pipelinePreplanning") && <WorkPackageTab id={o.id} businessId={o.businessId} title={o.title} />}
      {tab === "construction" && <ConstructionTab id={o.id} businessId={o.businessId} title={o.title} />}
      {tab === "quotes" && seesQuotes && <QuotesTab o={o} />}
      {visitOpened && (
        <div hidden={tab !== "visit"}>
          <VisitTab project={{ id: o.id, businessId: o.businessId, clientId: o.clientId, title: o.title, salespersonId: o.salespersonId }} />
        </div>
      )}
      {tab === "siteplan" && <SitePlanTab id={o.id} businessId={o.businessId} />}
      {tab === "files" && <FilesTab o={o} />}
      {tab === "activity" && <ActivityTab id={o.id} />}
    </div>
  );
}

/* ---- Overview ---- */

const CONTRACT: Record<Overview["contract"]["state"], { label: string; cls: string }> = {
  signed: { label: "Signed by both", cls: "active" }, awaiting_company: { label: "Needs the company's signature", cls: "overdue" }, awaiting_client: { label: "Needs the client's signature", cls: "lead" }, uploaded: { label: "Uploaded", cls: "active" }, out: { label: "Out for signature", cls: "lead" },
  none: { label: "No open quote", cls: "draft" }, noquote: { label: "No quote yet", cls: "draft" },
};

type QuoteRow = FunctionReturnType<typeof api.crm.opportunityPage.quotes>[number];

function OverviewTab({ o, timeIn, quotes }: { o: Overview; timeIn: number; quotes: QuoteRow[] | undefined | null }) {
  const { canEdit, can } = useStaff();
  // A request (still in Sales, or won from it) has a request record: its answers and its assessment card come from there (D-129).
  const isRequest = (o.pipeline === "Sales" || o.outcome === "won") && can("requests");
  const seesQuotes = can("quotes");
  const r = useRequest(isRequest ? o.id : null);
  const request = isRequest ? r : null;
  const people = usePeople(o.businessId);
  const [assessing, setAssessing] = useState(false);
  const c = o.client;
  const city = [c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const confirmedTotal = o.confirmed?.lines.reduce((n, l) => n + l.totalCents, 0) ?? 0;
  const contract = CONTRACT[o.contract.state];

  return (
    <div className="op-body">
      <div className="op-col">
        {/* On a phone the right-hand column falls below everything, so the quotes also show first here (user, 2026-12-30). */}
        {quotes !== null && <OverviewQuotes o={o} quotes={quotes} where="top" />}
        <section className="card op-card">
          <h2>Overview</h2>
          {request ? (
            <>
              <div className="rq-qa-source">{request.overview.source}</div>
              {request.overview.heading && <h3 className="rq-qa-head">{request.overview.heading}</h3>}
              <div className="rq-qa">
                {request.overview.fields.length === 0 ? <p className="muted">No answers were given.</p> : request.overview.fields.map((f, i) => (
                  <div key={i} className="rq-qa-row">
                    <div className="rq-label">{f.label}</div>
                    <p className="rq-text">{f.value || "—"}</p>
                  </div>
                ))}
              </div>
              <SiteAnswers site={request.overview.site} />
            </>
          ) : request === undefined && isRequest ? <div className="sk" style={{ height: 80 }} /> : (
            <><h3>Service details</h3><p className="op-text">{o.details || "—"}</p></>
          )}
        </section>

        {request ? (
          <AssessmentSection r={request} people={people} canEdit={canEdit} editing={assessing} onEditing={setAssessing} />
        ) : (
        <section className="card op-card">
          <h2>On-site assessment</h2>
          {o.assessment ? (
            <dl className="op-facts">
              <div><dt>Schedule</dt><dd>{o.assessment.anytime ? `${quoteDate(o.assessment.start)} · Anytime` : quoteDateTime(o.assessment.start)} <span className={`pill tag ${o.assessment.status === "completed" ? "active" : "draft"}`}>{o.assessment.status === "completed" ? "Completed" : o.assessment.status === "lost" ? "Lost" : "Upcoming"}</span></dd></div>
              {o.assessment.instructions && <div><dt>Instructions</dt><dd className="op-text">{o.assessment.instructions}</dd></div>}
            </dl>
          ) : (
            <p className="muted">No assessment is booked yet.</p>
          )}
        </section>
        )}

        {o.requestedLines.length > 0 && (
          <section className="card op-card">
            <h2>Requested services</h2>
            <div className="op-scroll">
              <table className="table op-table stack">
                <colgroup><col style={{ width: "46%" }} /><col style={{ width: "12%" }} /><col style={{ width: "21%" }} /><col style={{ width: "21%" }} /></colgroup>
                <thead><tr><th>Service</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Total</th></tr></thead>
                <tbody>{o.requestedLines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="num" data-label="Qty">{l.quantity}</td><td className="num" data-label="Price">{moneyCents(l.unitPriceCents)}</td><td className="num" data-label="Total">{moneyCents(l.totalCents)}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
        )}

        <section className="card op-card">
          <div className="op-sechead">
            <h2>Confirmed services</h2>
            {o.confirmed && (
              <div className="op-confirmed-tools">
                <Link className="pill tag active" href={`/quotes/${o.confirmed.quoteId}`}><span className="dot" />From quote #{o.confirmed.number}, {o.confirmed.status.toLowerCase()}</Link>
                {seesQuotes && <QuoteButtons id={o.confirmed.quoteId} status={o.confirmed.status} />}
              </div>
            )}
          </div>
          {o.confirmed ? (
            <div className="op-scroll">
              <table className="table op-table stack">
                <colgroup><col style={{ width: "46%" }} /><col style={{ width: "12%" }} /><col style={{ width: "21%" }} /><col style={{ width: "21%" }} /></colgroup>
                <thead><tr><th>Service</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {o.confirmed.lines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="num" data-label="Qty">{l.quantity}</td><td className="num" data-label="Price">{moneyCents(l.unitPriceCents)}</td><td className="num" data-label="Total">{moneyCents(l.totalCents)}</td></tr>)}
                  <tr className="op-sum"><td colSpan={3}>Lines total</td><td className="num">{moneyCents(confirmedTotal)}</td></tr>
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">Nothing is confirmed yet. Once a quote is approved, its services show here.</p>
          )}
        </section>

        <ProjectNotes id={o.id} canEdit={canEdit} />
      </div>

      <div className="op-col">
        <section className="card op-card op-client">
          <Link href={`/clients/${o.clientId}`} className="rq-clientname">{c.name}</Link>
          {c.street1 && <div>{c.street1}</div>}
          {city && <div>{city}</div>}
          {c.phone && <div className="rq-gap"><a href={`tel:${c.phone}`}>{c.phone}</a></div>}
          {c.email && <div><a href={`mailto:${c.email}`}>{c.email}</a></div>}
        </section>
        {quotes !== null && <OverviewQuotes o={o} quotes={quotes} where="side" />}
        <section className="card op-card">
          <dl className="op-facts">
            <div><dt>Salesperson</dt><dd>{o.salespersonName}</dd></div>
            <div><dt>Lead source</dt><dd>{o.leadSource || "None"}</dd></div>
            <div><dt>Requested</dt><dd>{quoteDate(o.requestedAt)}</dd></div>
            <div><dt>Time in stage</dt><dd>{timeLabel(timeIn)}</dd></div>
            <div><dt>Contract</dt><dd><span className={`pill tag ${contract.cls}`}><span className="dot" />{contract.label}</span></dd></div>
            <div><dt>Deposit</dt><dd>{o.deposit.required ? (o.deposit.collected ? `Received ${o.deposit.collectedAt ? quoteDate(o.deposit.collectedAt) : ""}` : "Required, not received") : "Not asked for"}</dd></div>
          </dl>
        </section>
      </div>
    </div>
  );
}

/** The project's quotes on Overview, each with Send and Download PDF, so a quote is sent or shown from the project itself (Sal, D-259 item 8;
 *  user, 2026-12-30). Send on a draft makes the client link and opens it to share; on a sent quote it opens the link again. */
function OverviewQuotes({ o, quotes, where }: { o: Overview; quotes: QuoteRow[] | undefined; where: "top" | "side" }) {
  const { canEdit } = useStaff();
  if (quotes === undefined) return <section className={`card op-card op-oquotes--${where}`}><div className="sk" style={{ height: 96 }} /></section>;
  return (
    <section className={`card op-card op-oquotes op-oquotes--${where}`} aria-label="Quotes">
      <h2>Quotes</h2>
      {quotes.length === 0 ? (
        <>
          <p className="muted">No quote yet.</p>
          {canEdit && <Link className="btn" href={`/quotes/new?clientId=${o.clientId}&projectId=${o.id}`}><Icon name="plus" size={18} /> New quote</Link>}
        </>
      ) : quotes.map((q) => (
        <div key={q.id} className="op-oquote">
          <div className="op-oquote-head">
            <Link href={`/quotes/${q.id}`} className="op-oquote-name">#{q.number} · {q.title || "Untitled"}</Link>
            <span className={`pill tag ${QUOTE_PILL[q.status]}`}><span className="dot" style={{ background: QUOTE_DOT[q.status] }} />{q.status}</span>
          </div>
          <div className="op-oquote-total">{moneyCents(q.totalCents)}</div>
          <QuoteButtons id={q.id} status={q.status} />
        </div>
      ))}
    </section>
  );
}

/** A quote's Send and Download PDF, on the Overview's Quotes card and Confirmed services (user, 2026-12-30). Send on a draft makes the
 *  client link and opens it to share; on a sent quote it opens the link again; a rejected quote has none. */
function QuoteButtons({ id, status }: { id: Id<"quotes">; status: QuoteRow["status"] }) {
  const { canEdit } = useStaff();
  const router = useRouter();
  const convex = useConvex();
  const { toast } = useUI();
  const send = useMutation(api.crm.quoteFlow.send);
  const pdf = usePdfDownload((m) => toast(m));
  const [busy, setBusy] = useState(false);

  async function sendQuote() {
    setBusy(true);
    try {
      if (status === "Draft") await send({ id, now: clock() });
      router.push(`/quotes/${id}?link=1`);
    } catch (e) {
      toast(failure(e, "The quote could not be sent."));
      setBusy(false);
    }
  }
  async function download() {
    setBusy(true);
    try {
      const full = await convex.query(api.crm.quotes.get, { id });
      if (full) await pdf.download(estimateOf(full));
    } catch (e) {
      toast(failure(e, "The PDF could not be made. Check the connection and try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="op-quote-actions">
      {canEdit && status !== "Rejected" && (
        <button className="btn" type="button" disabled={busy} onClick={() => void sendQuote()}><Icon name="newtab" size={18} /> Send</button>
      )}
      <button className="btn" type="button" disabled={busy} onClick={() => void download()}><Icon name="pdf" size={18} /> {pdf.busy ? "Making the PDF…" : "Download PDF"}</button>
    </div>
  );
}

/* ---- Quotes ---- */

/** Every quote of the project in full, newest first (user, 2026-11-26, D-130). Quotes are made from the request page or the Quotes list, not here. */
function QuotesTab({ o }: { o: Overview }) {
  const quotes = useQuery(api.crm.opportunityPage.quotes, { id: o.id });
  if (quotes === undefined) return <div className="op-body one"><div className="sk" style={{ height: 200 }} /></div>;
  return (
    <div className="op-body one">
      {quotes.length === 0 ? (
        <section className="card op-card op-wide"><h2>Quotes</h2><p className="muted">No quotes yet.</p></section>
      ) : quotes.map((q) => <QuoteContent key={q.id} id={q.id} />)}
    </div>
  );
}

/* ---- Files ---- */

type Kind = "plan" | "photo" | "contract" | "other";
/** One card per kind of file, each with its own Add button (user, 2026-11-25, D-129; it was one list with filter chips). */
const KIND_CARD: Record<Kind, { title: string; empty: string; accept: string }> = {
  plan: { title: "Site plans", empty: "No site plans yet.", accept: "application/pdf,image/*" },
  photo: { title: "Photos", empty: "No photos yet.", accept: "image/*" },
  contract: { title: "Contracts", empty: "No contract papers yet. The signed contract from a quote shows here too.", accept: "application/pdf,image/*" },
  other: { title: "Other files", empty: "No other files yet.", accept: "application/pdf,image/*" },
};

function FilesTab({ o }: { o: Overview }) {
  const { toast } = useUI();
  const { canEdit } = useStaff();
  const files = useQuery(api.crm.opportunityPage.files, { id: o.id });
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const add = useMutation(api.crm.opportunityPage.addFile);
  const remove = useMutation(api.crm.opportunityPage.removeFile);
  const pickers = useRef<Partial<Record<Kind, HTMLInputElement | null>>>({});
  const [busy, setBusy] = useState<Kind | null>(null);

  async function pick(kind: Kind, list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(kind);
    try {
      for (const f of Array.from(list)) {
        const url = await makeUrl({});
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
        if (!res.ok) throw new Error("A file could not be uploaded.");
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        await add({ id: o.id, storageId, name: f.name, kind, now: clock() });
      }
      toast(list.length === 1 ? "File added." : `${list.length} files added.`);
    } catch (e) {
      toast(failure(e, "The file could not be added."));
    } finally {
      setBusy(null);
      const input = pickers.current[kind];
      if (input) input.value = "";
    }
  }

  return (
    <div className="op-body one op-files-grid">
      {(Object.keys(KIND_CARD) as Kind[]).map((kind) => {
        const card = KIND_CARD[kind];
        const mine = (files ?? []).filter((f) => f.kind === kind);
        return (
          <section key={kind} className="card op-card op-wide" aria-label={card.title}>
            <div className="op-sechead">
              <h2>{card.title}{mine.length > 0 && <small className="op-sub"> · {mine.length}</small>}</h2>
              {canEdit && (
                <>
                  <input ref={(el) => { pickers.current[kind] = el; }} type="file" accept={card.accept} multiple hidden onChange={(e) => void pick(kind, e.target.files)} />
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => pickers.current[kind]?.click()}><Icon name="upload" size={18} /> {busy === kind ? "Uploading…" : "Add"}</button>
                </>
              )}
            </div>
            {files === undefined ? <div className="sk" style={{ height: 48 }} /> : mine.length === 0 ? (
              <p className="muted">{card.empty}</p>
            ) : (
              <ul className="op-files">
                {mine.map((f) => (
                  <li key={f.key}>
                    <span className={`op-ft${f.contentType.startsWith("image/") ? " img" : ""}`}>{f.contentType.startsWith("image/") ? "IMG" : "PDF"}</span>
                    <span className="op-fname">
                      {f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> : f.name}
                      <small>{[f.from, f.by, quoteDate(f.at), size(f.size)].filter(Boolean).join(" · ")}</small>
                    </span>
                    {canEdit && f.fileId && (
                      <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => void remove({ fileId: f.fileId! }).then(() => toast("File removed.")).catch((e) => toast(failure(e, "The file could not be removed.")))}><Icon name="trash" size={20} /></button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <p className="op-hint">A quote&apos;s attachments and the signed contract show here too, marked with where they came from. They stay on that quote or checklist.</p>
      <ProjectDriveSection opportunityId={o.id} />
    </div>
  );
}

/* ---- Activity ---- */

function ActivityTab({ id }: { id: Id<"opportunities"> }) {
  const items = useQuery(api.crm.opportunityPage.activity, { id });
  return (
    <div className="op-body one">
      <section className="card op-card">
        <h2>Activity</h2>
        {items === undefined ? <div className="sk" style={{ height: 120 }} /> : (
          <ul className="op-tl">
            {items.map((a) => (
              <li key={a.key}>
                <i className={a.kind} aria-hidden="true" />
                <span>
                  <b>{a.title}</b>{a.detail ? <span className="op-detail"> {a.detail}</span> : null}
                  <small>{[a.who, quoteDateTime(a.at)].filter(Boolean).join(" · ")}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
