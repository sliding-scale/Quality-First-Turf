import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { addressMap, bumpLastCommunication, bumpThread, configuredMailbox } from "./clientMail";
import { zohoTokenFor } from "./zohoAccount";
import { safeMessage } from "./zohoMailSync";
import { findTwin, mailDedupeKey } from "./lib/mailDedupe";
import { getContent, getMail, type Z } from "./lib/zohoMailApi";
import {
  OFFICE_MAILBOX,
  ZohoAuthError,
  ZohoError,
  ZohoRateLimitError,
  addressesOnClient,
  extractAddresses,
  fieldSearchKey,
  mailDirection,
  matchingClients,
  pickFolder,
  readFolders,
  readListedMessages,
  sanitizeEmailHtml,
  type ListedMessage,
  type SearchField,
} from "./lib/zohoMail";
import { mailBase } from "./lib/zohoScopes";

/* Client mail from every connected mailbox (design 2026-12-18, section 3). The D-064 office sync (zohoMailSync.ts) is the model and is
   left as it is; this is its per-person twin. For each person with Zoho connected and Mail on, their own primary mailbox is walked:
   Inbox and Sent, whole history newest first, then new mail; then each client address is searched (sender, to, cc) so a client added
   later is found in old mail too. Only mail whose from, to or cc is a client's or contact's address is kept, in the same
   clientMailMessages / clientMailThreads / clientMailBodies rows the office sync writes, plus `mailboxUserId` and `dedupeKey`.

   - office@ (OFFICE_MAILBOX or ZOHO_MAILBOX) is only ever read by the office sync, and delegated (non-primary) mailboxes are not read.
   - Zoho allows about 30 calls a minute per account: one run makes at most 20 Mail calls and schedules the next while anything remains.
   - Bodies are fetched as each message is stored (up to 3 attempts), so these rows are never "pending": the office sync's body
     fetcher, which uses the office token, never sees them.
   - De-duplication across mailboxes: crm/lib/mailDedupe.ts (the key, the two-minute check and their limits).
   - A refused refresh token marks the account needsReconnect (zohoTokenFor) and nothing retries until the person reconnects.
   - Disconnecting stops the sync; copied client mail stays, it is the client's history. */

const MAX_CALLS = 20;
const BACKFILL_LIMIT = 200;
const NEW_LIMIT = 25;
const SEARCH_LIMIT = 200;
const CONTINUE_MS = 30_000;
const RATE_LIMIT_MS = 60_000;
const LOCK_MS = 300_000;
const CONTENT_ATTEMPTS = 3;

const searchField = v.union(v.literal("sender"), v.literal("to"), v.literal("cc"));

const syncMessage = v.object({
  messageId: v.string(),
  folderId: v.string(),
  threadId: v.string(),
  subject: v.string(),
  fromName: v.string(),
  fromAddress: v.string(),
  toAddresses: v.array(v.string()),
  ccAddresses: v.array(v.string()),
  receivedAt: v.number(),
  preview: v.string(),
  hasAttachment: v.boolean(),
  dedupeKey: v.string(),
});

type SyncMessage = ListedMessage & { dedupeKey: string };

type Prepared = {
  accountId: string;
  address: string;
  inboxCursor: number;
  sentCursor: number;
  inboxDone: boolean;
  sentDone: boolean;
  searches: { address: string; field: SearchField; nextStart: number }[];
  moreSearches: boolean;
};

/** The mailbox this person's sync reads, or null: not connected, Mail off, no primary, or the office mailbox. */
export function syncablePrimary(account: Doc<"zohoAccounts">): { accountId: string; address: string } | null {
  if (account.status !== "connected" || !account.mailEnabled) return null;
  const primary = account.mailAccounts.find((m) => m.primary);
  if (!primary) return null;
  const address = primary.address.trim().toLowerCase();
  if (address === OFFICE_MAILBOX || address === configuredMailbox().mailbox) return null;
  return { accountId: primary.accountId, address };
}

