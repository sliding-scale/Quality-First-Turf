import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, query, type ActionCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireModule, requireProject } from "./lib/access";
import { allows, canSeeRecord, pipelineModule } from "./lib/permissions";
import { ZohoError } from "./lib/zohoMail";
import * as wd from "./lib/zohoDrive";
import { driveBase, driveDownloadBase, driveWebBase } from "./lib/zohoScopes";
import { setupDrive } from "./driveSetup";
import { zohoTokenFor } from "./zohoAccount";

/* Project folders in WorkDrive (design 2026-12-18 section 6): Launchpad Projects > <business> > "<Client name> - <Project title>", with the
   SUBFOLDERS inside. A folder is made the first time someone opens the project in WorkDrive or on its Files tab, with that person's own Zoho
   login (so WorkDrive's history shows them), or by the copy job with the setup Admin's (ensureAsSetup). Access follows the project
   (requireProject: pipeline module, and "assigned records only"); once `ensure` hands back the folder id, the folder is browsed with the
   generic drive.* actions, where WorkDrive's own membership applies (Ruling R12). */

const PAGE = 25;
/** How many of a business's projects the Projects list reads at most to fill a page (the boards read 2,000 too). */
const MAX_SCAN = 2000;
const NOT_SET_UP = "Launchpad Projects is not set up in WorkDrive yet. An Admin sets it up here or on the WorkDrive page.";
const NOT_MEMBER = "You are not in Launchpad Projects in WorkDrive yet. Ask an Admin to add you.";
const NO_DRIVE = "Your role does not include WorkDrive. Ask an Admin.";
/** Ruling R18 (temporary, pending the user's choice between sharing per project and team-wide): people limited to their assigned records
 *  are not members of Launchpad Projects, so they are told so instead of being sent to a folder WorkDrive will not open for them. */
export const NOT_SHARED = "Project folders in WorkDrive are not shared with you. Ask an Admin.";

const safe = (s: string) => s.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();

/** "<Client name> - <Project title>", cleaned for WorkDrive and kept under 180 characters so a " (xxxxx)" still fits. */
export function folderNameOf(clientName: string, title: string): string {
  const parts = [safe(clientName), safe(title)].filter(Boolean);
  return (parts.join(" - ") || "Project").slice(0, 180).trim();
}

type Info = { opportunityId: Id<"opportunities">; businessId: Id<"businesses">; businessName: string; clientName: string; title: string };
type Folder = { folderId: string; webUrl: string; subfolders: { name: string; folderId: string }[] };

export type EnsureResult =
  | { folderId: string; webUrl: string }
  | { notConnected: true; why: string }
  | { notSetUp: true; why: string; canSetUp: boolean }
  | { unavailable: true; why: string };

async function infoOf(ctx: QueryCtx, p: Doc<"opportunities">): Promise<Info> {
  const client = await ctx.db.get(p.clientId);
  const business = await ctx.db.get(p.businessId);
  return { opportunityId: p._id, businessId: p.businessId, businessName: business?.name ?? "", clientName: client?.name ?? "", title: p.title };
}

async function rowOf(ctx: QueryCtx, opportunityId: Id<"opportunities">) {
  return await ctx.db.query("projectDriveFolders").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).unique();
}

const folderOf = (r: Doc<"projectDriveFolders"> | null): Folder | null => (r ? { folderId: r.folderId, webUrl: r.webUrl, subfolders: r.subfolders } : null);

// ---------------------------------------------------------------------------------------------------------------------------------
// Backend-only reads and writes
// ---------------------------------------------------------------------------------------------------------------------------------

/** The signed-in caller, after requireProject(view), with what making the folder needs and the folder if it is already there. */
export const callerProject = internalQuery({
  args: { opportunityId: v.id("opportunities") },
  handler: async (ctx, a) => {
    const p = await ctx.db.get(a.opportunityId);
    if (!p) throw new ConvexError("That project no longer exists.");
    const staff = await requireProject(ctx, p, pipelineModule(p.pipeline), "view");
    return {
      userId: staff.userId,
      isAdmin: staff.isAdmin,
      assignedOnly: staff.assignedOnly,
      drive: allows(staff.levels.drive, "view"),
      info: await infoOf(ctx, p),
      folder: folderOf(await rowOf(ctx, p._id)),
    };
  },
});

