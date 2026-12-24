import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { action, env, internalMutation, internalQuery, mutation, type ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireStaff } from "./lib/access";
import { ZohoError, addressesOnClient, extractAddresses, sanitizeEmailHtml } from "./lib/zohoMail";
import * as api from "./lib/zohoMailApi";
import { mailBase } from "./lib/zohoScopes";
import { zohoTokenFor } from "./zohoAccount";
import { claimUpload } from "./lib/uploadClaim";

/* The live mailbox: the signed-in person's own Zoho mail, read and sent through their own grant. Every public action resolves the caller from
   the sign-in (never from an argument), and the mailbox from their own zohoAccounts row. */

export const PAGE = 25;
const NOT_YOURS = "That mailbox is not yours.";
const MAIL_OFF = "Mail is turned off in My Zoho.";

export const caller = internalQuery({ args: {}, handler: async (ctx) => (await requireStaff(ctx)).userId });

/** Which of these addresses are saved on a client the caller's businesses can see (the same address matching as D-064). */
export const clientsForAddresses = internalQuery({
  args: { addresses: v.array(v.string()) },
  handler: async (ctx, a) => {
    const staff = await requireStaff(ctx);
    const want = new Set(a.addresses.map((x) => x.toLowerCase()));
    const found: Record<string, Id<"clients">> = {};
    if (want.size === 0) return found;
    for await (const client of ctx.db.query("clients")) {
      if (!staff.isAdmin && !staff.businessIds.includes(client.businessId)) continue;
      for (const address of addressesOnClient(client)) if (want.has(address) && !found[address]) found[address] = client._id;
    }
    return found;
  },
});

type Ctx = { userId: Id<"users">; z: api.Z; account: Doc<"zohoAccounts">; address: string };

async function resolve(ctx: ActionCtx, accountId?: string): Promise<Ctx> {
  const userId: Id<"users"> = await ctx.runQuery(internal.crm.mailbox.caller, {});
  const mine: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId });
  if (!mine) throw new ConvexError("Connect Zoho in Settings > My Zoho.");
  if (!mine.mailEnabled) throw new ConvexError(MAIL_OFF);
  const box = accountId ? mine.mailAccounts.find((m) => m.accountId === accountId) : (mine.mailAccounts.find((m) => m.primary) ?? mine.mailAccounts[0]);
  if (!box) throw new ConvexError(accountId ? NOT_YOURS : "No mailbox was found for your Zoho account.");
  const { token, account } = await zohoTokenFor(ctx, userId);
  return { userId, account, address: box.address, z: { base: mailBase(account.accountsUrl), token, accountId: box.accountId } };
}

/** Zoho's own messages are safe to show (no tokens in them); anything unexpected is hidden. */
async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ZohoError) throw new ConvexError(e.message);
    throw e;
  }
}

const accountArg = { accountId: v.optional(v.string()) };

export const folders = action({
  args: { ...accountArg },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    return await guard(() => api.listFolders(m.z));
  },
});

/** A folder's messages, or with `view` one of Zoho's views across folders (Unread, All messages, Flagged; D-252), when folderId is ignored. */
/** The mailbox's own addresses, the primary first and then its aliases, read live from Zoho: one tab each on Messages > Email (user,
 *  2026-12-23: a separate inbox for each alias). */
export const addresses = action({
  args: { ...accountArg },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    const found = await guard(() => api.mailboxAddresses(m.z));
    const primary = m.address.toLowerCase();
    return [primary, ...found.filter((x) => x !== primary)];
  },
});

/** One address, checked: an alias tab's address goes into a Zoho search, so only a plain address is accepted. */
function oneAddress(raw: string): string {
  const found = extractAddresses(raw);
  if (found.length !== 1 || found[0] !== raw.trim().toLowerCase()) throw new ConvexError("That is not an email address.");
  return found[0];
}

/** A folder's messages, or with `view` one of Zoho's views across folders (Unread, All messages, Flagged; D-252), when folderId is ignored.
 *  With `alias`: the mail sent to that one address of the mailbox, across folders (an alias tab), when folderId and view are ignored. */