/** Every 3 minutes: one run for each connected mailbox with Mail on, a little apart, leaving mailboxes that are mid-run alone. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let i = 0;
    for (const account of await ctx.db.query("zohoAccounts").take(500)) {
      if (!syncablePrimary(account)) continue;
      const sync = await ctx.db.query("mailboxSyncs").withIndex("by_user", (q) => q.eq("userId", account.userId)).unique();
      if (sync && sync.running && sync.runningUntil > now) continue;
      await ctx.scheduler.runAfter(i * 2_000, internal.crm.mailboxSync.runFor, { userId: account.userId });
      i += 1;
    }
    return null;
  },
});

/** One batch for this person's primary mailbox. "Check now" in My Zoho schedules it too. */
export const runFor = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const account: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId });
    const primary = account ? syncablePrimary(account) : null;
    if (!account || !primary) return null;
    const prepared: Prepared | null = await ctx.runMutation(internal.crm.mailboxSync.prepare, { userId, accountId: primary.accountId, address: primary.address, now: Date.now() });
    if (!prepared) return null;
    let more = false;
    let error = "";
    let retryMs = 0;
    try {
      const { token } = await zohoTokenFor(ctx, userId);
      const z: Z = { base: mailBase(account.accountsUrl), token, accountId: primary.accountId };
      more = await runBatch(ctx, z, userId, prepared, { left: MAX_CALLS });
    } catch (err) {
      error = safeMessage(err) || "Email sync failed.";
      if (err instanceof ZohoRateLimitError) retryMs = RATE_LIMIT_MS;
      // Zoho refused the cached access token: forget it so the next run asks for a fresh one (a refused refresh token is zohoTokenFor's job).
      if (err instanceof ZohoAuthError) await ctx.runMutation(internal.crm.zohoAccount.saveToken, { accountId: account._id, accessToken: "", expiresAt: 0 });
    }
    await ctx.runMutation(internal.crm.mailboxSync.finish, { userId, lastError: error });
    if (!error && more) await ctx.scheduler.runAfter(CONTINUE_MS, internal.crm.mailboxSync.runFor, { userId });
    else if (retryMs) await ctx.scheduler.runAfter(retryMs, internal.crm.mailboxSync.runFor, { userId });
    return null;
  },
});

type Budget = { left: number };

async function runBatch(ctx: ActionCtx, z: Z, userId: Id<"users">, s: Prepared, budget: Budget): Promise<boolean> {
  budget.left -= 1;
  const rawFolders = await getMail(z, "/folders");
  const folders = readFolders(rawFolders);
  const inboxFolderId = pickFolder(folders, "/Inbox");
  const sentFolderId = pickFolder(folders, "/Sent");
  if (!inboxFolderId || !sentFolderId) throw new ZohoError(`Zoho did not return Inbox and Sent for ${s.address}.`, 404);
  // Unread counts as Zoho's own sidebar shows them (D-252). Zoho's folder list carries no counts, so two calls: every unread message outside
  // Spam (Zoho's Unread view: its total is the count beside Messages, D-248), grouped here by folder, and Spam's own unread. A page is 200,
  // so a count of 200 means 200 or more.
  budget.left -= 2;
  const unreadRows = rawRows(await getMail(z, "/messages/view", { status: "unread", start: "1", limit: "200" }));
  const spamFolderId = folders.find((f) => f.path.toLowerCase() === "/spam")?.folderId;
  const spamRows = spamFolderId ? rawRows(await getMail(z, "/messages/view", { folderId: spamFolderId, status: "unread", start: "1", limit: "200" })) : [];
  const byFolder = new Map<string, number>();
  for (const row of unreadRows) {
    const id = String(row.folderId ?? "");
    if (id && id !== spamFolderId) byFolder.set(id, (byFolder.get(id) ?? 0) + 1);
  }
  const inboxUnread = [...byFolder.values()].reduce((a, b) => a + b, 0);
  if (spamFolderId && spamRows.length > 0) byFolder.set(spamFolderId, spamRows.length);
  const folderUnread = [...byFolder].map(([folderId, count]) => ({ folderId, count }));
  await ctx.runMutation(internal.crm.mailboxSync.saveFolders, { userId, inboxFolderId, sentFolderId, inboxUnread, folderUnread });

  const source = { userId, accountId: s.accountId, address: s.address };
  let more = false;
  const folderState = [
    { folder: "inbox" as const, folderId: inboxFolderId, cursor: s.inboxCursor, done: s.inboxDone },
    { folder: "sent" as const, folderId: sentFolderId, cursor: s.sentCursor, done: s.sentDone },
  ];
  // New mail first, so a long history never hides yesterday's email.
  for (const f of folderState) {
    if (!f.done && f.cursor <= 1) continue;
    const page = await pullPage(ctx, z, source, budget, "/messages/view", folderQuery(f.folderId, 1, NEW_LIMIT), f.folderId);
    if (!page.complete) more = true;
  }
  for (const f of folderState) {
    if (f.done) continue;
    more = true;
    const page = await pullPage(ctx, z, source, budget, "/messages/view", folderQuery(f.folderId, f.cursor, BACKFILL_LIMIT), f.folderId);
    if (page.listed === null) continue;
    const done = page.complete && page.listed < BACKFILL_LIMIT;
    const nextCursor = f.cursor + (page.complete ? page.listed : page.stoppedAt);
    await ctx.runMutation(internal.crm.mailboxSync.noteFolderPage, { userId, folder: f.folder, nextCursor, done });
  }
  for (const search of s.searches) {
    const query = { searchKey: fieldSearchKey(search.field, search.address), start: String(search.nextStart), limit: String(SEARCH_LIMIT), includeto: "true", receivedTime: String(Date.now()) };
    const page = await pullPage(ctx, z, source, budget, "/messages/search", query, "", search.address);
    if (page.listed === null) {
      more = true;
      continue;
    }
    const pageDone = page.complete && page.listed < SEARCH_LIMIT;
    const nextStart = search.nextStart + (page.complete ? page.listed : page.stoppedAt);
    await ctx.runMutation(internal.crm.mailboxSync.noteSearchPage, { accountId: s.accountId, address: search.address, field: search.field, nextStart, pageDone });
    if (!pageDone || search.field !== "cc") more = true;
  }
  return more || s.moreSearches;
}

