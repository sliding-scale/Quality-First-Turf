import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { businessZone } from "./settings";
import { requireModule, type Staff } from "./lib/access";
import { checkAssignee } from "./lib/assignees";
import {
  BLOCKING, DEFAULT_HOURS, expandRepeats, overlaps, type ItemType, type Repeat, type WorkingHours,
} from "./lib/schedule";
import { zonedToInstant, zonedWallClock } from "../shared/zonedTime";
import { queueBookingEmail } from "./lib/bookingEmailQueue";
import { jobberChanged } from "./lib/jobberHooks";
import { mirrorChanged, mirrorRemoved } from "./lib/mirror";
import { applyMove } from "./pipeline";
import { logActivity } from "./lib/activity";
import { APPROVED_LOCK, WORKSHEET_ONLY, isWorksheetVisit } from "./lib/visitRights";
import { isApprovedVisit } from "./lib/visitSheets";
import { DONE_LOCK, PASSED_ASK, isProjectVisit, visitTimeState } from "./lib/visitTime";

/** The Schedule (D-062): bookings with double-booking prevention, the calendar read, the unscheduled list, availability and settings.
 *  Tasks with a start and end also show on the calendar; they are written by opportunityTasks.ts. */

const MAX_ROWS = 2000;
const DAY = 86_400_000;
const REPEAT_HORIZON = 180 * DAY;

const typeV = v.union(v.literal("consultation"), v.literal("visit"), v.literal("event"), v.literal("reminder"));
const statusV = v.union(v.literal("upcoming"), v.literal("completed"), v.literal("confirmed"), v.literal("lost"));
const repeatV = v.union(v.literal("none"), v.literal("daily"), v.literal("weekdays"), v.literal("weekly"), v.literal("monthly"));

