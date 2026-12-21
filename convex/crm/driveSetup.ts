import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, query, type ActionCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireAdmin } from "./lib/access";
import { assignedOnlyOf } from "./lib/permissions";
import { ZohoError } from "./lib/zohoMail";
import * as wd from "./lib/zohoDrive";
import { driveBase, driveDownloadBase } from "./lib/zohoScopes";
import { requireDrive } from "./drive";
import { zohoTokenFor } from "./zohoAccount";

/* The shared WorkDrive team folder "Launchpad Projects" (design 2026-12-18 section 6): one subfolder per business, project folders inside
   (Task 9). An Admin sets it up once with their own Zoho connection; that Admin's connection is then used only to add people to it, to make
   folders in it and for the background copy job. When a person connects Zoho they are added as an Editor. If that fails, My Zoho shows
   ADD_FAIL on their row and the error on the settings row, and it is tried again when the setup Admin reconnects. */

export const TEAM_FOLDER_NAME = "Launchpad Projects";
export const ADD_FAIL = "Ask an Admin to add you to Launchpad Projects in WorkDrive.";
export const SETUP_BROKEN = "The Zoho connection of the Admin who set up Launchpad Projects must be connected again in Settings > My Zoho.";
export const NOT_SET_UP = "Launchpad Projects is not set up in WorkDrive yet. Ask an Admin to set it up.";

const clip = (e: unknown) => (e instanceof Error ? e.message : "failed").replace(/Zoho-oauthtoken\s+\S+/gi, "[removed]").slice(0, 200);

async function settingsOf(ctx: QueryCtx) {
  return await ctx.db.query("driveSettings").withIndex("by_singleton", (q) => q.eq("singleton", "default")).unique();
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Backend-only reads and writes
// ---------------------------------------------------------------------------------------------------------------------------------

export const settingsDoc = internalQuery({ args: {}, handler: async (ctx) => await settingsOf(ctx) });

/** The signed-in Admin. */
export const adminCaller = internalQuery({ args: {}, handler: async (ctx) => (await requireAdmin(ctx)).userId });

/** Takes the setup for this Admin when nobody has started it, so two Admins clicking at once make one team folder.
 *  A setup that failed before the team folder existed (teamFolderId "" with an error) can be taken again. */
export const claim = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, a): Promise<Doc<"driveSettings">> => {
    const s = await settingsOf(ctx);
    if (!s) {
      const id = await ctx.db.insert("driveSettings", { singleton: "default", teamFolderId: "", businessFolders: [], setupUserId: a.userId, lastError: "" });
      return (await ctx.db.get(id))!;
    }
    if (s.teamFolderId) {
      // Another Admin takes over when the setup Admin's Zoho connection is gone (disconnected or left) or needs reconnecting, so setUp,
      // adding members, new business folders and the copy job do not stop for good. The team folder is kept. In WorkDrive the new Admin
      // must already be an admin of the team folder (on the Zoho check list).
      if (s.setupUserId === a.userId) return s;
      const current = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", s.setupUserId)).unique();
      if (current && current.status === "connected") return s;
      const mine = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", a.userId)).unique();
      if (!mine || mine.status !== "connected") return s;
      await ctx.db.patch(s._id, { setupUserId: a.userId, lastError: "" });
      return (await ctx.db.get(s._id))!;
    }
    if (s.setupUserId !== a.userId && !s.lastError) throw new ConvexError("Another Admin is setting up Launchpad Projects. Try again in a minute.");
    await ctx.db.patch(s._id, { setupUserId: a.userId, lastError: "" });
    return (await ctx.db.get(s._id))!;
  },
});

export const saveTeamFolder = internalMutation({
  args: { teamFolderId: v.string() },
  handler: async (ctx, a) => {
    const s = await settingsOf(ctx);
    if (s) await ctx.db.patch(s._id, { teamFolderId: a.teamFolderId, lastError: "" });
    return null;
  },
});

export const saveBusinessFolder = internalMutation({
  args: { businessId: v.id("businesses"), folderId: v.string() },
  handler: async (ctx, a) => {
    const s = await settingsOf(ctx);
    if (!s) return null;
    const rest = s.businessFolders.filter((b) => b.businessId !== a.businessId);
    await ctx.db.patch(s._id, { businessFolders: [...rest, { businessId: a.businessId, folderId: a.folderId }] });
    return null;
  },
});

export const setSetupError = internalMutation({
  args: { error: v.string() },
  handler: async (ctx, a) => {
    const s = await settingsOf(ctx);
    if (s) await ctx.db.patch(s._id, { lastError: a.error.slice(0, 300) });
    return null;
  },
});

export const businessList = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("businesses").take(20)).map((b) => ({ id: b._id, name: b.name })),
});

/** Ruling R18 (temporary, pending the user's choice between sharing project folders per project and team-wide): people limited to the
 *  records assigned to them (Installers by default, the same switch requireProject uses) are not added to Launchpad Projects, because
 *  membership opens every project folder of every business. If an Admin changes someone's permissions later, nothing is added or removed
 *  automatically: setUp adds the newly unrestricted, and a removal is done by hand in WorkDrive. */
