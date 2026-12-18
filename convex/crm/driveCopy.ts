import { ConvexError, v } from "convex/values";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireAdmin } from "./lib/access";
import { DRIVE_SOURCES, SOURCE_BY_TABLE, storageAt, subfolderOf } from "./lib/driveSources";
import { ZohoCalError } from "./lib/zohoCalendarApi";
import { ZohoAuthError, ZohoRateLimitError } from "./lib/zohoMail";
import * as wd from "./lib/zohoDrive";
import type { CopySent } from "./driveNode";
import { SETUP_BROKEN, setupDrive } from "./driveSetup";
import { ensureFolderAsSetup } from "./projectDrive";

/* Copying the project uploads kept in Convex into each project's WorkDrive folder (design 2026-12-18 section 7). One mechanism for old and
   new files: every 10 minutes, while an Admin has started it, `tick` reads each source table of crm/lib/driveSources.ts from its cursor
   (SCAN rows a run) and queues one driveCopies row per storage id not seen before, then sends up to BATCH queued rows with the setup Admin's
   login (the project folder is made with it if needed). The source tables, the forms' workAreas among them, are only read: this file writes
   driveCopies, driveScanCursors and driveSettings.copyStarted, nothing else. The Convex file is never deleted; every screen keeps reading it.
   A 409 (name taken) sends a renamed copy, a 429 or a setup login that cannot be used stops the run until the next tick without counting a
   failure, and a file that fails MAX_ATTEMPTS times stays `failed` with its error until an Admin retries it. */

const SCAN = 100;
const BATCH = 10;
const MAX_ATTEMPTS = 3;
/** How long a run holds the rows it is sending, so an overlapping run (the cron and Start at once) does not send them too. */
const CLAIM_MS = 15 * 60_000;
/** Counts on the panel stop here ("5,000+"): the counts read the rows, and there is no counter table. */
const COUNT_CAP = 5000;
const NOT_SET_UP = "Launchpad Projects is not set up in WorkDrive yet. Set it up first.";
const PROJECT_GONE = "The project no longer exists.";

const clip = (s: string) => s.replace(/Zoho-oauthtoken\s+\S+/gi, "[removed]").slice(0, 300);
const errText = (e: unknown) => clip(e instanceof ConvexError && typeof e.data === "string" ? e.data : e instanceof Error ? e.message : "failed");

async function settingsOf(ctx: QueryCtx) {
  return await ctx.db.query("driveSettings").withIndex("by_singleton", (q) => q.eq("singleton", "default")).unique();
}

