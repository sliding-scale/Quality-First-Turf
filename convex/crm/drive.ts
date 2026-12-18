import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { action, env, internalQuery, mutation, type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireModule, requireStaff } from "./lib/access";
import { ZohoError } from "./lib/zohoMail";
import * as wd from "./lib/zohoDrive";
import { driveBase, driveDownloadBase, driveWebBase } from "./lib/zohoScopes";
import { zohoTokenFor } from "./zohoAccount";
import { claimUpload } from "./lib/uploadClaim";

/* WorkDrive, browsed live through the signed-in person's own Zoho grant (design 2026-12-18 section 5). Every public action resolves the caller
   from the sign-in (never from an argument) and the WorkDrive account from their own zohoAccounts row, so WorkDrive itself decides which folders
   they can reach. The `drive` permission module is checked on the person's first business: view to look, edit to change. */

const DRIVE_OFF = "WorkDrive is turned off in My Zoho.";
const NO_ACCESS = "You do not have access to this folder in WorkDrive.";
const NO_BUSINESS = "You are not in any business yet, so WorkDrive is not available. Ask an Admin to add you to one.";
const NOT_YOURS = "That file was not uploaded by you. Upload it again.";

const needArg = v.union(v.literal("view"), v.literal("edit"));

/** The signed-in person, after the drive module check on their first business (an Admin with none listed uses the first business there is). */
/** The drive module check on the person's first business (an Admin with none listed uses the first business there is). */
export async function requireDrive(ctx: QueryCtx | MutationCtx, need: "view" | "edit") {
  const staff = await requireStaff(ctx);
  let businessId: Id<"businesses"> | undefined = staff.businessIds[0];
  if (!businessId && staff.isAdmin) businessId = (await ctx.db.query("businesses").first())?._id;
  if (!businessId) throw new ConvexError(NO_BUSINESS);
  await requireModule(ctx, businessId, "drive", need);
  return staff;
}

/** The signed-in person, after the drive module check. */
export const caller = internalQuery({
  args: { need: needArg },
  handler: async (ctx, a) => (await requireDrive(ctx, a.need)).userId,
});

type Ctx = { userId: Id<"users">; d: wd.D; account: Doc<"zohoAccounts">; web: string };

async function resolve(ctx: ActionCtx, need: "view" | "edit"): Promise<Ctx> {
  const userId: Id<"users"> = await ctx.runQuery(internal.crm.drive.caller, { need });
  const mine: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId });
  if (!mine || !mine.driveEnabled) throw new ConvexError(DRIVE_OFF);
  if (!mine.driveTeamId || !mine.drivePrivateSpaceId) throw new ConvexError("WorkDrive was not found for your Zoho account. Connect Zoho again in Settings > My Zoho.");
  const { token, account } = await zohoTokenFor(ctx, userId);
  return { userId, account, web: driveWebBase(account.accountsUrl), d: { base: driveBase(account.accountsUrl), download: driveDownloadBase(account.accountsUrl), token } };
}

/** WorkDrive's refusal becomes the one access message; its other messages are safe to show (no tokens in them). */
async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof wd.DriveAccessError) throw new ConvexError(NO_ACCESS);
    if (e instanceof ZohoError) throw new ConvexError(e.message);
    throw e;
  }
}

const folderUrl = (m: Ctx, id: string, permalink?: string) => permalink || `${m.web}/folder/${encodeURIComponent(id)}`;

const cleanName = (raw: string) => {
  const name = raw.replace(/[\u0000-\u001f\u007f\\/]/g, "_").replace(/\s+/g, " ").trim();
  if (!name) throw new ConvexError("Enter a name.");
  if (name.length > 200) throw new ConvexError("That name is too long (200 characters at most).");
  return name;
};

/** The person's My Folders. `folderId` is the private space, for uploads and new folders at the top. */
export const myRoot = action({
  args: { page: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, "view");
    const space = m.account.drivePrivateSpaceId!;
    const r = await guard(() => wd.listPrivate(m.d, space, a.page ?? 1));
    return { folderId: space, items: r.items, breadcrumbs: [] as { id: string; name: string }[], total: r.offset + r.items.length, hasMore: r.hasMore, webUrl: m.web };
  },
});

/** The team folders the person belongs to. */
export const shared = action({
  args: {},
  handler: async (ctx) => {
    const m = await resolve(ctx, "view");
    const items = await guard(() => wd.teamFoldersOf(m.d, m.account.driveTeamId!));
    return { items, total: items.length, webUrl: m.web };
  },
});

/** One page of a folder (pages of 50), the path to it (up to 5 levels, as far as WorkDrive lets the person see) and its WorkDrive link. */
export const folder = action({
  args: { folderId: v.string(), page: v.number() },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, "view");
    return await guard(async () => {
      const r = await wd.listFolder(m.d, a.folderId, a.page);
      const here = await wd.fileInfo(m.d, a.folderId);
      const breadcrumbs = [{ id: here.id, name: here.name }];
      let parent = here.parentId;
      const roots = new Set([m.account.drivePrivateSpaceId, m.account.driveTeamId]);
      for (let i = 0; i < 4 && parent && !roots.has(parent); i++) {
        try {
          const up = await wd.fileInfo(m.d, parent);
          breadcrumbs.unshift({ id: up.id, name: up.name });
          parent = up.parentId;
        } catch (e) {
          if (e instanceof ZohoError) break; // a parent they cannot open ends the path
          throw e;
        }
      }
      return { folderId: a.folderId, items: r.items, breadcrumbs, total: r.offset + r.items.length, hasMore: r.hasMore, webUrl: folderUrl(m, a.folderId, here.webUrl) };
    });
  },
});