/** The same without a caller, for the copy job. Null when the project is gone. */
export const projectInfo = internalQuery({
  args: { opportunityId: v.id("opportunities") },
  handler: async (ctx, a) => {
    const p = await ctx.db.get(a.opportunityId);
    if (!p) return null;
    return { info: await infoOf(ctx, p), folder: folderOf(await rowOf(ctx, p._id)) };
  },
});

/** Records the project's folder. The first row wins: if someone else recorded one in the meantime, theirs comes back and this folder is left over. */
export const record = internalMutation({
  args: { opportunityId: v.id("opportunities"), businessId: v.id("businesses"), folderId: v.string(), webUrl: v.string(), now: v.number() },
  handler: async (ctx, a): Promise<Folder> => {
    const have = await rowOf(ctx, a.opportunityId);
    if (have) return folderOf(have)!;
    await ctx.db.insert("projectDriveFolders", { opportunityId: a.opportunityId, businessId: a.businessId, folderId: a.folderId, webUrl: a.webUrl, subfolders: [], createdAt: a.now });
    return { folderId: a.folderId, webUrl: a.webUrl, subfolders: [] };
  },
});

/** Adds subfolders to the project's row (by name; one already recorded is kept). */
export const saveSubfolders = internalMutation({
  args: { opportunityId: v.id("opportunities"), subfolders: v.array(v.object({ name: v.string(), folderId: v.string() })) },
  handler: async (ctx, a) => {
    const row = await rowOf(ctx, a.opportunityId);
    if (!row) return null;
    const have = new Set(row.subfolders.map((s) => s.name));
    const add = a.subfolders.filter((s) => !have.has(s.name));
    if (add.length) await ctx.db.patch(row._id, { subfolders: [...row.subfolders, ...add] });
    return null;
  },
});