/** Why copying cannot run right now (shown on the panel), or null. Derived, not stored, so the job writes nothing else. */
async function blockedBy(ctx: QueryCtx, s: Doc<"driveSettings"> | null): Promise<string | null> {
  if (!s || !s.teamFolderId) return NOT_SET_UP;
  const admin = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", s.setupUserId)).unique();
  if (!admin || admin.status !== "connected") return SETUP_BROKEN;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Backend-only reads and writes
// ---------------------------------------------------------------------------------------------------------------------------------

export const copyState = internalQuery({
  args: {},
  handler: async (ctx) => {
    const s = await settingsOf(ctx);
    return { started: s?.copyStarted === true, blocked: await blockedBy(ctx, s) };
  },
});

/** Reads the next SCAN rows of one source table and queues each storage id not queued before. Reads the source, writes driveCopies and the
 *  table's cursor only. At the end of the table the pass is done and the next one starts from the beginning (uploads added to older rows,
 *  such as a photo added to a saved visit, are found on that next pass). */
export const scan = internalMutation({
  args: { table: v.string() },
  handler: async (ctx, a): Promise<{ queued: number; done: boolean }> => {
    const src = SOURCE_BY_TABLE[a.table];
    if (!src) throw new ConvexError(`Not a copy source: ${a.table}`);
    const cursor = await ctx.db.query("driveScanCursors").withIndex("by_table", (q) => q.eq("sourceTable", a.table)).unique();
    const after = cursor?.afterCreationTime ?? 0;
    // A dynamic table name: every table has the by_creation_time index.
    const table = src.table as TableNames;
    const rows = (await ctx.db.query(table).withIndex("by_creation_time", (q) => q.gt("_creationTime", after)).take(SCAN)) as Doc<TableNames>[];
    const now = Date.now();
    let queued = 0;
    for (const row of rows) {
      const project = await src.projectOf(ctx, row);
      if (!project) continue; // no project (a quote on its own, a form never made into a project): nothing to file it under
      let exists: boolean | null = null;
      for (const field of src.storageFields) {
        for (const storageId of storageAt(row, field)) {
          if (await ctx.db.query("driveCopies").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first()) continue;
          const meta = await ctx.db.system.get("_storage", storageId);
          if (!meta) continue; // the file was removed from Convex: nothing to copy
          exists ??= (await ctx.db.get(project)) !== null;
          await ctx.db.insert("driveCopies", {
            sourceTable: src.table, sourceId: row._id, storageId, opportunityId: project, subfolder: subfolderOf(src, field),
            fileName: src.nameOf(row, field, storageId, meta.contentType ?? ""), status: exists ? "queued" : "skipped", attempts: 0,
            lastError: exists ? "" : PROJECT_GONE, updatedAt: now,
          });
          queued += 1;
        }
      }
    }
    const done = rows.length < SCAN;
    const next = { afterCreationTime: done ? 0 : rows[rows.length - 1]._creationTime, done: done || (cursor?.done ?? false) };
    if (cursor) await ctx.db.patch(cursor._id, next);
    else await ctx.db.insert("driveScanCursors", { sourceTable: a.table, ...next });
    return { queued, done };
  },
});

export type Claimed = { id: Id<"driveCopies">; storageId: Id<"_storage">; opportunityId: Id<"opportunities">; subfolder: string; fileName: string; size: number | null };

/** Takes up to BATCH queued rows nobody else is sending, with each file's size (null when it is gone from Convex). */
export const claim = internalMutation({
  args: { now: v.number() },
  handler: async (ctx, a): Promise<Claimed[]> => {
    const out: Claimed[] = [];
    for await (const r of ctx.db.query("driveCopies").withIndex("by_status", (q) => q.eq("status", "queued"))) {
      if (r.claimedUntil && r.claimedUntil > a.now) continue;
      await ctx.db.patch(r._id, { claimedUntil: a.now + CLAIM_MS });
      const meta = await ctx.db.system.get("_storage", r.storageId);
      out.push({ id: r._id, storageId: r.storageId, opportunityId: r.opportunityId, subfolder: r.subfolder, fileName: r.fileName, size: meta ? meta.size : null });
      if (out.length >= BATCH) break;
    }
    return out;
  },
});

/** Records how one claimed row went. `release` hands it back untouched (the run stopped before it). */
export const settle = internalMutation({
  args: {
    id: v.id("driveCopies"),
    outcome: v.union(
      v.object({ kind: v.literal("copied"), workdriveFileId: v.string(), fileName: v.string() }),
      v.object({ kind: v.literal("skipped"), error: v.string() }),
      v.object({ kind: v.literal("failed"), error: v.string() }),
      v.object({ kind: v.literal("release") }),
    ),
  },
  handler: async (ctx, a) => {
    const r = await ctx.db.get(a.id);
    if (!r || r.status !== "queued") return null;
    const o = a.outcome;
    const now = Date.now();
    if (o.kind === "release") await ctx.db.patch(r._id, { claimedUntil: undefined });
    else if (o.kind === "copied") await ctx.db.patch(r._id, { status: "copied", workdriveFileId: o.workdriveFileId, fileName: o.fileName, lastError: "", claimedUntil: undefined, updatedAt: now });
    else if (o.kind === "skipped") await ctx.db.patch(r._id, { status: "skipped", lastError: clip(o.error), claimedUntil: undefined, updatedAt: now });
    else {
      const attempts = r.attempts + 1;
      await ctx.db.patch(r._id, { status: attempts >= MAX_ATTEMPTS ? "failed" : "queued", attempts, lastError: clip(o.error), claimedUntil: undefined, updatedAt: now });
    }
    return null;
  },
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------------------------------------------------------------

/** Zoho asked us to wait, or the setup login cannot be used now (not set up, must reconnect, or its token refresh failed): stop the run,
 *  count nothing, try at the next tick. Anything else counts against the file, so one bad file cannot hold the queue up for ever. */
const isStop = (e: unknown) => e instanceof ZohoRateLimitError || e instanceof ZohoAuthError || e instanceof ZohoCalError || e instanceof ConvexError;

async function sendOne(ctx: ActionCtx, setupUserId: Id<"users">, folderId: string, r: Claimed, name: string): Promise<CopySent> {
  return await ctx.runAction(internal.crm.driveNode.sendCopy, { userId: setupUserId, folderId, storageId: r.storageId, name });
}

/** Sends one claimed row. Returns "stop" when the run must stop (the row is then released, not counted). */
async function copyOne(ctx: ActionCtx, d: wd.D, setupUserId: Id<"users">, r: Claimed): Promise<"ok" | "stop"> {
  const settle = (outcome: { kind: "copied"; workdriveFileId: string; fileName: string } | { kind: "skipped" | "failed"; error: string } | { kind: "release" }) =>
    ctx.runMutation(internal.crm.driveCopy.settle, { id: r.id, outcome });
  if (r.size === null) return (await settle({ kind: "skipped", error: "The file is no longer in Convex." }), "ok");
  if (r.size > wd.DRIVE_MAX_BYTES) return (await settle({ kind: "skipped", error: "Over 250 MB, so it stays in Convex only. Upload it in WorkDrive by hand if it is needed there." }), "ok");

  let folder: Awaited<ReturnType<typeof ensureFolderAsSetup>>;
  try {
    folder = await ensureFolderAsSetup(ctx, r.opportunityId);
  } catch (e) {
    // A ConvexError here is "not set up" or "the setup Admin must reconnect".
    if (isStop(e)) return (await settle({ kind: "release" }), "stop");
    return (await settle({ kind: "failed", error: `Making the project folder: ${errText(e)}` }), "ok");
  }
  if (!folder) return (await settle({ kind: "skipped", error: PROJECT_GONE }), "ok");
  const target = folder.subfolders.find((s) => s.name === r.subfolder)?.folderId ?? folder.folderId;

  let name = r.fileName;
  let sent = await sendOne(ctx, setupUserId, target, r, name);
  if (!sent.ok && sent.reason === "exists") {
    // Another file of that name is in the folder: keep both, as WorkDrive's own "Keep both" does.
    try {
      name = wd.keepBothName(r.fileName, await wd.namesIn(d, target));
    } catch (e) {
      if (isStop(e)) return (await settle({ kind: "release" }), "stop");
      return (await settle({ kind: "failed", error: errText(e) }), "ok");
    }
    sent = await sendOne(ctx, setupUserId, target, r, name);
  }
  if (sent.ok) return (await settle({ kind: "copied", workdriveFileId: sent.id, fileName: name }), "ok");
  if (sent.reason === "wait") return (await settle({ kind: "release" }), "stop");
  if (sent.reason === "missing") return (await settle({ kind: "skipped", error: sent.message }), "ok");
  return (await settle({ kind: "failed", error: sent.message }), "ok");
}

async function copyBatch(ctx: ActionCtx) {
  let setup: Awaited<ReturnType<typeof setupDrive>>;
  try {
    setup = await setupDrive(ctx);
  } catch {
    return; // not set up, or the setup Admin must reconnect: rows stay queued, the panel says why
  }
  const batch: Claimed[] = await ctx.runMutation(internal.crm.driveCopy.claim, { now: Date.now() });
  for (let i = 0; i < batch.length; i++) {
    let result: "ok" | "stop";
    try {
      result = await copyOne(ctx, setup.d, setup.settings.setupUserId, batch[i]);
    } catch (e) {
      // Something unexpected (the Node send crashed, a settle failed): it counts against this file, so it cannot hold the queue up for ever,
      // and the rest wait for the next tick.
      result = "stop";
      await ctx.runMutation(internal.crm.driveCopy.settle, { id: batch[i].id, outcome: { kind: "failed", error: errText(e) } });
    }
    if (result === "stop") {
      for (const r of batch.slice(i + 1)) await ctx.runMutation(internal.crm.driveCopy.settle, { id: r.id, outcome: { kind: "release" } });
      return;
    }
  }
}

/** Every 10 minutes (crons.ts), and once at Start and Retry. Nothing happens until an Admin starts copying. */
export const tick = internalAction({
  args: {},
  handler: async (ctx) => {
    const state: { started: boolean; blocked: string | null } = await ctx.runQuery(internal.crm.driveCopy.copyState, {});
    if (!state.started) return null;
    for (const s of DRIVE_SOURCES) await ctx.runMutation(internal.crm.driveCopy.scan, { table: s.table });
    if (!state.blocked) await copyBatch(ctx);
    return null;
  },
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Public (Admin only)
// ---------------------------------------------------------------------------------------------------------------------------------

const STATUSES = ["queued", "copied", "failed", "skipped"] as const;

/** The panel on the WorkDrive page: whether copying has started, why it cannot run (if so), how many files are in each state, whether the
 *  first pass over every source is done, and the failed files with their errors. */
export const progress = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const s = await settingsOf(ctx);
    const counts = { queued: 0, copied: 0, failed: 0, skipped: 0 };
    let capped = false;
    for (const status of STATUSES) {
      const n = (await ctx.db.query("driveCopies").withIndex("by_status", (q) => q.eq("status", status)).take(COUNT_CAP + 1)).length;
      counts[status] = Math.min(n, COUNT_CAP);
      if (n > COUNT_CAP) capped = true;
    }
    const cursors = await ctx.db.query("driveScanCursors").take(100);
    const scanned = DRIVE_SOURCES.filter((src) => cursors.some((c) => c.sourceTable === src.table && c.done)).length;
    const failedRows = await ctx.db.query("driveCopies").withIndex("by_status", (q) => q.eq("status", "failed")).order("desc").take(50);
    const failed = [];
    for (const r of failedRows) {
      const p = await ctx.db.get(r.opportunityId);
      failed.push({ id: r._id, fileName: r.fileName, subfolder: r.subfolder, project: p ? `${p.code} ${p.title}` : "", opportunityId: p ? p._id : null, error: r.lastError, attempts: r.attempts, updatedAt: r.updatedAt });
    }
    return {
      ready: Boolean(s?.teamFolderId), started: s?.copyStarted === true, blocked: await blockedBy(ctx, s), counts, capped,
      sources: { scanned, total: DRIVE_SOURCES.length }, failed,
    };
  },
});

/** Admin only. Starts copying: the cron does the work; one run is scheduled now so the panel moves at once. */
export const start = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const s = await settingsOf(ctx);
    if (!s || !s.teamFolderId) throw new ConvexError(NOT_SET_UP);
    if (!s.copyStarted) await ctx.db.patch(s._id, { copyStarted: true });
    await ctx.scheduler.runAfter(0, internal.crm.driveCopy.tick, {});
    return null;
  },
});

/** Admin only. Puts failed files back in the queue with their attempts reset. A file that was copied meanwhile is left alone, so a retry
 *  never sends it twice. */
export const retry = mutation({
  args: { ids: v.array(v.id("driveCopies")) },
  handler: async (ctx, a) => {
    await requireAdmin(ctx);
    if (a.ids.length > 100) throw new ConvexError("Retry at most 100 files at a time.");
    let n = 0;
    for (const id of a.ids) {
      const r = await ctx.db.get(id);
      if (!r || r.status !== "failed") continue;
      await ctx.db.patch(id, { status: "queued", attempts: 0, lastError: "", claimedUntil: undefined, updatedAt: Date.now() });
      n += 1;
    }
    const s = await settingsOf(ctx);
    if (n > 0 && s?.copyStarted) await ctx.scheduler.runAfter(0, internal.crm.driveCopy.tick, {});
    return n;
  },
});