export const newFolder = action({
  args: { folderId: v.string(), name: v.string() },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, "edit");
    const name = cleanName(a.name);
    return await guard(() => wd.createFolder(m.d, a.folderId, name));
  },
});

export const rename = action({
  args: { id: v.string(), name: v.string() },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, "edit");
    const name = cleanName(a.name);
    await guard(async () => {
      try {
        await wd.rename(m.d, a.id, name);
      } catch (e) {
        if (e instanceof wd.DriveExistsError) throw new ConvexError("Something with that name is already in this folder.");
        throw e;
      }
    });
    return null;
  },
});

/** Moves to WorkDrive's Trash, where it can be restored. */
export const trash = action({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, "edit");
    if (a.ids.length === 0) return null;
    if (a.ids.length > 50) throw new ConvexError("Move at most 50 items at a time.");
    await guard(() => wd.trash(m.d, a.ids));
    return null;
  },
});

/** A one-time address for the browser to upload a file to before it goes to WorkDrive. After the upload, call `registerUpload`. */
export const uploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireDrive(ctx, "edit");
    return await ctx.storage.generateUploadUrl();
  },
});

/** Claims an uploaded file for the caller (the same claim as mail attachments, so the hourly sweep removes abandoned ones). `upload` takes only claimed files. */
export const registerUpload = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const staff = await requireDrive(ctx, "edit");
    await claimUpload(ctx, a.storageId, staff.userId);
    return null;
  },
});

/** The stored size of the caller's own claimed upload, or null when it is not theirs (or gone). */
export const ownUpload = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const staff = await requireStaff(ctx);
    const row = await ctx.db.query("mailUploads").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).first();
    if (!row || row.userId !== staff.userId) return null;
    const meta = await ctx.db.system.get("_storage", a.storageId);
    return meta ? { size: meta.size } : null;
  },
});

async function drop(ctx: ActionCtx, storageId: Id<"_storage">) {
  try {
    await ctx.runMutation(internal.crm.mailbox.dropUpload, { storageId });
  } catch {
    /* the hourly sweep catches leftovers */
  }
}

type UploadResult = { ok: true; id: string } | { ok: false; reason: "tooLarge" | "exists"; webUrl: string };

/** Sends a file the caller uploaded to Convex on to a WorkDrive folder. Over the cap: nothing is sent and the folder's WorkDrive link comes back
 *  (the "Upload in WorkDrive" prompt). A name already there: "exists", and the file is kept so the person can choose Keep both (mode keepBoth,
 *  "name (2).ext") or cancel. Otherwise the temporary Convex file is deleted whether the send worked or failed. */
export const upload = action({
  args: { folderId: v.string(), storageId: v.id("_storage"), name: v.string(), size: v.number(), mode: v.union(v.literal("keepBoth"), v.literal("cancel")) },
  handler: async (ctx, a): Promise<UploadResult> => {
    const m = await resolve(ctx, "edit");
    const stored: { size: number } | null = await ctx.runQuery(internal.crm.drive.ownUpload, { storageId: a.storageId });
    if (!stored) throw new ConvexError(NOT_YOURS);
    let webUrl = folderUrl(m, a.folderId);
    let sent: { ok: true; id: string } | { ok: false; reason: "exists" };
    // Every way out but "exists" (kept for Keep both) drops the temporary file.
    try {
      let name = cleanName(a.name);
      try {
        webUrl = folderUrl(m, a.folderId, (await wd.fileInfo(m.d, a.folderId)).webUrl);
      } catch (e) {
        if (!(e instanceof ZohoError)) throw e; // a top-level space has no file info; the plain link still works
      }
      if (Math.max(stored.size, a.size) > wd.DRIVE_MAX_BYTES) {
        await drop(ctx, a.storageId);
        return { ok: false, reason: "tooLarge", webUrl };
      }
      const taken = await guard(() => wd.namesIn(m.d, a.folderId));
      if (taken.has(name.toLowerCase())) {
        if (a.mode === "cancel") return { ok: false, reason: "exists", webUrl };
        name = wd.keepBothName(name, taken);
      }
      sent = await ctx.runAction(internal.crm.driveNode.send, { userId: m.userId, folderId: a.folderId, storageId: a.storageId, name });
    } catch (e) {
      await drop(ctx, a.storageId);
      throw e;
    }
    if (!sent.ok) return { ok: false, reason: "exists", webUrl };
    await drop(ctx, a.storageId);
    return sent;
  },
});

/** A one-use, 60-second download link for a WorkDrive file. WorkDrive is asked first with the caller's own token, so a file they cannot reach is refused here. */
export const fileLink = action({
  args: { fileId: v.string(), inline: v.boolean() },
  handler: async (ctx, a): Promise<string> => {
    const m = await resolve(ctx, "view");
    const info = await guard(() => wd.fileInfo(m.d, a.fileId));
    if (info.kind === "folder") throw new ConvexError("That is a folder. Open it in WorkDrive to download it.");
    const token: string = await ctx.runMutation(internal.crm.zohoFileHttp.issue, { userId: m.userId, kind: "drive", ref: JSON.stringify({ fileId: info.id, name: info.name }), inline: a.inline, now: Date.now() });
    const site = (env.CONVEX_SITE_URL ?? "").replace(/\/$/, "");
    return `${site}/zoho/file?t=${token}`;
  },
});

