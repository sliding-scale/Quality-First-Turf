import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

/* What a Sales move does to the project's consultations (D-085). Called by every Sales stage change (applyMove, systemMove).
   - Into "Onsite Consultation" with no consultation at all: it happened offline, so a consultation is recorded (no time of day, on the day
     it was marked), waiting for its worksheet. A stage move never completes a visit: only saving its worksheet does (D-166).
   - To Closed Lost: open consultations and follow-up visits are marked "lost" (a Lost status on the Schedule, never overdue). */

const OFFLINE_NOTE = "The consultation happened offline. Fill in its worksheet to complete it.";

export async function consultationsOnMove(
  ctx: MutationCtx,
  project: Doc<"opportunities">,
  to: string,
  now: number,
  byUserId: Id<"users"> | undefined,
) {
  if (project.pipeline !== "Sales") return;
  const events = await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", project._id)).take(200);

  if (to === "Onsite Consultation" && byUserId !== undefined && !events.some((e) => e.type === "consultation")) {
    await ctx.db.insert("calendarEvents", {
      businessId: project.businessId, type: "consultation", title: `Consultation: ${project.title}`, opportunityId: project._id, clientId: project.clientId,
      start: now, end: now, anytime: true, assigneeIds: project.salespersonId ? [project.salespersonId] : [], status: "upcoming", notes: OFFLINE_NOTE,
      repeat: "none", createdBy: byUserId, createdAt: now, updatedAt: now, offline: true,
    });
    return;
  }

  // Closed Lost: the visits will not happen. They are marked lost, not completed, and Jobber is left alone.
  if (to === "Closed Lost") {
    for (const e of events) {
      const isVisit = e.type === "consultation" || (e.type === "visit" && e.visitKind === undefined);
      if (isVisit && e.status !== "completed" && e.status !== "lost" && e.source !== "zoho") await ctx.db.patch(e._id, { status: "lost", updatedAt: now });
    }
    return;
  }
}
