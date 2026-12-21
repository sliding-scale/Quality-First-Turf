import { ConvexError, v } from "convex/values";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireAdmin } from "./lib/access";
import { DRIVE_SOURCES, SOURCE_BY_TABLE, storageAt, subfolderOf } from "./lib/driveSources";
import { ZohoCalError } from "./lib/zohoCalendarApi";
import { ZohoAuthError, ZohoRateLimitError } from "./lib/zohoMail";
import * as wd from "./lib/zohoDrive";
import type { CopySent } from "./driveNode";
import { NOT_SET_UP as SETUP_MISSING, SETUP_BROKEN, setupDrive } from "./driveSetup";
import { ensureFolderAsSetup } from "./projectDrive";

/* Copying the project uploads kept in Convex into each project's WorkDrive folder (design 2026-12-18 section 7). One mechanism for old and
   new files: every 10 minutes, while an Admin has started it, `tick` reads each source table of crm/lib/driveSources.ts from its cursor
   (SCAN rows a run) and queues one driveCopies row per storage id not seen before, then sends up to BATCH queued rows with the setup Admin's
   login (the project folder is made with it if needed). The source tables, the forms' workAreas among them, are only read. This file writes
   driveCopies, driveScanCursors and driveSettings (copyStarted and the copyLastError note); making a project's folder through
   projectDrive.ensureFolderAsSetup also writes projectDriveFolders and driveSettings.businessFolders, as opening the project in WorkDrive
   does. No forms table is written. The Convex file is never deleted; every screen keeps reading it. A 409 (name taken) sends a renamed copy;
   a 429 stops the run quietly until the next tick; a setup login that cannot be used stops it too, with the reason kept for the panel;
   neither counts a failure. A file that fails MAX_ATTEMPTS times stays `failed` with its error until an Admin retries it. */

const SCAN = 100;
/** Lookups one scan call may make (index reads and gets), well under Convex's per-transaction limits. */
const SCAN_BUDGET = 1500;
/** Raised from 10 (user, 2026-12-21): RUN_LIMITS still ends a run in time, and the rest waits for the next one. */
const BATCH = 50;
/** One run stops sending after this long or this many bytes, so it ends well inside the 10-minute action limit (a file uploaded but not yet
 *  settled when an action is killed would be sent again after CLAIM_MS as "name (2)"). The rest of the batch is released for the next tick.
 *  An object so a test can lower the limits. */
export const RUN_LIMITS = { ms: 5 * 60_000, bytes: 300 * 1024 * 1024 };
const MAX_ATTEMPTS = 3;
/** How long a run holds the rows it is sending, so an overlapping run (the cron and Start at once) does not send them too. */
const CLAIM_MS = 15 * 60_000;
/** Counts on the panel stop here ("5,000+"): the counts read the rows, and there is no counter table. */
const COUNT_CAP = 5000;
/** Failed rows Retry all puts back per mutation. */
const RETRY_PAGE = 200;
const NOT_SET_UP = "Launchpad Projects is not set up in WorkDrive yet. Set it up first.";
const PROJECT_GONE = "The project no longer exists.";
const OVER_CAP = "Over 250 MB, so it stays in Convex only. Upload it in WorkDrive by hand if it is needed there.";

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

/** Reads the next rows of one source table (at most SCAN rows, and at most `budget` lookups, default SCAN_BUDGET) and queues each storage
 *  id not queued before. Reads the source, writes driveCopies and the table's cursor only. A storage id met twice in one call (the saved
 *  copies of a visit repeat every photo) is looked up once. When the budget runs out inside a row, the cursor keeps that row and how many
 *  of its files are done, so even one huge row moves on over several calls. At the end of the table the pass is done and the next one
 *  starts from the beginning (uploads added to older rows, such as a photo added to a saved visit, are found on that next pass). */