function folderQuery(folderId: string, start: number, limit: number): Record<string, string> {
  return { folderId, start: String(start), limit: String(limit), includeto: "true", sortBy: "date", sortorder: "false" };
}

type Source = { userId: Id<"users">; accountId: string; address: string };

/** Lists one page, stores the client mail on it with bodies. `listed` is null when the budget was gone before the listing;
 *  `stoppedAt` is the position on the page of the first message not handled when the budget ran out mid-page. */
async function pullPage(
  ctx: ActionCtx,
  z: Z,
  source: Source,
  budget: Budget,
  path: string,
  query: Record<string, string>,
  fallbackFolderId: string,
  matchedAddress?: string,
): Promise<{ listed: number | null; complete: boolean; stoppedAt: number }> {
  if (budget.left <= 0) return { listed: null, complete: false, stoppedAt: 0 };
  budget.left -= 1;
  const data = await getMail(z, path, query);
  const { messages, total } = readListedMessages(data, fallbackFolderId);
  const extras = rawExtras(data);
  const items: SyncMessage[] = messages.map((m) => {
    const extra = extras.get(m.messageId);
    return { ...m, dedupeKey: mailDedupeKey({ messageIdHeader: extra?.header, fromAddress: m.fromAddress, subject: m.subject, sentAt: extra?.sentAt ?? m.receivedAt }) };
  });
  if (items.length === 0) return { listed: total, complete: true, stoppedAt: 0 };
  const wanted: string[] = await ctx.runQuery(internal.crm.mailboxSync.pickNew, { ...source, matchedAddress, messages: items });
  const want = new Set(wanted);
  for (const item of items) {
    if (!want.has(item.messageId)) continue;
    const body = await fetchBody(z, budget, item.folderId, item.messageId);
    if (!body) return { listed: total, complete: false, stoppedAt: extras.get(item.messageId)?.index ?? 0 };
    await ctx.runMutation(internal.crm.mailboxSync.store, { ...source, matchedAddress, message: item, html: body.html, unavailable: body.unavailable });
  }
  return { listed: total, complete: true, stoppedAt: 0 };
}

/** The body, or null when the run's budget is spent. A missing message, or three failures, keeps the preview only. */
async function fetchBody(z: Z, budget: Budget, folderId: string, messageId: string): Promise<{ html: string; unavailable: boolean } | null> {
  if (!folderId) return { html: "", unavailable: true };
  for (let attempt = 1; attempt <= CONTENT_ATTEMPTS; attempt++) {
    if (budget.left <= 0) return null;
    budget.left -= 1;
    try {
      return { html: await getContent(z, folderId, messageId), unavailable: false };
    } catch (err) {
      if (err instanceof ZohoRateLimitError || err instanceof ZohoAuthError) throw err;
      if (err instanceof ZohoError && (err.status === 404 || err.status === 400)) return { html: "", unavailable: true };
    }
  }
  return { html: "", unavailable: true };
}