const fmt = (ms: number, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(ms);

function checkFields(f: { title: string; start: number; end: number; anytime: boolean }) {
  const title = f.title.trim();
  if (title.length < 1 || title.length > 200) throw new ConvexError("A title needs 1 to 200 characters.");
  if (!Number.isFinite(f.start) || !Number.isFinite(f.end)) throw new ConvexError("Pick a start and an end.");
  if (!f.anytime && f.end <= f.start) throw new ConvexError("The end has to be after the start.");
  return title;
}

type Busy = { id: Id<"calendarEvents">; userId: Id<"users">; title: string; start: number; end: number; /** From someone's Zoho Calendar: shown as busy, and a warning, never a refusal (D-069). */ external: boolean };

/** The blocking items of the given people in [from, to), repeats expanded. External calendars plug in at `externalBusy`. */
export async function busyFor(ctx: QueryCtx, businessId: Id<"businesses">, userIds: readonly Id<"users">[], from: number, to: number): Promise<Busy[]> {
  const rows = await ctx.db.query("calendarEvents").withIndex("by_business_and_start", (q) => q.eq("businessId", businessId).lt("start", to)).order("desc").take(MAX_ROWS);
  const out: Busy[] = [];
  const tz = await businessZone(ctx);
  for (const e of rows) {
    if (!(BLOCKING as readonly string[]).includes(e.type) || e.anytime) continue;
    const who = e.assigneeIds.filter((u) => userIds.includes(u));
    if (who.length === 0) continue;
    for (const o of expandRepeats(e, from, to, tz)) for (const userId of who) out.push({ id: e._id, userId, title: e.title, start: o.start, end: o.end, external: e.source === "zoho" });
  }
  return out;
}

/** Zoho Calendar's busy times for these people. Not connected yet (a later step), so nothing is added. */
export function externalBusy(): Busy[] {
  return [];
}

/** Throws if any of the people already has a blocking item that overlaps (any occurrence of) the new one. */
export async function checkConflicts(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  f: { type: ItemType; start: number; end: number; anytime: boolean; assigneeIds: Id<"users">[]; repeat: Repeat; repeatUntil?: number },
  ignoreId?: Id<"calendarEvents">,
) {
  if (!(BLOCKING as readonly string[]).includes(f.type) || f.anytime || f.assigneeIds.length === 0) return;
  const horizon = f.repeat === "none" ? f.end : Math.min(f.repeatUntil ?? Infinity, f.start + REPEAT_HORIZON);
  const tz = await businessZone(ctx);
  const mine = expandRepeats({ start: f.start, end: f.end, repeat: f.repeat, repeatUntil: f.repeatUntil }, f.start, horizon, tz);
  const busy = (await busyFor(ctx, businessId, f.assigneeIds, f.start, horizon)).filter((b) => b.id !== ignoreId && !b.external);
  for (const o of mine) {
    const clash = busy.find((b) => overlaps(o, b));
    if (clash) {
      const who = (await ctx.db.get(clash.userId))?.name ?? "Someone";
      throw new ConvexError(`${who} is busy with "${clash.title}" ${fmt(clash.start, tz)} to ${fmt(clash.end, tz)}.`);
    }
  }
}

async function checkAssignees(ctx: MutationCtx, ids: Id<"users">[], businessId: Id<"businesses">) {
  for (const id of ids) await checkAssignee(ctx, id, businessId);
}

export const book = mutation({
  args: {
    businessId: v.id("businesses"), type: typeV, title: v.string(), start: v.number(), end: v.number(), anytime: v.optional(v.boolean()),
    assigneeIds: v.array(v.id("users")), opportunityId: v.optional(v.id("opportunities")), clientId: v.optional(v.id("clients")),
    notes: v.optional(v.string()), repeat: v.optional(repeatV), repeatUntil: v.optional(v.number()), now: v.number(),
    /** A construction visit (D-081): a job walk, an installation day or a reinspection, booked from the project's Construction tab. */
    visitKind: v.optional(v.union(v.literal("jobWalk"), v.literal("install"), v.literal("reinspection"))),
  },
  handler: async (ctx, a) => {
    // A Project Manager may book a construction visit for a project in Construction; every other booking needs an editing role.
    const staff = a.visitKind !== undefined ? await requireModule(ctx, a.businessId, "pipelineConstruction", "edit") : await requireModule(ctx, a.businessId, "schedule", "edit");
    if (a.visitKind !== undefined && a.type !== "visit") throw new ConvexError("A job walk, installation day or reinspection is a visit.");
    const anytime = a.anytime ?? false;
    const title = checkFields({ title: a.title, start: a.start, end: a.end, anytime });
    const assigneeIds = [...new Set(a.assigneeIds)];
    await checkAssignees(ctx, assigneeIds, a.businessId);
    let project: Doc<"opportunities"> | null = null;
    if (a.opportunityId) {
      project = await ctx.db.get(a.opportunityId);
      if (project === null || project.businessId !== a.businessId) throw new ConvexError("That project is not in this business.");
    }
    if (a.visitKind !== undefined && project?.pipeline !== "Construction") throw new ConvexError("Construction visits are booked for a project in Construction.");
    const repeat = a.repeat ?? "none";
    await checkConflicts(ctx, a.businessId, { type: a.type, start: a.start, end: a.end, anytime, assigneeIds, repeat, repeatUntil: a.repeatUntil });
    const id = await ctx.db.insert("calendarEvents", {
      businessId: a.businessId, type: a.type, title, opportunityId: a.opportunityId, clientId: a.clientId ?? project?.clientId, start: a.start, end: a.end, anytime,
      assigneeIds, status: "upcoming", notes: a.notes ?? "", repeat, repeatUntil: a.repeatUntil, createdBy: staff.userId, createdAt: a.now, updatedAt: a.now,
      ...(a.visitKind ? { visitKind: a.visitKind } : {}),
    });
    await mirrorChanged(ctx, "event", id);
    // Booking a consultation for a project that was still at the start of the pipeline moves it to "Onsite Consultation" (D-085).
    if (a.type === "consultation" && project && project.pipeline === "Sales" && (project.stage === "New Request" || project.stage === "Schedule Onsite Consultation")) {
      await applyMove(ctx, project, "Onsite Consultation", staff, undefined, a.now);
    }
    await queueBookingEmail(ctx, id);
    return id;
  },
});

type Changes = { title?: string; start?: number; end?: number; anytime?: boolean; assigneeIds?: Id<"users">[]; notes?: string; repeat?: Repeat; repeatUntil?: number | null };

/** Whether the date or time is different, to the minute; an Anytime item is moved only when its business day changes. */
function timeMoved(from: { start: number; end: number; anytime: boolean }, to: { start: number; end: number; anytime: boolean }, tz: string) {
  const minute = (ms: number) => Math.floor(ms / 60_000);
  const day = (ms: number) => zonedWallClock(new Date(ms), tz).date;
  if (from.anytime !== to.anytime) return true;
  return to.anytime ? day(from.start) !== day(to.start) : minute(from.start) !== minute(to.start) || minute(from.end) !== minute(to.end);
}

/** A visit moved or reopened is written in its project's history. */
async function logVisit(ctx: MutationCtx, event: Doc<"calendarEvents">, staff: Staff, title: string, what: (name: string) => string) {
  const project = event.opportunityId ? await ctx.db.get(event.opportunityId) : null;
  if (!project) return;
  const name = event.visitName ?? (event.type === "consultation" ? "Consultation" : event.title.split(":")[0]);
  await logActivity(ctx, { businessId: event.businessId, clientId: project.clientId, opportunityId: project._id, staff, title, detail: what(name) });
}

async function saveChanges(ctx: MutationCtx, event: Doc<"calendarEvents">, c: Changes, by: { staff: Staff; now: number; missed?: boolean }) {
  if (await isApprovedVisit(ctx, event)) throw new ConvexError(APPROVED_LOCK);
  const next = {
    title: c.title ?? event.title, start: c.start ?? event.start, end: c.end ?? event.end, anytime: c.anytime ?? event.anytime,
    assigneeIds: c.assigneeIds ? [...new Set(c.assigneeIds)] : event.assigneeIds, notes: c.notes ?? event.notes, repeat: c.repeat ?? event.repeat,
    repeatUntil: c.repeatUntil === undefined ? event.repeatUntil : (c.repeatUntil ?? undefined),
  };
  const title = checkFields(next);
  if (c.assigneeIds) await checkAssignees(ctx, next.assigneeIds, event.businessId);
  const tz = await businessZone(ctx);
  const moved = isProjectVisit(event.type, event.opportunityId) && timeMoved(event, next, tz);
  if (moved) {
    const state = visitTimeState(event, by.now);
    if (state === "done") throw new ConvexError(DONE_LOCK);
    if (state === "passed" && !by.missed) throw new ConvexError(PASSED_ASK);
  }
  await checkConflicts(ctx, event.businessId, { type: event.type, ...next }, event._id);
  // A consultation marked done offline that is given a real time is a real booking from then on, so it can go to Jobber (D-085).
  await ctx.db.patch(event._id, { ...next, title, updatedAt: Date.now(), ...(event.offline && !next.anytime ? { offline: undefined } : {}) });
  await mirrorChanged(ctx, "event", event._id);
  if (moved) {
    const date = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" });
    const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
    const when = (v: { start: number; anytime: boolean }) => `${date.format(v.start)}${v.anytime ? " (Anytime)" : ` at ${time.format(v.start)}`}`;
    await logVisit(ctx, event, by.staff, "Visit rescheduled", (name) => `${name}: from ${when(event)} to ${when(next)}`);
  }
}

export const update = mutation({
  args: {
    id: v.id("calendarEvents"), title: v.optional(v.string()), start: v.optional(v.number()), end: v.optional(v.number()), anytime: v.optional(v.boolean()),
    assigneeIds: v.optional(v.array(v.id("users"))), notes: v.optional(v.string()), repeat: v.optional(repeatV), repeatUntil: v.optional(v.union(v.number(), v.null())), now: v.number(),
    /** The visit's time has passed and it did not happen, so it may be moved. */
    missed: v.optional(v.boolean()),
  },
  handler: async (ctx, { id, now, missed, ...changes }) => {
    const event = await ctx.db.get(id);
    if (event === null) throw new ConvexError("That item no longer exists.");
    const staff = await requireModule(ctx, event.businessId, "schedule", "edit");
    await saveChanges(ctx, event, changes, { staff, now, missed });
    // A consultation moved to another time is confirmed again (one already confirmed for this time is not repeated).
    if (changes.start !== undefined || changes.anytime !== undefined) await queueBookingEmail(ctx, id);
  },
});

export const assign = mutation({
  args: { id: v.id("calendarEvents"), assigneeIds: v.array(v.id("users")), now: v.number() },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.id);
    if (event === null) throw new ConvexError("That item no longer exists.");
    const staff = await requireModule(ctx, event.businessId, "schedule", "edit");
    await saveChanges(ctx, event, { assigneeIds: args.assigneeIds }, { staff, now: args.now });
  },
});