/** Records a business folder made after setup (Ruling R15). The first one recorded wins, as for project folders. */
export const recordBusinessFolder = internalMutation({
  args: { businessId: v.id("businesses"), folderId: v.string() },
  handler: async (ctx, a): Promise<string | null> => {
    const s = await ctx.db.query("driveSettings").withIndex("by_singleton", (q) => q.eq("singleton", "default")).unique();
    if (!s) return null;
    const have = s.businessFolders.find((b) => b.businessId === a.businessId);
    if (have) return have.folderId;
    await ctx.db.patch(s._id, { businessFolders: [...s.businessFolders, { businessId: a.businessId, folderId: a.folderId }] });
    return a.folderId;
  },
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Making the folder
// ---------------------------------------------------------------------------------------------------------------------------------

/** The business's folder in Launchpad Projects. One that is missing (a business added after setup) is made with the setup Admin's
 *  connection, since the team folder belongs to that setup; a folder of the same name already there is used. */
async function businessFolder(ctx: ActionCtx, settings: Doc<"driveSettings">, info: Info): Promise<string> {
  const have = settings.businessFolders.find((b) => b.businessId === info.businessId);
  if (have) return have.folderId;
  const { d } = await setupDrive(ctx);
  const name = safe(info.businessName) || "Business";
  const same = (await wd.listFolder(d, settings.teamFolderId, 1)).items.find((i) => i.kind === "folder" && i.name.toLowerCase() === name.toLowerCase());
  const folderId = same?.id ?? (await wd.createFolder(d, settings.teamFolderId, name)).id;
  return (await ctx.runMutation(internal.crm.projectDrive.recordBusinessFolder, { businessId: info.businessId, folderId })) ?? folderId;
}

/** Makes any SUBFOLDERS the project folder is missing (one already there by name is used) and records them. */
async function fillSubfolders(ctx: ActionCtx, d: wd.D, opportunityId: Id<"opportunities">, folder: Folder): Promise<Folder> {
  const missing = wd.SUBFOLDERS.filter((n) => !folder.subfolders.some((s) => s.name === n));
  if (missing.length === 0) return folder;
  const there = (await wd.listFolder(d, folder.folderId, 1)).items.filter((i) => i.kind === "folder");
  const made: { name: string; folderId: string }[] = [];
  try {
    for (const name of missing) {
      const same = there.find((i) => i.name.toLowerCase() === name.toLowerCase());
      made.push({ name, folderId: same?.id ?? (await wd.createFolder(d, folder.folderId, name)).id });
    }
  } finally {
    // What was made is kept even if a later one failed, so the next try does not make it again.
    if (made.length) await ctx.runMutation(internal.crm.projectDrive.saveSubfolders, { opportunityId, subfolders: made });
  }
  return { ...folder, subfolders: [...folder.subfolders, ...made] };
}

/** Makes "<Client name> - <Project title>" in the business folder and records it. On a name clash the project's last 5 id characters are added,
 *  unless the clash is this project's own folder, just made by someone else (then theirs is used). */
async function makeFolder(ctx: ActionCtx, d: wd.D, web: string, settings: Doc<"driveSettings">, info: Info, current: () => Promise<Folder | null>): Promise<Folder> {
  const parent = await businessFolder(ctx, settings, info);
  const base = folderNameOf(info.clientName, info.title);
  const withId = `${base} (${info.opportunityId.slice(-5)})`;
  const taken = await wd.namesIn(d, parent);
  let name = base;
  if (taken.has(base.toLowerCase())) {
    const theirs = await current();
    if (theirs) return theirs;
    name = taken.has(withId.toLowerCase()) ? wd.keepBothName(withId, taken) : withId;
  }
  let made: wd.DriveItem;
  try {
    made = await wd.createFolder(d, parent, name);
  } catch (e) {
    // The name was taken between the check and the create: once more with the project's id on it.
    if (!(e instanceof wd.DriveExistsError) || name !== base) throw e;
    made = await wd.createFolder(d, parent, withId);
  }
  const webUrl = made.webUrl || `${web}/folder/${encodeURIComponent(made.id)}`;
  // If someone else recorded a folder for this project meanwhile, theirs comes back and this one is left over in WorkDrive.
  return await ctx.runMutation(internal.crm.projectDrive.record, { opportunityId: info.opportunityId, businessId: info.businessId, folderId: made.id, webUrl, now: Date.now() });
}

/** The project's folder, made with `d` (the caller's own login, or the setup Admin's for the copy job) if it is not there yet. */
async function ensureWith(ctx: ActionCtx, d: wd.D, web: string, settings: Doc<"driveSettings">, info: Info, opts: { strict: boolean }): Promise<Folder> {
  const current = async () => (await ctx.runQuery(internal.crm.projectDrive.projectInfo, { opportunityId: info.opportunityId }))?.folder ?? null;
  const folder = (await current()) ?? (await makeFolder(ctx, d, web, settings, info, current));
  try {
    return await fillSubfolders(ctx, d, info.opportunityId, folder);
  } catch (e) {
    // The folder itself is there and usable; the missing subfolders are made the next time it is opened.
    if (opts.strict || !(e instanceof ZohoError)) throw e;
    return folder;
  }
}

async function settingsDoc(ctx: ActionCtx): Promise<Doc<"driveSettings"> | null> {
  return await ctx.runQuery(internal.crm.driveSetup.settingsDoc, {});
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------------------------------------------------------------

/** The project's WorkDrive folder for the signed-in person, made with their own Zoho login the first time. Not connected, not set up, or not
 *  let in by WorkDrive: a calm state with the reason (Review Focus 5), never an error. */
export const ensure = action({
  args: { opportunityId: v.id("opportunities") },
  handler: async (ctx, a): Promise<EnsureResult> => {
    const me: { userId: Id<"users">; isAdmin: boolean; assignedOnly: boolean; drive: boolean; info: Info; folder: Folder | null } = await ctx.runQuery(
      internal.crm.projectDrive.callerProject,
      a,
    );
    if (!me.drive) return { unavailable: true, why: NO_DRIVE };
    if (me.assignedOnly) return { unavailable: true, why: NOT_SHARED };
    const account: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId: me.userId });
    if (!account) return { notConnected: true, why: "Connect your Zoho account in My Zoho to see this project's WorkDrive folder here." };
    if (account.status !== "connected") return { notConnected: true, why: "Zoho no longer accepts your connection. Reconnect in My Zoho." };
    if (!account.driveEnabled) return { notConnected: true, why: "WorkDrive is turned off in My Zoho. Turn it on to see this project's folder." };
    if (!account.driveTeamId) return { notConnected: true, why: "WorkDrive was not found for your Zoho account. Connect again in My Zoho." };
    if (me.folder && me.folder.subfolders.length >= wd.SUBFOLDERS.length) return { folderId: me.folder.folderId, webUrl: me.folder.webUrl };

    const settings = await settingsDoc(ctx);
    if (!settings || !settings.teamFolderId) return { notSetUp: true, why: NOT_SET_UP, canSetUp: me.isAdmin };
    let got: Awaited<ReturnType<typeof zohoTokenFor>>;
    try {
      got = await zohoTokenFor(ctx, me.userId);
    } catch (e) {
      if (e instanceof ConvexError) return { notConnected: true, why: "Zoho no longer accepts your connection. Reconnect in My Zoho." };
      throw e;
    }
    const d: wd.D = { base: driveBase(got.account.accountsUrl), download: driveDownloadBase(got.account.accountsUrl), token: got.token };
    try {
      const f = await ensureWith(ctx, d, driveWebBase(got.account.accountsUrl), settings, me.info, { strict: false });
      return { folderId: f.folderId, webUrl: f.webUrl };
    } catch (e) {
      if (e instanceof wd.DriveAccessError) return { unavailable: true, why: NOT_MEMBER };
      if (e instanceof ConvexError) return { unavailable: true, why: typeof e.data === "string" ? e.data : "WorkDrive is not available right now." };
      if (e instanceof ZohoError) throw new ConvexError(e.message);
      throw e;
    }
  },
});

/** The same for the copy job (Task 10), with the setup Admin's connection and nobody signed in. Throws when Launchpad Projects is not set up,
 *  the setup Admin must reconnect, or the project is gone. Returns the subfolders as well. */
export const ensureAsSetup = internalAction({
  args: { opportunityId: v.id("opportunities") },
  handler: async (ctx, a): Promise<Folder> => {
    const f = await ensureFolderAsSetup(ctx, a.opportunityId);
    if (!f) throw new ConvexError("That project no longer exists.");
    return f;
  },
});

/** The body of ensureAsSetup, for the copy job's own action (crm/driveCopy.ts), so Zoho's errors keep their kind (a 429 stays a
 *  ZohoRateLimitError). Null when the project is gone; throws as ensureAsSetup does otherwise. */
export async function ensureFolderAsSetup(ctx: ActionCtx, opportunityId: Id<"opportunities">): Promise<Folder | null> {
  const p: { info: Info; folder: Folder | null } | null = await ctx.runQuery(internal.crm.projectDrive.projectInfo, { opportunityId });
  if (!p) return null;
  if (p.folder && p.folder.subfolders.length >= wd.SUBFOLDERS.length) return p.folder;
  const { d, settings } = await setupDrive(ctx);
  const admin: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId: settings.setupUserId });
  const web = admin ? driveWebBase(admin.accountsUrl) : "";
  return await ensureWith(ctx, d, web, settings, p.info, { strict: true });
}