/** Which of these listed messages would give at least one client a new row. Reads only; `store` checks again. */
export const pickNew = internalQuery({
  args: { userId: v.id("users"), accountId: v.string(), address: v.string(), matchedAddress: v.optional(v.string()), messages: v.array(syncMessage) },
  handler: async (ctx, args) => {
    const byAddress = await addressMap(ctx);
    const internalSet = await internalAddresses(ctx);
    const out: string[] = [];
    for (const message of args.messages) {
      for (const client of clientsFor(message, byAddress, internalSet, args.address, args.matchedAddress)) {
        if (!(await alreadyHas(ctx, client.clientId, args.accountId, message))) {
          out.push(message.messageId);
          break;
        }
      }
    }
    return out;
  },
});

/** Stores one message (and its sanitized body) for each client it belongs to that does not have it yet from any mailbox. */
export const store = internalMutation({
  args: {
    userId: v.id("users"),
    accountId: v.string(),
    address: v.string(),
    matchedAddress: v.optional(v.string()),
    message: syncMessage,
    html: v.string(),
    unavailable: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { message } = args;
    const byAddress = await addressMap(ctx);
    const internalSet = await internalAddresses(ctx);
    const direction = mailDirection(message.fromAddress, args.address);
    const clean = args.unavailable ? null : sanitizeEmailHtml(args.html);
    let inserted = 0;
    for (const client of clientsFor(message, byAddress, internalSet, args.address, args.matchedAddress)) {
      if (await alreadyHas(ctx, client.clientId, args.accountId, message)) continue;
      const id = await ctx.db.insert("clientMailMessages", {
        businessId: client.businessId,
        clientId: client.clientId,
        zohoAccountId: args.accountId,
        zohoMessageId: message.messageId,
        folderId: message.folderId,
        threadId: message.threadId,
        subject: message.subject,
        fromName: message.fromName,
        fromAddress: message.fromAddress,
        toAddresses: message.toAddresses,
        ccAddresses: message.ccAddresses,
        direction,
        receivedAt: message.receivedAt,
        preview: message.preview,
        hasAttachment: message.hasAttachment,
        contentStatus: clean ? "stored" : "unavailable",
        imagesHidden: clean?.imagesHidden ?? false,
        mailboxUserId: args.userId,
        dedupeKey: message.dedupeKey,
      });
      if (clean) await ctx.db.insert("clientMailBodies", { messageId: id, html: clean.html });
      await bumpThread(ctx, client, message, direction);
      await bumpLastCommunication(ctx, client.clientId, message.receivedAt, message.preview || message.subject);
      inserted += 1;
    }
    return { inserted };
  },
});

/** The clients a message belongs to, from its own from, to and cc only. A search hit is never trusted on its own: Zoho's
 *  sender:/to:/cc: search may match part of an address (pascal@x.com for al@x.com), and that would store a person's private mail.
 *  So the searched address must itself be on the message, exactly. When Zoho's listing gives no to or cc, that leaves only an exact sender. */
function clientsFor(message: SyncMessage, byAddress: Awaited<ReturnType<typeof addressMap>>, internalSet: Set<string>, mailbox: string, matchedAddress?: string) {
  const on = (list: string[]) => list.flatMap((raw) => extractAddresses(raw));
  const addresses = [...on([message.fromAddress]), ...on(message.toAddresses), ...on(message.ccAddresses)];
  if (matchedAddress !== undefined) {
    const searched = extractAddresses(matchedAddress)[0];
    if (!searched || !addresses.includes(searched)) return [];
  }
  // Staff and office addresses never tie a message to a client, even when one is saved on a client (as a placeholder, or because a
  // colleague is also a customer): mail between colleagues must never reach a client's Communication tab.
  return matchingClients(addresses.filter((a) => !internalSet.has(a.trim().toLowerCase())), byAddress, mailbox);
}