export const setStatus = mutation({
  args: { id: v.id("calendarEvents"), status: statusV, /** Confirms that a completed visit is being opened again. */ reopen: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.id);
    if (event === null) throw new ConvexError("That item no longer exists.");
    const staff = await requireModule(ctx, event.businessId, "schedule", "edit");
    if (args.status !== event.status && (await isApprovedVisit(ctx, event))) throw new ConvexError(APPROVED_LOCK);
    const reopening = isProjectVisit(event.type, event.opportunityId) && event.status === "completed" && !event.offline && (args.status === "upcoming" || args.status === "confirmed");
    if (reopening) {
      if (!args.reopen) throw new ConvexError("This visit is completed. Reopen it first.");
      const sheet = (await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", event.opportunityId!)).take(100)).find((s) => s.eventId === event._id);
      if (sheet) await ctx.db.patch(sheet._id, { completedAt: undefined });
      await logVisit(ctx, event, staff, "Visit reopened", (name) => `${name} was marked not complete`);
    }
    if (args.status === "completed" && event.status !== "completed") {
      const project = event.opportunityId ? await ctx.db.get(event.opportunityId) : null;
      if (isWorksheetVisit(event, project)) throw new ConvexError(WORKSHEET_ONLY);
    }
    await ctx.db.patch(args.id, { status: args.status, updatedAt: Date.now() });
    await jobberChanged(ctx, args.id);
  },
});

