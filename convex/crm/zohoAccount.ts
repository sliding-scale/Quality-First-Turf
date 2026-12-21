import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireBusiness, requireStaff } from "./lib/access";
import { calendarSettings } from "./calendarConnect";
import { decryptToken } from "./lib/calendarCrypto";
import { ZohoCalError, refreshAccess } from "./lib/zohoCalendarApi";
import { parseZohoJson, readAccounts, unwrapZoho } from "./lib/zohoMail";
import { privateSpaceIdOf } from "./lib/zohoDrive";
import { driveBase, mailBase } from "./lib/zohoScopes";

/* One Zoho connection per person for Calendar, Mail and WorkDrive. The person connects once (calendarConnect.start/finish, same Zoho app and
   redirect as before); finish also saves this row. Tokens stay in the backend: `mine` returns status and switches only. */

async function getJson(url: string, token: string): Promise<unknown> {
  if (!url.startsWith("https://")) throw new Error("Refusing a Zoho request that is not https.");
  const res = await fetch(url, { headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/json" } });
  const text = await res.text();
  return unwrapZoho(res.status, text ? parseZohoJson(text) : {});
}

const rec = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const idOf = (x: unknown): string => { const r = rec(x); return r && (typeof r.id === "string" || typeof r.id === "number") ? String(r.id) : ""; };
const firstOf = (x: unknown): unknown => (Array.isArray(x) ? x[0] : x);

/** WorkDrive speaks JSON:API: { data: { id, ... } } or { data: [ { id, ... } ] }. unwrapZoho already took off `data` when it was there. */
async function discoverDrive(accountsUrl: string, token: string): Promise<{ teamId: string; privateSpaceId: string }> {
  const base = driveBase(accountsUrl);
  const me = idOf(firstOf(await getJson(`${base}/users/me`, token)));
  if (!me) throw new Error("WorkDrive did not say who this is.");
  const teamId = idOf(firstOf(await getJson(`${base}/users/${me}/teams`, token)));
  if (!teamId) throw new Error("WorkDrive has no team for this person.");
  const privateSpaceId = await privateSpaceIdOf({ base, download: "", token }, teamId);
  if (!privateSpaceId) throw new Error("WorkDrive did not return a private space.");
  return { teamId, privateSpaceId };
}

const clip = (e: unknown) => (e instanceof Error ? e.message : "failed").replace(/Zoho-oauthtoken\s+\S+/gi, "[removed]").slice(0, 120);

/** After the Zoho sign-in: looks up the person's mailboxes and WorkDrive space, then saves the row. A failed lookup leaves that service empty with a note, and never stops the calendar. */
export const saveFromGrant = internalAction({
  args: { userId: v.id("users"), accountsUrl: v.string(), refreshToken: v.string(), accessToken: v.string(), accessTokenExpiresAt: v.number(), scopes: v.string(), now: v.number() },
  handler: async (ctx, a) => {
    const errors: string[] = [];
    let mailAccounts: { accountId: string; address: string; primary: boolean }[] | undefined;
    let drive: { teamId: string; privateSpaceId: string } | undefined;
    try {
      const found = readAccounts(await getJson(`${mailBase(a.accountsUrl)}/accounts`, a.accessToken));
      mailAccounts = found.map((m, i) => ({ accountId: m.accountId, address: m.email, primary: i === 0 }));
    } catch (e) {
      errors.push(`Mail: ${clip(e)}`);
    }
    try {
      drive = await discoverDrive(a.accountsUrl, a.accessToken);
    } catch (e) {
      errors.push(`WorkDrive: ${clip(e)}`);
    }
    await ctx.runMutation(internal.crm.zohoAccount.upsert, {
      userId: a.userId, accountsUrl: a.accountsUrl, refreshToken: a.refreshToken, accessToken: a.accessToken, accessTokenExpiresAt: a.accessTokenExpiresAt, scopes: a.scopes, now: a.now,
      mailAccounts, driveTeamId: drive?.teamId, drivePrivateSpaceId: drive?.privateSpaceId, lastError: errors.join(" ").slice(0, 300),
    });
    // Launchpad Projects in WorkDrive: add this person as an Editor (or, for the setup Admin, retry everyone who is waiting).
    await ctx.scheduler.runAfter(0, internal.crm.driveSetup.addMember, { userId: a.userId });
    return null;
  },
});

export const upsert = internalMutation({
  args: {
    userId: v.id("users"), accountsUrl: v.string(), refreshToken: v.string(), accessToken: v.string(), accessTokenExpiresAt: v.number(), scopes: v.string(), now: v.number(),
    mailAccounts: v.optional(v.array(v.object({ accountId: v.string(), address: v.string(), primary: v.boolean() }))),
    driveTeamId: v.optional(v.string()), drivePrivateSpaceId: v.optional(v.string()), lastError: v.string(),
  },
  handler: async (ctx, a) => {
    const existing = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", a.userId)).unique();
    const fields = {
      status: "connected" as const, accountsUrl: a.accountsUrl, refreshToken: a.refreshToken, accessToken: a.accessToken, accessTokenExpiresAt: a.accessTokenExpiresAt, scopes: a.scopes, lastError: a.lastError,
    };
    if (existing) {
      // Reconnecting keeps the person's switches. A lookup that failed keeps what was found before.
      await ctx.db.patch(existing._id, {
        ...fields,
        ...(a.mailAccounts ? { mailAccounts: a.mailAccounts } : {}),
        ...(a.driveTeamId && a.drivePrivateSpaceId ? { driveTeamId: a.driveTeamId, drivePrivateSpaceId: a.drivePrivateSpaceId } : {}),
      });
      return existing._id;
    }
    return await ctx.db.insert("zohoAccounts", {
      userId: a.userId, ...fields, mailEnabled: true, driveEnabled: true, mailAccounts: a.mailAccounts ?? [], driveTeamId: a.driveTeamId, drivePrivateSpaceId: a.drivePrivateSpaceId, connectedAt: a.now,
    });
  },
});

export const accountDoc = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, a) => await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", a.userId)).unique(),
});