/** Every internal address, lower-cased: each CRM user's sign-in email, every connected Zoho mail address, and the office mailbox. */
export async function internalAddresses(ctx: Pick<QueryCtx, "db">): Promise<Set<string>> {
  const out = new Set<string>([OFFICE_MAILBOX, configuredMailbox().mailbox]);
  for await (const user of ctx.db.query("users")) {
    const email = user.email.trim().toLowerCase();
    if (email) out.add(email);
  }
  for await (const account of ctx.db.query("zohoAccounts")) {
    for (const m of account.mailAccounts) {
      const address = m.address.trim().toLowerCase();
      if (address) out.add(address);
    }
  }
  return out;
}

async function alreadyHas(ctx: Pick<QueryCtx, "db">, clientId: Id<"clients">, accountId: string, message: SyncMessage): Promise<boolean> {
  const same = await ctx.db
    .query("clientMailMessages")
    .withIndex("by_zohoMessage_and_client", (q) => q.eq("zohoMessageId", message.messageId).eq("clientId", clientId))
    .take(10);
  if (same.some((row) => row.zohoAccountId === accountId)) return true;
  return (await findTwin(ctx, clientId, { accountId, dedupeKey: message.dedupeKey, fromAddress: message.fromAddress, subject: message.subject, receivedAt: message.receivedAt })) !== null;
}

/** The lock, and what this run should read. Null while another run holds the mailbox. */
export const prepare = internalMutation({
  args: { userId: v.id("users"), accountId: v.string(), address: v.string(), now: v.number() },
  handler: async (ctx, args): Promise<Prepared | null> => {
    let sync = await ctx.db.query("mailboxSyncs").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (sync && sync.running && sync.runningUntil > args.now) return null;
    const fresh = {
      userId: args.userId, accountId: args.accountId, address: args.address, inboxFolderId: "", sentFolderId: "",
      inboxCursor: 1, sentCursor: 1, inboxDone: false, sentDone: false, running: false, runningUntil: 0, lastError: "",
    };
    let starting = false;
    if (!sync) {
      const id = await ctx.db.insert("mailboxSyncs", fresh);
      sync = await ctx.db.get(id);
      starting = true;
    } else if (sync.accountId !== args.accountId) {
      // The person's primary mailbox changed: walk the new one from the top. Copied mail stays.
      for (const row of await ctx.db.query("mailboxWatchedAddresses").withIndex("by_account_and_address", (q) => q.eq("accountId", sync!.accountId)).take(1000)) {
        await ctx.db.delete(row._id);
      }
      await ctx.db.replace(sync._id, fresh);
      sync = await ctx.db.get(sync._id);
      starting = true;
    }
    if (!sync) return null;
    await ensureWatched(ctx, args.accountId, starting, args.now);
    await ctx.db.patch(sync._id, { running: true, runningUntil: args.now + LOCK_MS, address: args.address });
    const searches: Prepared["searches"] = [];
    let moreSearches = false;
    for await (const row of ctx.db.query("mailboxWatchedAddresses").withIndex("by_account_and_done", (q) => q.eq("accountId", args.accountId).eq("done", false))) {
      if (row.inScan) continue;
      if (searches.length === 2) {
        moreSearches = true;
        break;
      }
      searches.push({ address: row.address, field: row.field, nextStart: row.nextStart });
    }
    return {
      accountId: args.accountId,
      address: args.address,
      inboxCursor: sync.inboxCursor,
      sentCursor: sync.sentCursor,
      inboxDone: sync.inboxDone,
      sentDone: sync.sentDone,
      searches,
      moreSearches,
    };
  },
});

/** Each client address gets a row per mailbox. Addresses on a client when the walk starts are covered by the walk; later ones are searched. */
async function ensureWatched(ctx: MutationCtx, accountId: string, starting: boolean, now: number) {
  const known = new Set<string>();
  for await (const row of ctx.db.query("mailboxWatchedAddresses").withIndex("by_account_and_address", (q) => q.eq("accountId", accountId))) known.add(row.address);
  // An internal address saved on a client is never searched: its hits could never be stored (clientsFor).
  const internalSet = await internalAddresses(ctx);
  for await (const client of ctx.db.query("clients")) {
    for (const address of addressesOnClient(client)) {
      if (known.has(address) || internalSet.has(address)) continue;
      known.add(address);
      await ctx.db.insert("mailboxWatchedAddresses", { accountId, address, field: "sender", nextStart: 1, done: false, inScan: starting, enqueuedAt: now });
    }
  }
}