export const remove = mutation({
  args: { id: v.id("calendarEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.id);
    if (event === null) return;
    await requireModule(ctx, event.businessId, "schedule", "edit");
    if (await isApprovedVisit(ctx, event)) throw new ConvexError(APPROVED_LOCK);
    await mirrorRemoved(ctx, "event", args.id);
    await ctx.db.delete(args.id);
  },
});

/* ---- Reading the calendar ---- */

export type ScheduleItem = {
  key: string;
  id: string;
  kind: ItemType | "task";
  title: string;
  start: number;
  end: number;
  anytime: boolean;
  assigneeIds: Id<"users">[];
  /** "lost": the project was Closed Lost, so the visit will not happen (D-085). Never overdue. */
  status: "upcoming" | "completed" | "confirmed" | "lost";
  /** From someone's Zoho Calendar (D-069). */
  zoho: boolean;
  /** A consultation or follow-up visit: completed from its worksheet, not here (D-166). */
  byWorksheet: boolean;
  /** Worked out, never stored: not completed and already over. */
  overdue: boolean;
  repeat: Repeat;
  clientId: Id<"clients"> | undefined;
  clientName: string;
  opportunityId: Id<"opportunities"> | undefined;
  /** The project's short code (D-130), shown after the title so two "Consultation: Artificial Grass" can be told apart. "" for none. */
  code: string;
  /** Set on a construction visit: a job walk, an installation day or a reinspection (D-081). */
  visitKind: "jobWalk" | "install" | "reinspection" | undefined;
  notes: string;
  occurrence: number;
  /** The whole item's first start and end (a repeat is one item), so moving one occurrence can move the series. */
  seriesStart: number;
  seriesEnd: number;
};

/** The whole business day an Anytime occurrence starts on. */
function anytimeDay<T extends { start: number; end: number }>(o: T, tz: string): T {
  const date = zonedWallClock(new Date(o.start), tz).date;
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { ...o, start: zonedToInstant(date, "00:00", tz).getTime(), end: zonedToInstant(next, "00:00", tz).getTime() };
}

const STATUS_KEYS = ["completed", "overdue", "upcoming", "confirmed", "lost"] as const;

/** Who sees everyone's Schedule, all together or one person at a time (D-268). Hard-coded for now: Sal (the business's Admin login) and the
 *  developer's Tester account, until the client confirms what each role should see. Only an Admin on this list gets it. */
const SEES_EVERYONE = ["admin@qualityfirstturf.com", "msarimkhanghouri@gmail.com"];
const seesEveryone = (who: { isAdmin: boolean; email: string }) => who.isAdmin && SEES_EVERYONE.includes(who.email.trim().toLowerCase());

export const range = query({
  args: {
    businessId: v.id("businesses"), from: v.number(), to: v.number(),
    /** [] means all. Kinds: consultation, visit, event, reminder, task. */
    types: v.array(v.string()),
    /** [] means everyone. */
    assigneeIds: v.array(v.union(v.id("users"), v.literal("unassigned"))),
    /** [] means all: completed, overdue, upcoming, confirmed, lost. */
    statuses: v.array(v.string()),
    now: v.number(),
  },
  handler: async (ctx, a) => {
    const who = await requireModule(ctx, a.businessId, "schedule", "view");
    const events = await ctx.db.query("calendarEvents").withIndex("by_business_and_start", (q) => q.eq("businessId", a.businessId).lt("start", a.to)).order("desc").take(MAX_ROWS);
    const clients = new Map<Id<"clients">, string>();
    const clientName = async (id: Id<"clients"> | undefined) => {
      if (!id) return "";
      if (!clients.has(id)) clients.set(id, (await ctx.db.get(id))?.name ?? "");
      return clients.get(id)!;
    };
    const items: ScheduleItem[] = [];
    const projects = new Map<Id<"opportunities">, Doc<"opportunities"> | null>();
    const projectOf = async (id: Id<"opportunities"> | undefined) => {
      if (!id) return null;
      if (!projects.has(id)) projects.set(id, await ctx.db.get(id));
      return projects.get(id)!;
    };
    const codeOf = async (id: Id<"opportunities"> | undefined) => (await projectOf(id))?.code ?? "";
    const tz = await businessZone(ctx);
    for (const e of events) {
      for (const raw of expandRepeats(e, a.from, a.to, tz)) {
        // An "Anytime" item belongs to one business day, whatever instant it was saved with: it runs from that day's start to the next day's
        // start, so it is overdue as soon as the day is over (not 24 hours after whatever hour it was booked at).
        const o = e.anytime ? anytimeDay(raw, tz) : raw;
        items.push({
          key: `${e._id}:${o.occurrence}`, id: e._id, kind: e.type, title: e.title, start: o.start, end: o.end, anytime: e.anytime, assigneeIds: e.assigneeIds,
          status: e.status, overdue: e.status !== "completed" && e.status !== "lost" && o.end < a.now, repeat: e.repeat, clientId: e.clientId, clientName: await clientName(e.clientId),
          opportunityId: e.opportunityId, code: await codeOf(e.opportunityId), byWorksheet: isWorksheetVisit(e, await projectOf(e.opportunityId)), visitKind: e.visitKind, notes: e.notes, occurrence: o.occurrence, seriesStart: e.start, seriesEnd: e.end, zoho: e.source === "zoho",
        });
      }
    }
    const tasks = await ctx.db.query("opportunityTasks").withIndex("by_business", (q) => q.eq("businessId", a.businessId)).take(MAX_ROWS);
    for (const t of tasks) {
      if (t.startAt === undefined || t.endAt === undefined || !(t.startAt < a.to && t.endAt > a.from)) continue;
      const project = t.opportunityId ? await ctx.db.get(t.opportunityId) : null;
      items.push({
        key: `task:${t._id}`, id: t._id, kind: "task", title: t.title, start: t.startAt, end: t.endAt, anytime: false, assigneeIds: t.assigneeId ? [t.assigneeId] : [],
        status: t.done ? "completed" : "upcoming", overdue: !t.done && t.endAt < a.now, repeat: "none", clientId: project?.clientId, clientName: await clientName(project?.clientId),
        opportunityId: t.opportunityId, code: await codeOf(t.opportunityId), byWorksheet: false, visitKind: undefined, notes: "", occurrence: 0, seriesStart: t.startAt, seriesEnd: t.endAt, zoho: false,
      });
    }
    const wantedStatus = new Set(a.statuses.filter((s) => (STATUS_KEYS as readonly string[]).includes(s)));
    const everyone = seesEveryone(who);
    const shown = items.filter((i) => {
      // Everyone sees their own calendar only (user, 2026-11-29). An Admin also sees what nobody is assigned to, so it is not lost.
      // The people in SEES_EVERYONE see every item (D-268).
      if (!everyone && !i.assigneeIds.includes(who.userId) && !(who.isAdmin && !who.assignedOnly && i.assigneeIds.length === 0)) return false;
      if (a.types.length > 0 && !a.types.includes(i.kind)) return false;
      if (a.assigneeIds.length > 0 && !(i.assigneeIds.length === 0 ? a.assigneeIds.includes("unassigned") : i.assigneeIds.some((u) => a.assigneeIds.includes(u)))) return false;
      if (wantedStatus.size > 0) {
        const keys = [i.status === "completed" ? "completed" : "", i.overdue ? "overdue" : "", i.status === "upcoming" && !i.overdue ? "upcoming" : "", i.status === "confirmed" ? "confirmed" : "", i.status === "lost" ? "lost" : ""];
        if (!keys.some((k) => k && wantedStatus.has(k))) return false;
      }
      return true;
    });
    shown.sort((x, y) => x.start - y.start || x.key.localeCompare(y.key));
    return { items: shown, capped: events.length >= MAX_ROWS, everyone };
  },
});

/** The Unscheduled panel: projects waiting for a consultation to be booked, and tasks with no time. */
export const unscheduled = query({
  args: { businessId: v.id("businesses"), sort: v.union(v.literal("oldest"), v.literal("newest")) },
  handler: async (ctx, a) => {
    const who = await requireModule(ctx, a.businessId, "schedule", "view");
    if (who.assignedOnly) return []; // the Unscheduled panel is the office's to-do list
    const projects = await ctx.db.query("opportunities").withIndex("by_business_and_requestedAt", (q) => q.eq("businessId", a.businessId)).order("desc").take(MAX_ROWS);
    const rows: { kind: "request" | "task"; id: string; title: string; clientName: string; createdAt: number; opportunityId: Id<"opportunities"> | undefined; clientId: Id<"clients"> | undefined }[] = [];
    for (const p of projects) {
      if (p.pipeline !== "Sales" || p.stage !== "Schedule Onsite Consultation" || p.archivedAt !== undefined) continue;
      const booked = await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(20);
      if (booked.some((e) => e.type === "consultation")) continue;
      rows.push({ kind: "request", id: p._id, title: p.title, clientName: (await ctx.db.get(p.clientId))?.name ?? "", createdAt: p.requestedAt, opportunityId: p._id, clientId: p.clientId });
    }
    const tasks = await ctx.db.query("opportunityTasks").withIndex("by_business", (q) => q.eq("businessId", a.businessId)).take(MAX_ROWS);
    for (const t of tasks) {
      if (t.done || t.startAt !== undefined) continue;
      const project = t.opportunityId ? await ctx.db.get(t.opportunityId) : null;
      rows.push({ kind: "task", id: t._id, title: t.title, clientName: project ? ((await ctx.db.get(project.clientId))?.name ?? "") : "", createdAt: t.createdAt, opportunityId: t.opportunityId, clientId: project?.clientId });
    }
    rows.sort((x, y) => (a.sort === "oldest" ? x.createdAt - y.createdAt : y.createdAt - x.createdAt));
    return rows;
  },
});

async function hoursOf(ctx: QueryCtx, businessId: Id<"businesses">): Promise<WorkingHours> {
  const row = await ctx.db.query("scheduleSettings").withIndex("by_business", (q) => q.eq("businessId", businessId)).first();
  return row ? { days: row.days, startMin: row.startMin, endMin: row.endMin } : DEFAULT_HOURS;
}

/** When the chosen people are busy (blocking items, repeats expanded), and the working hours, for "Show availability". */
export const availability = query({
  args: { businessId: v.id("businesses"), userIds: v.array(v.id("users")), from: v.number(), to: v.number() },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "schedule", "view");
    const busy = [...(await busyFor(ctx, a.businessId, a.userIds, a.from, a.to)), ...externalBusy()];
    return { hours: await hoursOf(ctx, a.businessId), busy: busy.map((b) => ({ id: b.id, userId: b.userId, title: b.title, start: b.start, end: b.end, external: b.external })) };
  },
});