function limitedToAssigned(user: Doc<"users">): boolean {
  return assignedOnlyOf(user.roles, user.assignedOnly);
}

/** What addMember needs about a person: their connection, the address WorkDrive knows them by (their Zoho mailbox, else their CRM email),
 *  and whether they are limited to assigned records (R18: not added). */
export const memberInfo = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, a) => {
    const account = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", a.userId)).unique();
    const user = await ctx.db.get(a.userId);
    if (!account || !user) return null;
    const mailbox = account.mailAccounts.find((m) => m.primary)?.address ?? account.mailAccounts[0]?.address;
    return { status: account.status, email: (mailbox || user.email).trim(), assignedOnly: limitedToAssigned(user) };
  },
});

/** Connected people who may be members (R18), from these Zoho rows. */
async function mayJoin(ctx: QueryCtx, rows: Doc<"zohoAccounts">[]): Promise<Id<"users">[]> {
  const out: Id<"users">[] = [];
  for (const z of rows) {
    const user = await ctx.db.get(z.userId);
    if (user && !limitedToAssigned(user)) out.push(z.userId);
  }
  return out;
}

/** Puts ADD_FAIL on the person's My Zoho note (kept beside any other note) or takes it off again. */
export const setMemberError = internalMutation({
  args: { userId: v.id("users"), failed: v.boolean() },
  handler: async (ctx, a) => {
    const z = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", a.userId)).unique();
    if (!z) return null;
    const other = z.lastError.replace(ADD_FAIL, "").replace(/\s+/g, " ").trim();
    const next = a.failed ? (other ? `${other} ${ADD_FAIL}` : ADD_FAIL) : other;
    if (next !== z.lastError) await ctx.db.patch(z._id, { lastError: next });
    return null;
  },
});

/** Connected people still waiting to be added (their note carries ADD_FAIL). The team is small; 500 rows covers it. */
export const waitingMembers = internalQuery({
  args: {},
  handler: async (ctx) => await mayJoin(ctx, (await ctx.db.query("zohoAccounts").take(500)).filter((z) => z.status === "connected" && z.lastError.includes(ADD_FAIL))),
});