export const saveFolders = internalMutation({
  args: { userId: v.id("users"), inboxFolderId: v.string(), sentFolderId: v.string(), inboxUnread: v.number(), folderUnread: v.array(v.object({ folderId: v.string(), count: v.number() })) },
  handler: async (ctx, args) => {
    const sync = await ctx.db.query("mailboxSyncs").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (sync) await ctx.db.patch(sync._id, { inboxFolderId: args.inboxFolderId, sentFolderId: args.sentFolderId });
    const account = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", args.userId)).unique();
    if (account) await ctx.db.patch(account._id, { inboxUnread: args.inboxUnread, folderUnread: args.folderUnread });
    return null;
  },
});

export const noteFolderPage = internalMutation({
  args: { userId: v.id("users"), folder: v.union(v.literal("inbox"), v.literal("sent")), nextCursor: v.number(), done: v.boolean() },
  handler: async (ctx, args) => {
    const sync = await ctx.db.query("mailboxSyncs").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!sync) return null;
    const inboxDone = args.folder === "inbox" ? args.done : sync.inboxDone;
    const sentDone = args.folder === "sent" ? args.done : sync.sentDone;
    await ctx.db.patch(sync._id, args.folder === "inbox" ? { inboxCursor: args.nextCursor, inboxDone } : { sentCursor: args.nextCursor, sentDone });
    if (inboxDone && sentDone) {
      for await (const row of ctx.db.query("mailboxWatchedAddresses").withIndex("by_account_and_done", (q) => q.eq("accountId", sync.accountId).eq("done", false))) {
        if (row.inScan) await ctx.db.patch(row._id, { done: true });
      }
    }
    return null;
  },
});

export const noteSearchPage = internalMutation({
  args: { accountId: v.string(), address: v.string(), field: searchField, nextStart: v.number(), pageDone: v.boolean() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("mailboxWatchedAddresses")
      .withIndex("by_account_and_address", (q) => q.eq("accountId", args.accountId).eq("address", args.address))
      .unique();
    if (!row || row.done) return null;
    if (!args.pageDone) {
      await ctx.db.patch(row._id, { field: args.field, nextStart: args.nextStart });
      return null;
    }
    const order: SearchField[] = ["sender", "to", "cc"];
    const next = order[order.indexOf(args.field) + 1];
    await ctx.db.patch(row._id, next ? { field: next, nextStart: 1 } : { done: true, nextStart: 1 });
    return null;
  },
});

export const finish = internalMutation({
  args: { userId: v.id("users"), lastError: v.string() },
  handler: async (ctx, args) => {
    const sync = await ctx.db.query("mailboxSyncs").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
    if (!sync) return null;
    await ctx.db.patch(sync._id, {
      running: false,
      runningUntil: 0,
      lastError: args.lastError.slice(0, 300),
      ...(args.lastError ? {} : { lastSuccessAt: Date.now() }),
    });
    return null;
  },
});

function rawRows(data: unknown): Record<string, unknown>[] {
  const list = Array.isArray(data) ? data : isRecord(data) && Array.isArray(data.messages) ? data.messages : isRecord(data) && Array.isArray(data.folders) ? data.folders : [];
  return list.filter(isRecord);
}

/** Fields the shared parser drops: position on the page, Zoho's sent time and (if Zoho ever gives it) the RFC Message-ID. Field names unconfirmed. */
function rawExtras(data: unknown): Map<string, { index: number; sentAt?: number; header?: string }> {
  const out = new Map<string, { index: number; sentAt?: number; header?: string }>();
  rawRows(data).forEach((row, index) => {
    const id = typeof row.messageId === "string" || typeof row.messageId === "number" ? String(row.messageId) : "";
    if (!id) return;
    const sent = Number(row.sentDateInGMT);
    let header: string | undefined;
    for (const key of ["rfcMessageId", "messageIdHeader", "internetMessageId", "headerMessageId"]) {
      if (typeof row[key] === "string" && (row[key] as string).trim()) {
        header = row[key] as string;
        break;
      }
    }
    out.set(id, { index, ...(Number.isFinite(sent) && sent > 0 ? { sentAt: sent } : {}), ...(header ? { header } : {}) });
  });
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