export const settings = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "schedule", "view");
    return hoursOf(ctx, a.businessId);
  },
});

export const saveSettings = mutation({
  args: { businessId: v.id("businesses"), days: v.array(v.number()), startMin: v.number(), endMin: v.number() },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "schedule", "edit");
    const days = [...new Set(a.days)].sort();
    if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new ConvexError("Pick at least one working day.");
    if (!Number.isInteger(a.startMin) || !Number.isInteger(a.endMin) || a.startMin < 0 || a.endMin > 1440 || a.startMin >= a.endMin) {
      throw new ConvexError("The working day has to end after it starts.");
    }
    const row = await ctx.db.query("scheduleSettings").withIndex("by_business", (q) => q.eq("businessId", a.businessId)).first();
    if (row) await ctx.db.patch(row._id, { days, startMin: a.startMin, endMin: a.endMin });
    else await ctx.db.insert("scheduleSettings", { businessId: a.businessId, days, startMin: a.startMin, endMin: a.endMin });
  },
});


/** More menu > Reschedule and reassign: shift several items and/or give them to other people. All or nothing: a clash in any item
 *  (a mutation that throws changes nothing) leaves every item as it was. */
export const bulkReschedule = mutation({
  args: { businessId: v.id("businesses"), ids: v.array(v.id("calendarEvents")), shiftMs: v.optional(v.number()), assigneeIds: v.optional(v.array(v.id("users"))), now: v.number() },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "schedule", "edit");
    if (a.ids.length === 0) throw new ConvexError("Pick at least one item.");
    if ((a.shiftMs ?? 0) === 0 && a.assigneeIds === undefined) throw new ConvexError("Choose a new time or new people.");
    for (const id of new Set(a.ids)) {
      const event = await ctx.db.get(id);
      if (event === null || event.businessId !== a.businessId) throw new ConvexError("One of the items is not in this business.");
      const shift = a.shiftMs ?? 0;
      await saveChanges(ctx, event, { start: event.start + shift, end: event.end + shift, ...(a.assigneeIds ? { assigneeIds: a.assigneeIds } : {}), ...(event.repeatUntil !== undefined && shift ? { repeatUntil: event.repeatUntil + shift } : {}) }, { staff, now: a.now });
      if (shift) await queueBookingEmail(ctx, id);
    }
    return a.ids.length;
  },
});