export const list = action({
  args: {
    ...accountArg, folderId: v.string(), page: v.number(), view: v.optional(v.union(v.literal("unread"), v.literal("all"), v.literal("flagged"))),
    alias: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    const start = (Math.max(1, Math.floor(a.page)) - 1) * PAGE + 1;
    const view = a.view;
    const alias = a.alias !== undefined ? oneAddress(a.alias) : null;
    const r = await guard(() => (alias ? api.listSentTo(m.z, alias, start, PAGE) : view ? api.listView(m.z, view, start, PAGE) : api.listMessages(m.z, a.folderId, start, PAGE)));
    return { messages: r.messages, total: start - 1 + r.messages.length, hasMore: r.total >= PAGE };
  },
});

export const search = action({
  args: { ...accountArg, query: v.string(), page: v.number(), alias: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    const q = a.query.trim().slice(0, 200);
    if (!q) return { messages: [], total: 0, hasMore: false };
    const start = (Math.max(1, Math.floor(a.page)) - 1) * PAGE + 1;
    const alias = a.alias !== undefined ? oneAddress(a.alias) : null;
    const r = await guard(() => (alias ? api.listSentTo(m.z, alias, start, PAGE, q) : api.searchMessages(m.z, q, start, PAGE)));
    return { messages: r.messages, total: start - 1 + r.messages.length, hasMore: r.total >= PAGE };
  },
});

/** `showImages`: the person pressed Show images, so plain https images are kept. The body is sanitized either way. */
export const thread = action({
  args: { ...accountArg, folderId: v.string(), messageId: v.string(), showImages: v.optional(v.boolean()) },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    return await guard(async () => {
      const opened = (await api.getDetails(m.z, a.folderId, a.messageId))[0];
      let listed = opened ? [opened] : [];
      if (opened && opened.threadId !== opened.messageId) {
        try {
          const all = await api.getThread(m.z, a.folderId, opened.threadId);
          if (all.some((x) => x.messageId === opened.messageId)) listed = all;
        } catch (e) {
          if (!(e instanceof ZohoError)) throw e; // the single message still shows
        }
      }
      listed = listed.sort((x, y) => x.receivedAt - y.receivedAt).slice(-20);
      const everyone = [...new Set(listed.flatMap((x) => [x.fromAddress, ...x.toAddresses, ...x.ccAddresses]).filter((x) => x && x !== m.address.toLowerCase()))];
      const owners: Record<string, Id<"clients">> = await ctx.runQuery(internal.crm.mailbox.clientsForAddresses, { addresses: everyone });
      const messages = [];
      for (const x of listed) {
        const clean = sanitizeEmailHtml(await api.getContent(m.z, x.folderId, x.messageId), { images: a.showImages === true });
        const attachments = x.hasAttachment ? await api.listAttachments(m.z, x.folderId, x.messageId) : [];
        const who = [x.fromAddress, ...x.toAddresses, ...x.ccAddresses];
        const hit = who.find((address) => owners[address]);
        messages.push({ ...x, html: clean.html, imagesHidden: clean.imagesHidden, attachments, clientId: hit ? owners[hit] : null });
      }
      return { messages };
    });
  },
});

const replyArg = v.object({ messageId: v.string(), folderId: v.string(), action: v.union(v.literal("reply"), v.literal("replyall"), v.literal("forward")) });

const addressList = (xs: string[]) => {
  const out = [...new Set(xs.flatMap((x) => extractAddresses(x)))];
  if (out.length > 50) throw new ConvexError("That is too many recipients.");
  return out;
};