/** One page (25) of the business's projects the caller can see under the project rules (its pipeline's module and "assigned records only"),
 *  newest first, or matching `search` (client name, title, code...), each with its WorkDrive folder if it has one yet. Previous / Next paging. */
export const list = query({
  args: { businessId: v.id("businesses"), search: v.string(), page: v.number() },
  handler: async (ctx, a) => {
    const staff = await requireModule(ctx, a.businessId, "drive", "view");
    const visible = (p: Doc<"opportunities">) =>
      p.businessId === a.businessId && allows(staff.levels[pipelineModule(p.pipeline)], "view") && canSeeRecord({ assignedOnly: staff.assignedOnly, userId: staff.userId }, p);
    const page = Math.max(1, Math.floor(a.page) || 1);
    const want = page * PAGE + 1;
    const text = a.search.trim();
    const hits: Doc<"opportunities">[] = [];
    // Read until the page and one more are found (that one tells whether there is a next page).
    if (text) {
      const found = await ctx.db.query("opportunities").withSearchIndex("search_text", (q) => q.search("searchText", text).eq("businessId", a.businessId)).take(256);
      for (const p of found) {
        if (visible(p)) hits.push(p);
        if (hits.length >= want) break;
      }
    } else {
      let read = 0;
      for await (const p of ctx.db.query("opportunities").withIndex("by_business_and_requestedAt", (q) => q.eq("businessId", a.businessId)).order("desc")) {
        if (++read > MAX_SCAN) break;
        if (visible(p)) hits.push(p);
        if (hits.length >= want) break;
      }
    }
    const shown = hits.slice((page - 1) * PAGE, page * PAGE);
    const rows = [];
    for (const p of shown) {
      const folder = await rowOf(ctx, p._id);
      rows.push({
        id: p._id, code: p.code, title: p.title, clientName: (await ctx.db.get(p.clientId))?.name ?? "", pipeline: p.pipeline, stage: p.stage,
        folder: folder ? { webUrl: folder.webUrl, createdAt: folder.createdAt } : null,
      });
    }
    return { rows, page, pageSize: PAGE, hasMore: hits.length > page * PAGE };
  },
});
