/* Whether a visit's date and time may be changed (user, 2026-11-30). Once it is done they are locked. Once its time has passed without it
   being marked done, it is moved only after saying it did not happen. Pure TypeScript: the screens and the backend use the same rule. */

export const DONE_LOCK = "This visit is done, so its date and time are locked. Book a follow-up visit instead.";
export const PASSED_ASK = "This visit's time has passed. Use Reschedule and say whether it happened.";

/** The same two, in the sales form's words. */
export const SALES_DONE = "This visit is done, so its date and time are locked. Finish and save this visit, then book the follow-up.";
export const SALES_PASSED = "This visit's time has passed. Say whether it happened before moving it.";

export type VisitTimes = { status: string; start: number; end: number; anytime: boolean; offline?: boolean };

/** A consultation or a visit of a project; ordinary events, reminders and tasks are never locked. */
export const isProjectVisit = (kind: string, opportunityId: unknown) => (kind === "consultation" || kind === "visit") && !!opportunityId;

const DAY = 86_400_000;

export function visitTimeState(v: VisitTimes, now: number): "free" | "done" | "passed" {
  // One recorded as done offline never had a real date, so it can still be given one (D-085).
  if (v.status === "completed") return v.offline ? "free" : "done";
  if (v.status !== "upcoming" && v.status !== "confirmed") return "free";
  return now > (v.anytime ? Math.max(v.end, v.start + DAY) : v.end) ? "passed" : "free";
}