export const send = action({
  args: {
    ...accountArg, to: v.array(v.string()), cc: v.array(v.string()), bcc: v.array(v.string()), subject: v.string(), html: v.string(),
    attachmentStorageIds: v.array(v.id("_storage")), attachmentNames: v.optional(v.array(v.string())), replyTo: v.optional(replyArg),
    /** Send as one of the mailbox's aliases (from an alias tab). Absent: the mailbox's own address. */
    fromAddress: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    let fromAddress = m.address;
    if (a.fromAddress !== undefined && a.fromAddress.trim().toLowerCase() !== m.address.toLowerCase()) {
      const wanted = oneAddress(a.fromAddress);
      const own = await guard(() => api.mailboxAddresses(m.z));
      if (!own.includes(wanted)) throw new ConvexError("That address is not one of your mailbox's addresses.");
      fromAddress = wanted;
    }
    const to = addressList(a.to);
    if (to.length === 0) throw new ConvexError("Add a recipient.");
    if (a.attachmentStorageIds.length > 10) throw new ConvexError("Attach at most 10 files.");
    const files: { name: string; type: string; bytes: ArrayBuffer }[] = [];
    const mine: Id<"_storage">[] = await ctx.runQuery(internal.crm.mailbox.registeredUploads, { storageIds: a.attachmentStorageIds });
    if (mine.length !== new Set(a.attachmentStorageIds).size) throw new ConvexError("An attached file was not uploaded by you. Attach it again.");
    for (const [i, id] of a.attachmentStorageIds.entries()) {
      const blob = await ctx.storage.get(id);
      if (!blob) throw new ConvexError("An attached file is no longer there. Attach it again.");
      files.push({ name: (a.attachmentNames?.[i] ?? "").replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 150) || `attachment-${i + 1}`, type: blob.type, bytes: await blob.arrayBuffer() });
    }
    await guard(async () => {
      const uploaded: api.UploadedFile[] = [];
      for (const f of files) uploaded.push(await api.uploadAttachment(m.z, f));
      const mail = { fromAddress, to, cc: addressList(a.cc), bcc: addressList(a.bcc), subject: a.subject.slice(0, 500), html: sanitizeEmailHtml(a.html).html, attachments: uploaded };
      if (a.replyTo) await api.replyTo(m.z, a.replyTo.messageId, a.replyTo.action, mail);
      else await api.sendMessage(m.z, mail);
    });
    // Sent: the temporary copies are no longer needed. On a failure they stay, so the person can send again.
    // Best effort: Zoho already has the mail, so a failed cleanup must not look like a failed send. The hourly sweep catches leftovers.
    for (const id of a.attachmentStorageIds) {
      try {
        await ctx.runMutation(internal.crm.mailbox.dropUpload, { storageId: id });
      } catch {
        /* swept later */
      }
    }
    return null;
  },
});

/** `changed`: the screen says the read state of these messages really changes, so the unread counts move at once (the folder's by `folderId`,
 *  and the count beside Messages when `inBadge`, i.e. not Spam) instead of at the next mailbox check, which sets the true numbers again
 *  (D-249, D-252). */
export const mark = action({
  args: {
    ...accountArg, messageIds: v.array(v.string()), read: v.boolean(),
    changed: v.optional(v.boolean()), inBadge: v.optional(v.boolean()), folderId: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    if (a.messageIds.length === 0) return null;
    await guard(() => api.updateMessages(m.z, a.messageIds, a.read ? "markRead" : "markUnread"));
    const primary = m.account.mailAccounts.find((b) => b.primary) ?? m.account.mailAccounts[0];
    if (a.changed && primary?.accountId === m.z.accountId) {
      const n = Math.min(a.messageIds.length, 50);
      await ctx.runMutation(internal.crm.mailbox.moveUnread, { userId: m.userId, by: a.read ? -n : n, folderId: a.folderId, counted: a.inBadge === true });
    }
    return null;
  },
});