export const scan = internalMutation({
  args: { table: v.string(), budget: v.optional(v.number()) },
  handler: async (ctx, a): Promise<{ queued: number; done: boolean }> => {
    const src = SOURCE_BY_TABLE[a.table];
    if (!src) throw new ConvexError(`Not a copy source: ${a.table}`);
    const budget = Math.max(4, Math.floor(a.budget ?? SCAN_BUDGET));
    const cursor = await ctx.db.query("driveScanCursors").withIndex("by_table", (q) => q.eq("sourceTable", a.table)).unique();
    const after = cursor?.afterCreationTime ?? 0;
    // A dynamic table name: every table has the by_creation_time index.
    const table = src.table as TableNames;
    const rows = (await ctx.db.query(table).withIndex("by_creation_time", (q) => q.gt("_creationTime", after)).take(SCAN)) as Doc<TableNames>[];
    const now = Date.now();
    const seen = new Set<string>();
    let reads = 0;
    let queued = 0;
    let lastDone = after;
    let stopAt: { rowId: string; offset: number } | null = null;
    // Something was done in this call (a file looked up or a row finished), so stopping for the budget still moves the cursor on.
    let progressed = false;
    rowsLoop: for (const row of rows) {
      reads += 2;
      const project = await src.projectOf(ctx, row);
      // Files of this row already handled by an earlier call that ran out of budget inside it.
      const skip = cursor?.partialRowId === row._id ? (cursor.partialOffset ?? 0) : 0;
      if (project) {
        const files: { field: string; storageId: Id<"_storage"> }[] = [];
        const inRow = new Set<string>();
        for (const field of src.storageFields) for (const storageId of storageAt(row, field)) if (!inRow.has(storageId)) { inRow.add(storageId); files.push({ field, storageId }); }
        let exists: boolean | null = null;
        for (let k = skip; k < files.length; k++) {
          const { field, storageId } = files[k];
          if (seen.has(storageId)) continue;
          if (progressed && reads + 3 > budget) {
            stopAt = { rowId: row._id, offset: k };
            break rowsLoop;
          }
          seen.add(storageId);
          progressed = true;
          reads += 1;
          if (await ctx.db.query("driveCopies").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first()) continue;
          reads += 1;
          const meta = await ctx.db.system.get("_storage", storageId);
          if (!meta) continue; // the file was removed from Convex: nothing to copy
          if (exists === null) { reads += 1; exists = (await ctx.db.get(project)) !== null; }
          await ctx.db.insert("driveCopies", {
            sourceTable: src.table, sourceId: row._id, storageId, opportunityId: project, subfolder: subfolderOf(src, field),
            fileName: src.nameOf(row, field, storageId, meta.contentType ?? ""), status: exists ? "queued" : "skipped", attempts: 0,
            lastError: exists ? "" : PROJECT_GONE, updatedAt: now,
          });
          queued += 1;
        }
      }
      // else: no project (a quote on its own, a form never made into a project): nothing to file it under
      lastDone = row._creationTime;
      progressed = true;
      if (reads >= budget) break;
    }
    const finished = stopAt === null && rows.length < SCAN && (rows.length === 0 || lastDone === rows[rows.length - 1]._creationTime);
    const next = { afterCreationTime: finished ? 0 : lastDone, done: finished || (cursor?.done ?? false) };
    const partial = stopAt ? { partialRowId: stopAt.rowId, partialOffset: stopAt.offset } : {};
    if (cursor) await ctx.db.patch(cursor._id, { ...next, partialRowId: stopAt?.rowId, partialOffset: stopAt?.offset, lastError: undefined });
    else await ctx.db.insert("driveScanCursors", { sourceTable: a.table, ...next, ...partial });
    return { queued, done: finished };
  },
});

/** A scan that threw (too big, a bug): kept on the table's cursor so the panel shows it; the other tables and the copying go on. */
export const scanFailed = internalMutation({
  args: { table: v.string(), error: v.string() },
  handler: async (ctx, a) => {
    const cursor = await ctx.db.query("driveScanCursors").withIndex("by_table", (q) => q.eq("sourceTable", a.table)).unique();
    if (cursor) await ctx.db.patch(cursor._id, { lastError: clip(a.error) });
    else await ctx.db.insert("driveScanCursors", { sourceTable: a.table, afterCreationTime: 0, done: false, lastError: clip(a.error) });
    return null;
  },
});

