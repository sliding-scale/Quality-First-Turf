"use client";

/* Moving a visit's date and time (user, 2026-11-30). A visit that has not happened is rescheduled here; one whose time has passed is first
   asked about, so a date is not rewritten after the fact; a completed one is reopened, on purpose, before it can be moved. */

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { visitTimeState, type VisitTimes } from "@/convex/crm/lib/visitTime";
import { clock, failure } from "@/lib/pipeline";
import { fromInputs, inputParts, todayKey } from "@/lib/schedule";
import { PipelineModal } from "./pipeline-dialogs";
import { useUI } from "./ui-provider";
import { WhenField, type When } from "./when-field";

export type MovableVisit = VisitTimes & {
  id: Id<"calendarEvents">; name: string; assigneeIds: string[]; opportunityId?: Id<"opportunities">;
  /** Completed from its consultation worksheet, not here (D-166). */
  byWorksheet: boolean;
};

export function VisitRescheduleDialog({ visit, people, initial, onClose }: {
  visit: MovableVisit;
  people: { id: string; name: string }[];
  /** A new time already picked, by dragging on the Schedule. */
  initial?: { start: number; end: number };
  onClose: () => void;
}) {
  const { toast } = useUI();
  const router = useRouter();
  const update = useMutation(api.crm.schedule.update);
  const setStatus = useMutation(api.crm.schedule.setStatus);
  const [now] = useState(() => clock());
  const passed = visitTimeState(visit, now) === "passed";
  const [missed, setMissed] = useState(false);
  const from = initial ?? visit;
  const [when, setWhen] = useState<When>(() => ({
    date: inputParts(from.start).date,
    start: visit.anytime ? "09:00" : inputParts(from.start).time,
    end: visit.anytime ? "10:00" : inputParts(from.end).time,
    anytime: visit.anytime,
  }));
  const [team, setTeam] = useState<string[]>(visit.assigneeIds);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = when.date ? fromInputs(when.date, when.anytime ? "00:00" : when.start) : NaN;
  const end = when.anytime ? start + 86_400_000 : when.date ? fromInputs(when.date, when.end) : NaN;
  const bad = !Number.isFinite(start) || !Number.isFinite(end) || end <= start;

  async function run(work: () => Promise<unknown>, done: string, close: () => void) {
    setBusy(true);
    setError("");
    try {
      await work();
      toast(done);
      close();
    } catch (e) {
      setError(failure(e, "The visit could not be changed. Try again."));
      setBusy(false);
    }
  }

  const asking = passed && !missed;
  return (
    <PipelineModal title={asking ? "Did this visit happen?" : `Reschedule: ${visit.name}`} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => asking ? (
        <>
          <p className="muted">The time for {visit.name} has passed. {visit.byWorksheet ? "If it happened, the assigned salesperson fills in its consultation worksheet and saves it, which completes it." : "If it happened, mark it complete and its date stays as it is."} If it did not, pick a new time.</p>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" disabled={busy} onClick={() => setMissed(true)}>No, reschedule it</button>
            {!visit.byWorksheet ? (
              <button type="button" className="btn primary" disabled={busy} onClick={() => void run(() => setStatus({ id: visit.id, status: "completed" }), `${visit.name} completed.`, close)}>Yes, it happened</button>
            ) : visit.opportunityId && (
              <button type="button" className="btn primary" disabled={busy} onClick={() => { close(); router.push(`/opportunities/${visit.opportunityId}?tab=visit`); }}>Open consultation worksheet</button>
            )}
          </div>
        </>
      ) : (
        <form
          noValidate
          className="cat-fields"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setTried(true);
            if (bad) return;
            void run(() => update({ id: visit.id, start, end, anytime: when.anytime, assigneeIds: team as Id<"users">[], ...(passed ? { missed: true } : {}), now: clock() }), `${visit.name} rescheduled.`, close);
          }}
        >
          <div className={`field${tried && bad ? " bad" : ""}`}>
            <label htmlFor="vr-when">New date and time</label>
            <WhenField id="vr-when" value={when} onChange={setWhen} bad={tried && bad} allowAnytime minDate={todayKey(now)} />
            <span className="err">{!when.date ? "Pick a date." : "The end has to be after the start."}</span>
          </div>
          <fieldset className="vr-team">
            <legend>Team</legend>
            {people.map((p) => (
              <label key={p.id}><input type="checkbox" checked={team.includes(p.id)} onChange={() => setTeam((t) => (t.includes(p.id) ? t.filter((x) => x !== p.id) : [...t, p.id]))} /> {p.name}</label>
            ))}
          </fieldset>
          {!when.anytime && <p className="muted">The customer is emailed the new time.</p>}
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : "Reschedule"}</button>
          </div>
        </form>
      )}
    </PipelineModal>
  );
}

export function ReopenVisitDialog({ id, onClose }: { id: Id<"calendarEvents">; onClose: () => void }) {
  const { toast } = useUI();
  const setStatus = useMutation(api.crm.schedule.setStatus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <PipelineModal title="Reopen this visit?" onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <>
          <p className="muted">Do this only if it was marked complete by mistake. It goes back to Upcoming, and its date and time can then be changed. This is recorded in Activity.</p>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
            <button
              type="button" className="btn primary" disabled={busy}
              onClick={() => {
                setBusy(true);
                setError("");
                void setStatus({ id, status: "upcoming", reopen: true }).then(() => { toast("The visit is open again."); close(); }).catch((e) => { setError(failure(e, "The visit could not be reopened.")); setBusy(false); });
              }}
            >
              {busy ? "Reopening…" : "Reopen visit"}
            </button>
          </div>
        </>
      )}
    </PipelineModal>
  );
}
