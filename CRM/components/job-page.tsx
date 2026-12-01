"use client";

/* The job page (design 2026-11-19-jobs): Jobber's job page. A job is a Closed Won project, so everything here is read from the project's own
   records (its quote lines, visits, invoices, payment schedule and notes) and the page links back to the project. The Labor and Expenses cards
   and the greyed More items are built in later steps. */

import { useMutation } from "convex/react";
import { useState } from "react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { moneyCents, quoteDate, quoteTime } from "@/lib/format";
import { JOB_PILL, useJob, useJobCosts } from "@/lib/jobs";
import { clock, failure, usePeople } from "@/lib/pipeline";
import { todayKey } from "@/lib/schedule";
import { startOfToday } from "@/lib/clients";
import { profitOf } from "@/convex/crm/lib/jobCosts";
import { pipelineLabel } from "@/convex/crm/lib/stages";
import { Icon } from "./icon";
import { SendEmailDialog } from "./client-dialogs";
import { bookingMessage, costsFileName, DeleteJobDialog, downloadText, followUpEmail, jobCostsCsv, openText, SignatureDialog } from "./job-actions";
import { JobChecklists } from "./job-checklists";
import { ExpensesCard, LaborCard } from "./job-costs";
import { ProjectNotes } from "./project-notes";
import { JobSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { ReopenVisitDialog } from "./visit-reschedule";
import { useUI } from "./ui-provider";

type Job = NonNullable<FunctionReturnType<typeof api.crm.jobs.get>>;

export function JobPage({ id }: { id: string }) {
  const job = useJob(id);
  if (job === undefined) return <JobSkeleton />;
  if (job === null) {
    return (
      <div className="empty-state">
        <h2>Job not found</h2>
        <p>This job does not exist, or it was removed.</p>
        <Link className="btn primary" href="/jobs">Back to Jobs</Link>
      </div>
    );
  }
  return <JobView key={job.id} job={job} />;
}

const timeOf = quoteTime;

function JobView({ job }: { job: Job }) {
  const router = useRouter();
  const { dropdown, toast } = useUI();
  const staff = useStaff();
  const close = useMutation(api.crm.jobs.close);
  const reopen = useMutation(api.crm.jobs.reopen);
  const setStatus = useMutation(api.crm.schedule.setStatus);
  const sendText = useMutation(api.crm.messages.send);
  const [dialog, setDialog] = useState<null | "signature" | "delete" | "followup" | "booking">(null);
  const [reopening, setReopening] = useState<Id<"calendarEvents"> | null>(null);
  const canEdit = staff.can("jobs", "edit");
  const costs = useJobCosts(job.id);
  const people = usePeople(job.businessId);
  const canSchedule = staff.can("schedule", "edit");
  const closed = job.closedAt !== null;
  const dayStart = startOfToday();
  const open = job.visits.filter((v) => v.status === "upcoming" || v.status === "confirmed");
  const late = open.find((v) => v.start < dayStart);
  const next = late ?? open.find((v) => v.start >= dayStart);
  const live = job.visits.filter((v) => v.status !== "lost");
  const lastVisit = live.length ? live[live.length - 1] : undefined;
  // A recurring job's visits are one repeating series on the Schedule.
  const series = job.jobType === "recurring" ? live.find((v) => v.repeat !== "none") : undefined;
  const fail = (e: unknown, fallback: string) => toast(failure(e, fallback));
  const booking = bookingMessage(job, staff.name);

  const moreItems = () => [
    closed
      ? { label: "Reopen Job", icon: "hammer", iconColor: "var(--green)", reason: !canEdit ? "Your role can look at this but not change it." : undefined, onSelect: () => void reopen({ id: job.id, now: clock() }).then(() => toast("Job reopened")).catch((e) => fail(e, "The job could not be reopened.")) }
      : { label: "Close Job", icon: "hammer", iconColor: "var(--green)", reason: !canEdit ? "Your role can look at this but not change it." : undefined, onSelect: () => void close({ id: job.id, now: clock() }).then(() => toast("Job closed")).catch((e) => fail(e, "The job could not be closed.")) },
    { label: "Create Similar Job", icon: "duplicate", reason: !staff.can("jobs", "edit") ? "Your role cannot make jobs." : undefined, onSelect: () => router.push(`/jobs/new?similar=${job.id}`) },
    { label: "Send Job Follow-up Email", icon: "mail", reason: !canEdit ? "Your role can look at this but not change it." : !job.client.email ? "The client has no email address. Add one on the client first." : undefined, onSelect: () => setDialog("followup") },
    {
      label: "Text Booking Confirmation", icon: "sms", reason: !canEdit ? "Your role can look at this but not change it." : !job.client.phone ? "The client has no phone number. Add one on the client first." : !booking ? "Nothing is booked for this job yet. Schedule a visit first." : undefined,
      onSelect: () => {
        if (!booking) return;
        // The text goes into the Messages log against this client and job. Until texting is connected it is logged as sent by hand and opened in the messaging app.
        void sendText({ businessId: job.businessId, clientId: job.client.id as Id<"clients">, opportunityId: job.id, body: booking.text, now: clock() })
          .then((r) => {
            if (r.mode === "manual") {
              openText(r.phone, r.body);
              toast("The text is logged as sent by hand. Your messaging app is opening with it.");
            } else toast("The text is on its way.");
          })
          .catch((e) => fail(e, "The text could not be sent."));
      },
    },
    { label: "Email Booking Confirmation", icon: "mail", reason: !canEdit ? "Your role can look at this but not change it." : !job.client.email ? "The client has no email address. Add one on the client first." : !booking ? "Nothing is booked for this job yet. Schedule a visit first." : undefined, onSelect: () => setDialog("booking") },
    { label: "Create Invoice", icon: "receipt", disabled: true }, // greyed out for now (user, 2026-11-30)
    { label: "Collect Signature", icon: "signature", reason: !canEdit ? "Your role can look at this but not change it." : undefined, onSelect: () => setDialog("signature") },
    { label: "Email Job Costs CSV", icon: "import", reason: !costs ? "The job costs are still loading. Try again in a moment." : undefined, onSelect: () => costs && downloadText(costsFileName(job), jobCostsCsv(job, costs)) },
    { label: "Print or Save PDF", icon: "pdf", onSelect: () => window.print() },
    { label: "Delete", icon: "trash", danger: true, reason: !staff.can("jobs", "full") ? "Only someone with Edit and delete on Jobs can delete a job." : undefined, onSelect: () => setDialog("delete") },
  ];

  return (
    <div className="fade-in op job">
      <div className="op-top">
        <Link className="rq-back" href="/jobs"><Icon name="chevleft" size={18} /> Jobs</Link>
        <div className="op-actions">
          <Link className="btn" href={`/opportunities/${job.id}`}><Icon name="inbox" size={18} />View opportunity</Link>
          <button type="button" className="btn" onClick={(e) => dropdown(e.currentTarget, moreItems(), { alignRight: true })}><Icon name="more" size={18} /> More</button>
          {next && <Link className="btn primary" href={`/schedule?view=day&date=${todayKey(next.start)}`}>{late ? "Show Late Visit" : "Show Next Visit"}</Link>}
        </div>
      </div>

      <div className="op-title">
        <span className={`pill tag ${JOB_PILL[job.status]}`}><span className="dot" />{job.status}</span>
        <h1>{job.title}</h1>
        <span className="op-code">#{job.jobNumber}</span>
      </div>
      <p className="muted job-where">
        <Link href={`/opportunities/${job.id}`}>{pipelineLabel(job.pipeline)}: {job.stage}</Link>
        {closed && <> · Closed {quoteDate(job.closedAt as number)}{job.closedByName ? ` by ${job.closedByName}` : ""}</>}
      </p>

      <div className="op-body">
        <div className="op-col">
          <section className="card op-card job-head">
            <div className="job-client">
              <Link href={`/clients/${job.client.id}`} className="rq-clientname">{job.client.name}</Link>
              {job.property && <div><span className="muted">Property address</span><br />{job.property}</div>}
              {job.client.phone && <div className="rq-gap"><a href={`tel:${job.client.phone}`}>{job.client.phone}</a></div>}
              {job.client.email && <div><a href={`mailto:${job.client.email}`}>{job.client.email}</a></div>}
            </div>
            <dl className="op-facts">
              <div><dt>Job #</dt><dd>{job.jobNumber}</dd></div>
              <div><dt>Job type</dt><dd>{job.jobType === "recurring" ? "Recurring job" : "One-off job"}</dd></div>
              <div><dt>Started on</dt><dd>{job.firstVisitAt ? quoteDate(job.firstVisitAt) : job.wonAt ? quoteDate(job.wonAt) : "—"}</dd></div>
              <div><dt>Ends on</dt><dd>{series?.repeatUntil ? quoteDate(series.repeatUntil) : series ? "Repeats until stopped" : lastVisit ? quoteDate(lastVisit.start) : "—"}</dd></div>
              <div><dt>Billing frequency</dt><dd>{job.hasPaymentPlan ? "Per payment schedule" : "Upon job completion"}</dd></div>
            </dl>
          </section>

          <section className="card op-card">
            <div className="op-sechead">
              <h2>Product / Service</h2>
              {job.quoteId && staff.can("quotes") && <Link className="btn icon" aria-label="Open the quote" data-tip="Edit on the quote" href={`/quotes/${job.quoteId}`}><Icon name="pencil" size={18} /></Link>}
            </div>
            {job.lines.length ? (
              <div className="op-scroll">
                <table className="table op-table stack">
                  <colgroup><col /><col style={{ width: 90 }} />{costs && <col style={{ width: 110 }} />}<col style={{ width: 120 }} /><col style={{ width: 120 }} /></colgroup>
                  <thead><tr><th>Line Item</th><th className="num">Quantity</th>{costs && <th className="num">Unit Cost</th>}<th className="num">Unit Price</th><th className="num">Total</th></tr></thead>
                  <tbody>
                    {job.lines.map((l, i) => (
                      <tr key={i}>
                        <td><b>{l.name}</b>{l.description && <div className="muted op-text">{l.description}</div>}</td>
                        <td className="num" data-label="Quantity">{l.quantity}</td>
                        {costs && <td className="num" data-label="Unit cost">{costs.unitCosts[i] === null || costs.unitCosts[i] === undefined ? "—" : moneyCents(costs.unitCosts[i] as number)}</td>}
                        <td className="num" data-label="Unit price">{moneyCents(l.unitPriceCents)}</td>
                        <td className="num" data-label="Total">{moneyCents(Math.round(l.quantity * l.unitPriceCents))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">This job has no line items.</p>
            )}
            <dl className="job-sums">
              <div><dt>Subtotal</dt><dd>{moneyCents(job.subtotalCents)}</dd></div>
              <div className="bold"><dt>Total price</dt><dd>{moneyCents(job.totalCents)}</dd></div>
              {costs && <div><dt>Total cost</dt><dd>{moneyCents(costs.costCents)}</dd></div>}
            </dl>
          </section>

          {costs && <LaborCard jobId={job.id} costs={costs} people={people} canEdit={canEdit} />}
          {costs && <ExpensesCard jobId={job.id} businessId={job.businessId} costs={costs} people={people} canEdit={canEdit} />}

          <section className="card op-card">
            <div className="op-sechead">
              <h2>Scheduled visits</h2>
              {canSchedule && <Link className="btn icon" aria-label="Add a visit" data-tip="Add a visit" href={`/schedule?new=visit&job=1&projectId=${job.id}&title=${encodeURIComponent(job.title)}`}><Icon name="plus" size={18} /></Link>}
            </div>
            <dl className="op-facts job-visit-facts">
              <div><dt>First visit</dt><dd>{job.firstVisitAt ? quoteDate(job.firstVisitAt) : "—"}</dd></div>
              <div><dt>Arrival window</dt><dd>Arrive at start time</dd></div>
            </dl>
            <div className="op-scroll">
              <table className="table op-table stack">
                <colgroup><col style={{ width: 150 }} /><col /><col style={{ width: 120 }} /><col style={{ width: 160 }} /><col style={{ width: 56 }} /></colgroup>
                <thead><tr><th>Date and time</th><th>Title and instructions</th><th>Status</th><th>Assigned</th><th /></tr></thead>
                <tbody>
                  {job.visits.length ? job.visits.map((v) => {
                    const overdue = (v.status === "upcoming" || v.status === "confirmed") && v.start < dayStart;
                    const label = v.status === "completed" ? "Completed" : v.status === "lost" ? "Lost" : overdue ? "Overdue" : "Upcoming";
                    const cls = v.status === "completed" ? "active" : overdue ? "overdue" : v.status === "lost" ? "draft" : "consult";
                    return (
                      <tr key={v.id}>
                        <td><b>{quoteDate(v.start)}</b><div className="muted">{v.anytime ? "Anytime" : timeOf(v.start)}</div></td>
                        <td className="wide"><div>{v.title}</div>{v.notes && <div className="muted op-text">{v.notes}</div>}</td>
                        <td data-label="Status"><span className={`pill ${cls}`}><span className="dot" />{label}</span></td>
                        <td data-label="Assigned">{v.assignees.length ? v.assignees.join(", ") : <i className="muted">Unassigned</i>}</td>
                        <td>
                          {canSchedule && v.status !== "lost" && (
                            <button type="button" className="btn icon" aria-label={v.status === "completed" ? "Mark visit not complete" : "Mark visit complete"} data-tip={v.status === "completed" ? "Mark not complete" : "Mark complete"}
                              onClick={() => (v.status === "completed" ? setReopening(v.id as Id<"calendarEvents">) : void setStatus({ id: v.id as Id<"calendarEvents">, status: "completed" }).catch((e) => fail(e, "The visit could not be changed.")))}>
                              <Icon name="check" size={18} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  }) : <tr><td colSpan={5}><div className="empty" style={{ margin: "14px 0" }}>No visits yet. The + books one.</div></td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <JobChecklists jobId={job.id} businessId={job.businessId} canEdit={canEdit} />

          {job.signatures.length > 0 && (
            <section className="card op-card">
              <div className="op-sechead"><h2>Signatures</h2></div>
              <div className="job-sigs">
                {job.signatures.map((g) => (
                  <figure key={g.id}>
                    {g.url && <img src={g.url} alt={`Signature of ${g.signedBy}`} />}
                    <figcaption><b>{g.signedBy}</b><br /><span className="muted">Collected by {g.byName}, {quoteDate(g.at)}</span></figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {staff.can("invoices") && (
            <section className="card op-card soon-card">
              <h2>Billing</h2>
              <p className="muted">Invoices and payments are not available yet.</p>
            </section>
          )}
        </div>

        <div className="op-col">
          <section className="card op-card job-totals">
            <h2>Total cost to date</h2>
            <div className="job-big">{moneyCents(costs ? costs.costCents : 0)}</div>
            <dl className="op-facts">
              <div><dt>Revenue</dt><dd>{moneyCents(job.totalCents)}</dd></div>
              <div><dt>Invoiced</dt><dd>{moneyCents(job.invoicedCents)}</dd></div>
              <div><dt>Paid</dt><dd>{moneyCents(job.paidCents)}</dd></div>
              {costs && <div><dt>Cost</dt><dd>{moneyCents(costs.costCents)}</dd></div>}
              {costs && (() => { const pr = profitOf(job.totalCents, costs.costCents); return <div><dt>Profit</dt><dd>{pr.percent === null ? "" : `${pr.percent}% `}{pr.cents < 0 ? "-" : ""}{moneyCents(Math.abs(pr.cents))}</dd></div>; })()}
            </dl>
            {costs && job.totalCents > 0 && <div className="job-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round((costs.costCents / job.totalCents) * 100))}%` }} /></div>}
            {costs && <p className="muted">Cost is the catalogue cost of the lines, plus Labor and Expenses.</p>}
          </section>
          {staff.can("tasks") && <ProjectNotes id={job.id} canEdit={staff.can("tasks", "edit")} />}
        </div>
      </div>
      {reopening && <ReopenVisitDialog id={reopening} onClose={() => setReopening(null)} />}
      {dialog === "signature" && <SignatureDialog job={job} onClose={() => setDialog(null)} />}
      {dialog === "delete" && <DeleteJobDialog job={job} onClose={() => setDialog(null)} />}
      {dialog === "followup" && <SendEmailDialog client={{ id: job.client.id, name: job.client.name, email: job.client.email }} preset={followUpEmail(job, staff.name)} onClose={() => setDialog(null)} />}
      {dialog === "booking" && booking && <SendEmailDialog client={{ id: job.client.id, name: job.client.name, email: job.client.email }} preset={{ subject: booking.subject, body: booking.body }} onClose={() => setDialog(null)} />}
    </div>
  );
}