export const saveToken = internalMutation({
  args: { accountId: v.id("zohoAccounts"), accessToken: v.string(), expiresAt: v.number() },
  handler: async (ctx, a) => {
    if (await ctx.db.get(a.accountId)) await ctx.db.patch(a.accountId, { accessToken: a.accessToken, accessTokenExpiresAt: a.expiresAt });
    return null;
  },
});

export const markNeedsReconnect = internalMutation({
  args: { accountId: v.id("zohoAccounts"), error: v.string() },
  handler: async (ctx, a) => {
    if (await ctx.db.get(a.accountId)) await ctx.db.patch(a.accountId, { status: "needsReconnect", lastError: a.error.slice(0, 300), accessToken: undefined, accessTokenExpiresAt: 0 });
    return null;
  },
});

const RECONNECT = "Reconnect Zoho in Settings > My Zoho.";

/** A working access token for this person, from their own row only. When Zoho refuses the refresh token the account is marked needsReconnect and nothing retries. */
export async function zohoTokenFor(ctx: ActionCtx, userId: Id<"users">): Promise<{ token: string; account: Doc<"zohoAccounts"> }> {
  const account: Doc<"zohoAccounts"> | null = await ctx.runQuery(internal.crm.zohoAccount.accountDoc, { userId });
  if (!account) throw new ConvexError("Connect Zoho in Settings > My Zoho.");
  if (account.status === "needsReconnect") throw new ConvexError(RECONNECT);
  if (account.accessToken && (account.accessTokenExpiresAt ?? 0) > Date.now() + 60_000) return { token: account.accessToken, account };
  const s = calendarSettings();
  try {
    const t = await refreshAccess(account.accountsUrl, { clientId: s.clientId, clientSecret: s.clientSecret, refreshToken: await decryptToken(account.refreshToken, s.key) });
    await ctx.runMutation(internal.crm.zohoAccount.saveToken, { accountId: account._id, accessToken: t.accessToken, expiresAt: t.expiresAt });
    return { token: t.accessToken, account: { ...account, accessToken: t.accessToken, accessTokenExpiresAt: t.expiresAt } };
  } catch (e) {
    // Only invalid_grant (tokenCall maps it to 401) means the grant is gone. A rotated secret (invalid_client) or Zoho's "too many requests" must not force everyone to reconnect: rethrow and retry next run.
    if (e instanceof ZohoCalError && e.status === 401) {
      await ctx.runMutation(internal.crm.zohoAccount.markNeedsReconnect, { accountId: account._id, error: "Zoho no longer accepts this connection. Connect again." });
      throw new ConvexError(RECONNECT);
    }
    throw e;
  }
}

