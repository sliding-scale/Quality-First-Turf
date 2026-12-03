/* Who fills in, completes and approves a consultation or follow-up visit (user, 2026-12-01, D-164, D-165). Pure TypeScript. */

import { canonicalService } from "../../shared/discovery";

export const WORKSHEET_ONLY = "A visit is completed from its consultation worksheet: open the project's Visit tab and press Save and complete visit.";
export const APPROVE_REFUSAL = "Only the office or an Admin can approve a visit and draft its quote.";
export const FILL_REFUSAL = "Only the assigned salesperson can fill in this visit until it is completed.";
export const NOT_COMPLETED = "The salesperson has to save and complete this visit before it can be approved.";
export const LOST_VISIT = "This visit was lost, so its worksheet is closed.";
export const APPROVED_LOCK = "This visit has been approved, so it is locked for everyone: its worksheet, name and time cannot be changed. For any change, book a follow-up visit with the + on the Visit tab.";

type Visit = { type: string; visitKind?: string; assigneeIds: readonly string[] };
type Project = { salespersonId?: string; outcome?: string } | null;

/** A consultation or follow-up visit: it is completed only by saving its worksheet (D-166). A won project's job visits, construction visits
 *  and ordinary events are not, and are completed on the Schedule by whoever may edit it. */
export function isWorksheetVisit(visit: { type: string; visitKind?: string }, project: Project): boolean {
  return project !== null && (visit.type === "consultation" || (visit.type === "visit" && visit.visitKind === undefined && project.outcome !== "won"));
}

/** A worksheet visit is filled in by someone assigned to it, or by its project's salesperson, whatever their role. */
export function mayCompleteVisit(userId: string, visit: Visit, project: Project): boolean {
  return !isWorksheetVisit(visit, project) || visit.assigneeIds.includes(userId) || project?.salespersonId === userId;
}

export const mayApproveVisit = (roles: readonly string[]) => roles.includes("admin") || roles.includes("office");

/** Why this person may not save the visit's worksheet, or null when they may. Until it is completed it belongs to the assigned salesperson;
 *  while it waits for approval the office and Admins may correct it too; once approved nobody may. */
export function saveRefusal(
  who: { userId: string; roles: readonly string[] },
  visit: Visit & { status: string },
  project: Project,
  sheet: { completedAt?: number; approvedAt?: number } | null,
): string | null {
  if (sheet?.approvedAt !== undefined) return APPROVED_LOCK;
  if (visit.status === "lost") return LOST_VISIT;
  if (mayCompleteVisit(who.userId, visit, project)) return null;
  if (sheet?.completedAt === undefined) return FILL_REFUSAL;
  return mayApproveVisit(who.roles) ? null : "Only the assigned salesperson, the office or an Admin can change this visit.";
}

export const ADD_SERVICE_REFUSAL = "Only the assigned salesperson or an Admin can add a service.";

/** The services a save adds to a visit: in `after`, not blank and not in `before`, in order, each once (D-172). Another location under a
 *  service already there is not a new service. */
export function addedServices(before: readonly { service: string }[], after: readonly { service: string }[]): string[] {
  // The forms' older name for a service is the same service.
  const had = new Set(before.map((a) => canonicalService(a.service)));
  const out: string[] = [];
  for (const a of after) {
    const service = canonicalService(a.service);
    if (service !== "" && !had.has(service) && !out.includes(service)) out.push(service);
  }
  return out;
}

/** Adding a service on site is for whoever is assigned to the visit, the project's salesperson and Admins (D-172). */
export const mayAddService = (userId: string, roles: readonly string[], visit: { assigneeIds: readonly string[] }, project: { salespersonId?: string } | null) =>
  roles.includes("admin") || visit.assigneeIds.includes(userId) || project?.salespersonId === userId;