/** Moves the folder's own count by `by` and, when `counted` (not Spam), the count beside Messages too; never below zero. */
export const moveUnread = internalMutation({
  args: { userId: v.id("users"), by: v.number(), folderId: v.optional(v.string()), counted: v.boolean() },
  handler: async (ctx, a) => {
    const account = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", a.userId)).unique();
    if (!account || account.inboxUnread === undefined) return null;
    const list = account.folderUnread ?? [];
    const known = list.some((f) => f.folderId === a.folderId);
    const moved = list.map((f) => (f.folderId === a.folderId ? { ...f, count: Math.max(0, f.count + a.by) } : f));
    const folderUnread = a.folderId && !known && a.by > 0 ? [...moved, { folderId: a.folderId, count: a.by }] : moved;
    await ctx.db.patch(account._id, { inboxUnread: a.counted ? Math.max(0, account.inboxUnread + a.by) : account.inboxUnread, folderUnread });
    return null;
  },
});

export const move = action({
  args: { ...accountArg, messageIds: v.array(v.string()), folderId: v.string() },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    if (a.messageIds.length === 0) return null;
    await guard(() => api.updateMessages(m.z, a.messageIds, "move", a.folderId));
    return null;
  },
});

/** Remove means "move to Trash". Nothing is deleted forever from the CRM. */
export const remove = action({
  args: { ...accountArg, folderId: v.string(), messageIds: v.array(v.string()) },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    if (a.messageIds.length === 0) return null;
    await guard(async () => {
      const trash = (await api.listFolders(m.z)).find((f) => f.path.toLowerCase() === "/trash");
      if (!trash) throw new ConvexError("This mailbox has no Trash folder.");
      if (trash.folderId === a.folderId) throw new ConvexError("That message is already in Trash.");
      await api.updateMessages(m.z, a.messageIds, "move", trash.folderId);
    });
    return null;
  },
});

export const attachmentUrl = action({
  args: { ...accountArg, folderId: v.string(), messageId: v.string(), attachmentId: v.string(), inline: v.optional(v.boolean()) },
  handler: async (ctx, a) => {
    const m = await resolve(ctx, a.accountId);
    const found = await guard(() => api.listAttachments(m.z, a.folderId, a.messageId));
    const file = found.find((f) => f.attachmentId === a.attachmentId);
    if (!file) throw new ConvexError("That attachment was not found.");
    const ref = JSON.stringify({ accountId: m.z.accountId, folderId: a.folderId, messageId: a.messageId, attachmentId: a.attachmentId, name: file.name });
    const token: string = await ctx.runMutation(internal.crm.zohoFileHttp.issue, { userId: m.userId, kind: "mail", ref, inline: a.inline ?? false, now: Date.now() });
    const site = (env.CONVEX_SITE_URL ?? "").replace(/\/$/, "");
    return `${site}/zoho/file?t=${token}`;
  },
});

/** A one-time address for the browser to upload a compose attachment to. After the upload, call `registerUpload` with the storage id. */
export const uploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireStaff(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Claims an uploaded file for the caller. `send` accepts only files claimed this way, and deletes them afterwards. */
export const registerUpload = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const staff = await requireStaff(ctx);
    await claimUpload(ctx, a.storageId, staff.userId);
    return null;
  },
});

export const registeredUploads = internalQuery({
  args: { storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, a) => {
    const staff = await requireStaff(ctx);
    const out: Id<"_storage">[] = [];
    for (const id of new Set(a.storageIds)) {
      const row = await ctx.db.query("mailUploads").withIndex("by_storage", (q) => q.eq("storageId", id)).first();
      if (row && row.userId === staff.userId) out.push(id);
    }
    return out;
  },
});

export const dropUpload = internalMutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    for (const row of await ctx.db.query("mailUploads").withIndex("by_storage", (q) => q.eq("storageId", a.storageId)).take(5)) await ctx.db.delete(row._id);
    await ctx.storage.delete(a.storageId);
    return null;
  },
});

/** Hourly: removes compose uploads older than 24 hours that were never sent. */
export const sweepUploads = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 24 * 3_600_000;
    for (const row of await ctx.db.query("mailUploads").withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff)).take(100)) {
      try {
        await ctx.storage.delete(row.storageId);
      } catch {
        /* already gone */
      }
      await ctx.db.delete(row._id);
    }
    return null;
  },
});