/** For the booking form's project picker: Sales projects of the business, newest first, or the best matches for a search. */
/** The projects a booking can be for. By default the open Sales projects (a consultation or a follow-up visit); with `jobs` the jobs (won
 *  projects, in any pipeline), for a job's visits. With `id`, just that one project, so a form opened for it can name it. */
export const projectOptions = query({
  args: { businessId: v.id("businesses"), search: v.string(), jobs: v.optional(v.boolean()), id: v.optional(v.id("opportunities")) },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, "schedule", "view");
    const option = async (p: Doc<"opportunities">) => ({ id: p._id, title: p.title, code: p.code, stage: p.stage, clientId: p.clientId, clientName: (await ctx.db.get(p.clientId))?.name ?? "" });
    if (a.id) {
      const one = await ctx.db.get(a.id);
      return one !== null && one.businessId === a.businessId ? [await option(one)] : [];
    }
    const text = a.search.trim();
    const docs = text
      ? await ctx.db.query("opportunities").withSearchIndex("search_text", (q) => (a.jobs ? q.search("searchText", text).eq("businessId", a.businessId) : q.search("searchText", text).eq("businessId", a.businessId).eq("pipeline", "Sales"))).take(a.jobs ? 40 : 20)
      : await ctx.db.query("opportunities").withIndex("by_business_and_requestedAt", (q) => q.eq("businessId", a.businessId)).order("desc").take(a.jobs ? 100 : 20);
    const out = [];
    for (const p of docs) {
      if (a.jobs ? p.outcome !== "won" || p.jobNumber === undefined : p.pipeline !== "Sales" || p.outcome !== undefined || p.archivedAt !== undefined) continue;
      out.push(await option(p));
    }
    return out;
  },
});