/** Connected people setUp adds, leaving out those limited to assigned records (R18). */
export const connectedPeople = internalQuery({
  args: {},
  handler: async (ctx) => await mayJoin(ctx, (await ctx.db.query("zohoAccounts").take(500)).filter((z) => z.status === "connected")),
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The setup Admin's connection
// ---------------------------------------------------------------------------------------------------------------------------------

/** The setup Admin's WorkDrive handle and the settings row. Throws NOT_SET_UP before setup, and the reconnect message when their grant is gone. */
export async function setupDrive(ctx: ActionCtx): Promise<{ d: wd.D; settings: Doc<"driveSettings"> }> {
  const settings: Doc<"driveSettings"> | null = await ctx.runQuery(internal.crm.driveSetup.settingsDoc, {});
  if (!settings || !settings.teamFolderId) throw new ConvexError(NOT_SET_UP);
  let got: Awaited<ReturnType<typeof zohoTokenFor>>;
  try {
    got = await zohoTokenFor(ctx, settings.setupUserId);
  } catch (e) {
    if (e instanceof ConvexError) throw new ConvexError(SETUP_BROKEN);
    throw e;
  }
  const { token, account } = got;
  return { settings, d: { base: driveBase(account.accountsUrl), download: driveDownloadBase(account.accountsUrl), token } };
}

/** The setup Admin's access token (for the copy job and project folders made with nobody present). Backend only. */
export async function setupToken(ctx: ActionCtx): Promise<string> {
  return (await setupDrive(ctx)).d.token;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------------------------------------------------------------

/** Whether Launchpad Projects is set up, its business folders, who set it up and the last error. No tokens. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireDrive(ctx, "view");
    const s = await settingsOf(ctx);
    if (!s) return { ready: false, teamFolderId: null, businessFolders: [], setupBy: null, lastError: "" };
    const by = await ctx.db.get(s.setupUserId);
    const businessFolders = [];
    for (const b of s.businessFolders) businessFolders.push({ businessId: b.businessId, name: (await ctx.db.get(b.businessId))?.name ?? "", folderId: b.folderId });
    return { ready: Boolean(s.teamFolderId), teamFolderId: s.teamFolderId || null, businessFolders, setupBy: by?.name ?? null, lastError: s.lastError };
  },
});

/** Admin only. Makes the team folder with the caller's own Zoho connection (the first time), a folder per business that has none yet, and
 *  adds every connected person. Running it again makes nothing new: existing folders are kept and found by name. */
export const setUp = action({
  args: {},
  handler: async (ctx): Promise<{ teamFolderId: string; created: number }> => {
    const userId: Id<"users"> = await ctx.runQuery(internal.crm.driveSetup.adminCaller, {});
    const claimed: Doc<"driveSettings"> = await ctx.runMutation(internal.crm.driveSetup.claim, { userId });
    let created = 0;
    try {
      let d: wd.D;
      let teamFolderId = claimed.teamFolderId;
      if (!teamFolderId) {
        const mine: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId });
        if (!mine) throw new ConvexError("Connect Zoho in Settings > My Zoho first.");
        if (!mine.driveTeamId) throw new ConvexError("WorkDrive was not found for your Zoho account. Connect Zoho again in Settings > My Zoho.");
        const { token, account } = await zohoTokenFor(ctx, userId);
        d = { base: driveBase(account.accountsUrl), download: driveDownloadBase(account.accountsUrl), token };
        const teamId = mine.driveTeamId;
        // A team folder of that name left by an earlier run that stopped before saving is used again.
        const found = (await wd.teamFoldersOf(d, teamId)).find((f) => f.name.toLowerCase() === TEAM_FOLDER_NAME.toLowerCase());
        teamFolderId = found?.id ?? (await wd.createTeamFolder(d, teamId, TEAM_FOLDER_NAME));
        if (!found) created += 1;
        await ctx.runMutation(internal.crm.driveSetup.saveTeamFolder, { teamFolderId });
      } else {
        d = (await setupDrive(ctx)).d;
      }
      const settings: Doc<"driveSettings"> | null = await ctx.runQuery(internal.crm.driveSetup.settingsDoc, {});
      const have = new Set((settings?.businessFolders ?? []).map((b) => b.businessId));
      const businesses: { id: Id<"businesses">; name: string }[] = await ctx.runQuery(internal.crm.driveSetup.businessList, {});
      const missing = businesses.filter((b) => !have.has(b.id));
      if (missing.length > 0) {
        const existing = (await wd.listFolder(d, teamFolderId, 1)).items.filter((i) => i.kind === "folder");
        for (const b of missing) {
          const name = b.name.replace(/[\u0000-\u001f\u007f\\/]/g, "_").trim() || "Business";
          const same = existing.find((i) => i.name.toLowerCase() === name.toLowerCase());
          const folderId = same?.id ?? (await wd.createFolder(d, teamFolderId, name)).id;
          if (!same) created += 1;
          await ctx.runMutation(internal.crm.driveSetup.saveBusinessFolder, { businessId: b.id, folderId });
        }
      }
      await ctx.runMutation(internal.crm.driveSetup.setSetupError, { error: "" });
      const people: Id<"users">[] = await ctx.runQuery(internal.crm.driveSetup.connectedPeople, {});
      for (const p of people) await ctx.scheduler.runAfter(0, internal.crm.driveSetup.addMember, { userId: p });
      return { teamFolderId, created };
    } catch (e) {
      await ctx.runMutation(internal.crm.driveSetup.setSetupError, { error: `Setup: ${clip(e)}` });
      if (e instanceof ConvexError) throw e;
      if (e instanceof ZohoError) throw new ConvexError(e.message);
      throw e;
    }
  },
});

/** Adds one connected person to Launchpad Projects as an Editor, with the setup Admin's connection. Scheduled after every Zoho connect.
 *  When the person is the setup Admin (they just reconnected), everyone still waiting is tried again. */
export const addMember = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, a) => {
    const settings: Doc<"driveSettings"> | null = await ctx.runQuery(internal.crm.driveSetup.settingsDoc, {});
    if (!settings || !settings.teamFolderId) return null; // setUp adds everyone once it runs
    if (a.userId === settings.setupUserId) {
      // They own the team folder already. Their reconnect is the moment to retry the people who failed while it was broken.
      await ctx.runMutation(internal.crm.driveSetup.setMemberError, { userId: a.userId, failed: false });
      const waiting: Id<"users">[] = await ctx.runQuery(internal.crm.driveSetup.waitingMembers, {});
      for (const u of waiting) if (u !== a.userId) await ctx.scheduler.runAfter(0, internal.crm.driveSetup.addMember, { userId: u });
      return null;
    }
    const who: { status: "connected" | "needsReconnect"; email: string; assignedOnly: boolean } | null = await ctx.runQuery(internal.crm.driveSetup.memberInfo, {
      userId: a.userId,
    });
    if (!who || who.status !== "connected") return null;
    if (who.assignedOnly) {
      // R18: not a member. No error on their row; project folders tell them they are not shared with them (projectDrive.NOT_SHARED).
      await ctx.runMutation(internal.crm.driveSetup.setMemberError, { userId: a.userId, failed: false });
      return null;
    }
    try {
      if (!who.email) throw new ConvexError("No email address to add.");
      const { d } = await setupDrive(ctx);
      await wd.addTeamFolderMember(d, settings.teamFolderId, who.email, wd.DRIVE_EDITOR_ROLE);
      await ctx.runMutation(internal.crm.driveSetup.setMemberError, { userId: a.userId, failed: false });
    } catch (e) {
      await ctx.runMutation(internal.crm.driveSetup.setMemberError, { userId: a.userId, failed: true });
      await ctx.runMutation(internal.crm.driveSetup.setSetupError, { error: `Adding ${who.email}: ${clip(e)}` });
    }
    return null;
  },
});