/** For the other background jobs (and the tests): the same as zohoTokenFor, without the account. Backend only. */
export const accessToken = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, a): Promise<string> => (await zohoTokenFor(ctx, a.userId)).token,
});

/** My Zoho: status and switches for the caller's own connection. No tokens. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requireStaff(ctx);
    const z = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    const c = await ctx.db.query("calendarConnections").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    return {
      account: z
        ? {
            status: z.status, mailEnabled: z.mailEnabled, driveEnabled: z.driveEnabled, mailAddresses: z.mailAccounts.map((m) => ({ accountId: m.accountId, address: m.address, primary: m.primary })),
            driveReady: Boolean(z.driveTeamId && z.drivePrivateSpaceId), inboxUnread: z.inboxUnread ?? null, connectedAt: z.connectedAt, lastError: z.lastError,
          }
        : null,
      calendar: c ? { status: c.status, on: c.enabled !== false, businessId: c.businessId, calendarName: c.calendarName, lastSyncAt: c.lastSyncAt ?? null, lastError: c.lastError } : null,
    };
  },
});

export const setService = mutation({
  args: { service: v.union(v.literal("calendar"), v.literal("mail"), v.literal("drive")), on: v.boolean() },
  handler: async (ctx, a) => {
    const staff = await requireStaff(ctx);
    if (a.service === "calendar") {
      const c = await ctx.db.query("calendarConnections").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
      if (!c) throw new ConvexError("Connect Zoho first.");
      await ctx.db.patch(c._id, { enabled: a.on });
      if (a.on && c.status === "connected") await ctx.scheduler.runAfter(0, internal.crm.calendarSync.pullConnection, { connectionId: c._id });
      return null;
    }
    const z = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    if (!z) throw new ConvexError("Connect Zoho first.");
    await ctx.db.patch(z._id, a.service === "mail" ? { mailEnabled: a.on } : { driveEnabled: a.on });
    return null;
  },
});

/** Which business's calendar this person's Zoho events are mirrored into. */
export const setCalendarBusiness = mutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, a) => {
    const staff = await requireBusiness(ctx, a.businessId);
    const c = await ctx.db.query("calendarConnections").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    if (!c) throw new ConvexError("Connect Zoho first.");
    await ctx.db.patch(c._id, { businessId: a.businessId });
    return null;
  },
});

/** Check now: the calendar pull and, with Mail on, one client-mail batch for the person's own mailbox (crm/mailboxSync.ts). */
export const syncNow = mutation({
  args: {},
  handler: async (ctx) => {
    const staff = await requireStaff(ctx);
    const z = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    const c = await ctx.db.query("calendarConnections").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    if (!z && !c) throw new ConvexError("Connect Zoho first.");
    if (c && c.status === "connected" && c.enabled !== false) await ctx.scheduler.runAfter(0, internal.crm.calendarSync.pullConnection, { connectionId: c._id });
    if (z && z.status === "connected" && z.mailEnabled) await ctx.scheduler.runAfter(0, internal.crm.mailboxSync.runFor, { userId: staff.userId });
    return null;
  },
});

/** Disconnect: forgets the tokens and both rows, and asks Zoho to revoke the grant once. Mail already copied to clients stays. */
export const disconnect = mutation({
  args: {},
  handler: async (ctx) => {
    const staff = await requireStaff(ctx);
    const z = await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    const c = await ctx.db.query("calendarConnections").withIndex("by_userId", (q) => q.eq("userId", staff.userId)).unique();
    const grant = z ?? c;
    if (c) {
      for (const l of await ctx.db.query("calendarLinks").withIndex("by_connection", (q) => q.eq("connectionId", c._id)).take(5000)) await ctx.db.delete(l._id);
      await ctx.db.delete(c._id);
    }
    if (z) await ctx.db.delete(z._id);
    if (grant) await ctx.scheduler.runAfter(0, internal.crm.calendarConnect.revoke, { accountsUrl: grant.accountsUrl, refreshToken: grant.refreshToken });
    return null;
  },
});