/** Why the last run stopped (the setup login failed, WorkDrive refused its token, Zoho or the network failed), for the panel. "" clears it. */
export const noteStop = internalMutation({
  args: { error: v.string() },
  handler: async (ctx, a) => {
    const s = await settingsOf(ctx);
    if (!s) return null;
    if (!a.error) { if (s.copyLastError) await ctx.db.patch(s._id, { copyLastError: undefined, copyLastErrorAt: undefined }); }
    else await ctx.db.patch(s._id, { copyLastError: clip(a.error), copyLastErrorAt: Date.now() });
    return null;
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

/** How an error ends the run. "quiet": Zoho asked us to wait (429), try again next tick and record nothing. A string: the whole run must stop
 *  (not set up, the setup Admin must reconnect, Zoho refused or could not refresh the setup token, WorkDrive refused it with a 401); the
 *  reason is recorded for the panel. null: the error belongs to this file, which counts an attempt, so one bad file cannot hold the queue up. */
function stopOf(e: unknown): "quiet" | string | null {
  if (e instanceof ZohoRateLimitError) return "quiet";
  if (e instanceof ZohoAuthError) return `WorkDrive refused the setup Admin's Zoho login (401). ${SETUP_BROKEN}`;
  if (e instanceof ZohoCalError) return `Zoho could not refresh the setup Admin's login: ${errText(e)}`;
  if (e instanceof ConvexError && (e.data === SETUP_MISSING || e.data === SETUP_BROKEN)) return e.data as string;
  return null;
}

type Stop = { stop: "quiet" | string };

async function sendOne(ctx: ActionCtx, setupUserId: Id<"users">, folderId: string, r: Claimed, name: string): Promise<CopySent> {
  return await ctx.runAction(internal.crm.driveNode.sendCopy, { userId: setupUserId, folderId, storageId: r.storageId, name });
}

/** Sends one claimed row. Returns a Stop when the run must stop (the row is then released, not counted). */
async function copyOne(ctx: ActionCtx, d: wd.D, setupUserId: Id<"users">, r: Claimed): Promise<"ok" | Stop> {
  const settle = (outcome: { kind: "copied"; workdriveFileId: string; fileName: string } | { kind: "skipped" | "failed"; error: string } | { kind: "release" }) =>
    ctx.runMutation(internal.crm.driveCopy.settle, { id: r.id, outcome });
  const release = async (stop: "quiet" | string): Promise<Stop> => (await settle({ kind: "release" }), { stop });
  if (r.size === null) return (await settle({ kind: "skipped", error: "The file is no longer in Convex." }), "ok");
  if (r.size > wd.DRIVE_MAX_BYTES) return (await settle({ kind: "skipped", error: OVER_CAP }), "ok");

  let folder: Awaited<ReturnType<typeof ensureFolderAsSetup>>;
  try {
    folder = await ensureFolderAsSetup(ctx, r.opportunityId);
  } catch (e) {
    const stop = stopOf(e);
    if (stop) return await release(stop);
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
      const stop = stopOf(e);
      if (stop) return await release(stop);
      return (await settle({ kind: "failed", error: errText(e) }), "ok");
    }
    sent = await sendOne(ctx, setupUserId, target, r, name);
  }
  if (sent.ok) return (await settle({ kind: "copied", workdriveFileId: sent.id, fileName: name }), "ok");
  if (sent.reason === "rateLimited") return await release("quiet");
  if (sent.reason === "wait") return await release(sent.message);
  if (sent.reason === "missing") return (await settle({ kind: "skipped", error: sent.message }), "ok");
  return (await settle({ kind: "failed", error: sent.message }), "ok");
}

/** One batch. Records why it stopped (except a 429) for the panel, and clears that note when a run gets through. */
async function copyBatch(ctx: ActionCtx, startedAt: number) {
  const note = (error: string) => ctx.runMutation(internal.crm.driveCopy.noteStop, { error });
  let setup: Awaited<ReturnType<typeof setupDrive>>;
  try {
    setup = await setupDrive(ctx);
  } catch (e) {
    const stop = stopOf(e);
    if (stop === "quiet") return;
    // Not set up, must reconnect, a rotated client secret, Zoho down, the network: rows stay queued and the panel says why.
    console.error("driveCopy: the setup login could not be used", errText(e));
    await note(stop ?? `The setup Admin's Zoho login could not be used: ${errText(e)}`);
    return;
  }
  const batch: Claimed[] = await ctx.runMutation(internal.crm.driveCopy.claim, { now: Date.now() });
  let bytes = 0;
  for (let i = 0; i < batch.length; i++) {
    if (i > 0 && (Date.now() - startedAt >= RUN_LIMITS.ms || bytes >= RUN_LIMITS.bytes)) {
      // Enough for one run: the rest go back to the queue for the next tick, with no note (nothing is wrong).
      for (const r of batch.slice(i)) await ctx.runMutation(internal.crm.driveCopy.settle, { id: r.id, outcome: { kind: "release" } });
      break;
    }
    bytes += batch[i].size !== null && batch[i].size! <= wd.DRIVE_MAX_BYTES ? batch[i].size! : 0;
    let result: "ok" | Stop;
    try {
      result = await copyOne(ctx, setup.d, setup.settings.setupUserId, batch[i]);
    } catch (e) {
      // Something unexpected (the Node send crashed, a settle failed): it counts against this file, so it cannot hold the queue up for ever,
      // the rest wait for the next tick, and the panel shows it.
      console.error("driveCopy: unexpected error", errText(e));
      await ctx.runMutation(internal.crm.driveCopy.settle, { id: batch[i].id, outcome: { kind: "failed", error: errText(e) } });
      result = { stop: `Unexpected error: ${errText(e)}` };
    }
    if (result !== "ok") {
      for (const r of batch.slice(i + 1)) await ctx.runMutation(internal.crm.driveCopy.settle, { id: r.id, outcome: { kind: "release" } });
      if (result.stop !== "quiet") await note(result.stop);
      return;
    }
  }
  await note("");
}

/** Every 10 minutes (crons.ts), and once at Start and Retry. Nothing happens until an Admin starts copying. Each table is scanned on its
 *  own: one that throws is recorded on its cursor (shown on the panel) and the other tables and the copying go on. */
export const tick = internalAction({
  args: {},
  handler: async (ctx) => {
    const startedAt = Date.now();
    const state: { started: boolean; blocked: string | null } = await ctx.runQuery(internal.crm.driveCopy.copyState, {});
    if (!state.started) return null;
    for (const s of DRIVE_SOURCES) {
      try {
        await ctx.runMutation(internal.crm.driveCopy.scan, { table: s.table });
      } catch (e) {
        console.error(`driveCopy: scanning ${s.table} failed`, errText(e));
        await ctx.runMutation(internal.crm.driveCopy.scanFailed, { table: s.table, error: errText(e) });
      }
    }
    if (!state.blocked) await copyBatch(ctx, startedAt);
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
    // Each count stops at COUNT_CAP; `more` says that status has more than that (the panel shows "over 5,000" and no bar).
    const counts = { queued: 0, copied: 0, failed: 0, skipped: 0 };
    const more = { queued: false, copied: false, failed: false, skipped: false };
    for (const status of STATUSES) {
      const n = (await ctx.db.query("driveCopies").withIndex("by_status", (q) => q.eq("status", status)).take(COUNT_CAP + 1)).length;
      counts[status] = Math.min(n, COUNT_CAP);
      more[status] = n > COUNT_CAP;
    }
    const cursors = await ctx.db.query("driveScanCursors").take(100);
    const scanned = DRIVE_SOURCES.filter((src) => cursors.some((c) => c.sourceTable === src.table && c.done)).length;
    const scanErrors = cursors.filter((c) => c.lastError).map((c) => ({ table: c.sourceTable, error: c.lastError! }));
    const derived = await blockedBy(ctx, s);
    const failedRows = await ctx.db.query("driveCopies").withIndex("by_status", (q) => q.eq("status", "failed")).order("desc").take(50);
    const failed = [];
    for (const r of failedRows) {
      const p = await ctx.db.get(r.opportunityId);
      failed.push({ id: r._id, fileName: r.fileName, subfolder: r.subfolder, project: p ? `${p.code} ${p.title}` : "", opportunityId: p ? p._id : null, error: r.lastError, attempts: r.attempts, updatedAt: r.updatedAt });
    }
    return {
      ready: Boolean(s?.teamFolderId), started: s?.copyStarted === true,
      blocked: derived ?? s?.copyLastError ?? null, blockedAt: derived ? null : (s?.copyLastErrorAt ?? null),
      counts, more, sources: { scanned, total: DRIVE_SOURCES.length }, scanErrors, failed,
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

/** Puts back in the queue up to RETRY_PAGE failed files, oldest first, and schedules itself for the rest. Returns how many it requeued. */
async function requeueFailed(ctx: MutationCtx): Promise<number> {
  const rows = await ctx.db.query("driveCopies").withIndex("by_status", (q) => q.eq("status", "failed")).take(RETRY_PAGE);
  const now = Date.now();
  for (const r of rows) await ctx.db.patch(r._id, { status: "queued", attempts: 0, lastError: "", claimedUntil: undefined, updatedAt: now });
  if (rows.length === RETRY_PAGE) await ctx.scheduler.runAfter(0, internal.crm.driveCopy.retryRest, {});
  return rows.length;
}

/** Admin only. Every failed file back in the queue (in pages of RETRY_PAGE, the rest scheduled), not just the ones the panel lists. */
export const retryAll = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const n = await requeueFailed(ctx);
    const s = await settingsOf(ctx);
    if (n > 0 && s?.copyStarted) await ctx.scheduler.runAfter(0, internal.crm.driveCopy.tick, {});
    return n;
  },
});

export const retryRest = internalMutation({ args: {}, handler: async (ctx) => (await requeueFailed(ctx), null) });
