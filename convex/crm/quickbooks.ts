import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { env, internalAction, internalMutation, internalQuery, mutation, query } from "../_generated/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireAdmin } from "./lib/access";
import { decryptToken, encryptToken } from "./lib/calendarCrypto";
import {
  AUTHORIZE_URL, QBO_SCOPE, QboError, REALM_ID, type QboEnvironment, type QboTokens, companyName, exchangeCode, refreshTokens, revokeToken, safeReturn,
} from "./lib/quickbooksApi";

/* Connect QuickBooks (D-120, D-242): one QuickBooks Online company for all businesses (user, 2026-12-31); the businesses are told apart
   inside QuickBooks by sub-customer codes (QFTL, QFTC, QFP), which the sync will use. Any Admin connects it on Intuit's Allow page, which
   sends the browser back to /quickbooks/callback (quickbooksHttp.ts), finishing here. Tokens are stored encrypted and never returned to the
   browser. Normally there is one row; rows left from when each business had its own connection are folded in on the next Connect or
   Disconnect. Nothing is synced yet. */

const STATE_MS = 10 * 60 * 1000;

const settings = () => ({
  clientId: env.QBO_CLIENT_ID?.trim() ?? "",
  clientSecret: env.QBO_CLIENT_SECRET?.trim() ?? "",
  key: env.CALENDAR_TOKEN_KEY?.trim() ?? "",
  environment: (env.QBO_ENVIRONMENT?.trim() === "production" ? "production" : "sandbox") as QboEnvironment,
  redirectUri: `${(env.CONVEX_SITE_URL ?? "").replace(/\/$/, "")}/quickbooks/callback`,
  appUrl: (env.CRM_APP_URL ?? "").trim().replace(/\/$/, ""),
});

const configured = () => {
  const s = settings();
  return Boolean(s.clientId && s.clientSecret && s.key && env.CONVEX_SITE_URL);
};

/** Every connection row, newest first. Normally one. */
async function allRows(ctx: QueryCtx) {
  const rows = await ctx.db.query("quickbooksConnections").take(50);
  return rows.sort((a, b) => b.connectedAt - a.connectedAt);
}

/** Settings > QuickBooks: the connection (no tokens) and the businesses that use it. */
export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const businesses = await ctx.db.query("businesses").take(20);
    const [c] = await allRows(ctx);
    return {
      available: configured(),
      environment: settings().environment,
      businesses: businesses.map((b) => b.name).sort((a, b) => a.localeCompare(b)),
      connection: c
        ? { status: c.status, companyName: c.companyName, connectedAt: c.connectedAt, environment: c.environment, lastError: c.lastError }
        : null,
    };
  },
});

/** The Connect button: makes a one-use code and returns Intuit's address to send the Admin to. `returnTo` is the CRM's own address. */
export const start = mutation({
  // `businessId` is ignored: a page opened before the single connection may still send it.
  args: { businessId: v.optional(v.id("businesses")), now: v.number(), returnTo: v.string() },
  handler: async (ctx, a) => {
    const staff = await requireAdmin(ctx);
    if (!configured()) throw new ConvexError("QuickBooks is not set up on this system yet.");
    const s = settings();
    const state = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
    await ctx.db.insert("quickbooksOauthStates", {
      state, userId: staff.userId, returnTo: safeReturn(a.returnTo, s.appUrl), expiresAt: a.now + STATE_MS,
    });
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set("client_id", s.clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", QBO_SCOPE);
    url.searchParams.set("redirect_uri", s.redirectUri);
    url.searchParams.set("state", state);
    return { url: url.toString() };
  },
});

export const consumeState = internalMutation({
  args: { state: v.string(), now: v.number() },
  handler: async (ctx, a) => {
    const row = await ctx.db.query("quickbooksOauthStates").withIndex("by_state", (q) => q.eq("state", a.state)).unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    return row.expiresAt >= a.now ? { userId: row.userId, returnTo: row.returnTo } : null;
  },
});

const tokenArgs = { refreshToken: v.string(), accessToken: v.string(), accessTokenExpiresAt: v.number(), refreshTokenExpiresAt: v.number() };

/** Every row on this company gets the same (new) tokens (normally there is one). */
async function shareTokens(ctx: MutationCtx, realmId: string, fields: Record<string, unknown>) {
  for (const r of await ctx.db.query("quickbooksConnections").withIndex("by_realmId", (q) => q.eq("realmId", realmId)).take(20)) await ctx.db.patch(r._id, fields);
}

/** Deletes every row and ends Intuit's access for each company in them, except `keepRealm` (the one just connected). */
async function clearRows(ctx: MutationCtx, keepRealm?: string) {
  const revoked = new Set<string>();
  for (const r of await allRows(ctx)) {
    await ctx.db.delete(r._id);
    if (r.realmId !== keepRealm && !revoked.has(r.realmId)) {
      revoked.add(r.realmId);
      await ctx.scheduler.runAfter(0, internal.crm.quickbooks.revoke, { refreshToken: r.refreshToken });
    }
  }
}

/** A new Connect replaces the connection: one row afterwards. */
export const save = internalMutation({
  args: { userId: v.id("users"), realmId: v.string(), companyName: v.string(), environment: v.union(v.literal("sandbox"), v.literal("production")), now: v.number(), ...tokenArgs },
  handler: async (ctx, a) => {
    await clearRows(ctx, a.realmId);
    await ctx.db.insert("quickbooksConnections", {
      realmId: a.realmId, companyName: a.companyName, environment: a.environment, status: "connected", connectedAt: a.now, connectedBy: a.userId,
      lastRefreshAt: a.now, lastError: "",
      refreshToken: a.refreshToken, accessToken: a.accessToken, accessTokenExpiresAt: a.accessTokenExpiresAt, refreshTokenExpiresAt: a.refreshTokenExpiresAt,
    });
    return null;
  },
});

/** Finishes a connect from the callback. `denied`: the Admin clicked Cancel on Intuit's page, or Intuit sent an error. */
export const finish = internalAction({
  args: { state: v.string(), code: v.optional(v.string()), realmId: v.optional(v.string()), denied: v.boolean() },
  handler: async (ctx, a): Promise<{ ok: true; returnTo: string } | { ok: false; error: string; returnTo: string }> => {
    const s = settings();
    const st: { userId: Id<"users">; returnTo: string } | null =
      await ctx.runMutation(internal.crm.quickbooks.consumeState, { state: a.state, now: Date.now() });
    if (!st) return { ok: false, error: "expired", returnTo: s.appUrl };
    const back = st.returnTo || s.appUrl;
    if (a.denied || !a.code || !a.realmId) return { ok: false, error: "cancelled", returnTo: back };
    if (!configured()) return { ok: false, error: "not_set_up", returnTo: back };
    if (!REALM_ID.test(a.realmId)) return { ok: false, error: "failed", returnTo: back };
    try {
      const t = await exchangeCode({ clientId: s.clientId, clientSecret: s.clientSecret, code: a.code, redirectUri: s.redirectUri });
      const name = await companyName(s.environment, a.realmId, t.accessToken).catch(() => `QuickBooks company ${a.realmId}`);
      await ctx.runMutation(internal.crm.quickbooks.save, {
        userId: st.userId, realmId: a.realmId, companyName: name, environment: s.environment, now: Date.now(), ...(await sealed(t, s.key)),
      });
      return { ok: true, returnTo: back };
    } catch (e) {
      return { ok: false, error: e instanceof QboError ? "intuit" : "failed", returnTo: back };
    }
  },
});

const sealed = async (t: QboTokens, key: string) => ({
  refreshToken: await encryptToken(t.refreshToken, key),
  accessToken: await encryptToken(t.accessToken, key),
  accessTokenExpiresAt: t.accessTokenExpiresAt,
  refreshTokenExpiresAt: t.refreshTokenExpiresAt,
});

/** Disconnect QuickBooks for all businesses: Intuit's access ends and the tokens are forgotten. */
export const disconnect = mutation({
  // `businessId` is ignored: a page opened before the single connection may still send it.
  args: { businessId: v.optional(v.id("businesses")) },
  handler: async (ctx) => {
    await requireAdmin(ctx);
    await clearRows(ctx);
    return null;
  },
});

export const revoke = internalAction({
  args: { refreshToken: v.string() },
  handler: async (_ctx, a) => {
    const s = settings();
    try {
      await revokeToken({ clientId: s.clientId, clientSecret: s.clientSecret, token: await decryptToken(a.refreshToken, s.key) });
    } catch {
      // The tokens are already forgotten here; Intuit lets them lapse after 100 days unused.
    }
    return null;
  },
});

/** One connected row per QuickBooks company, for the daily refresh (normally one). */
export const companiesToRefresh = internalQuery({
  args: {},
  handler: async (ctx) => {
    const seen = new Map<string, { realmId: string; refreshToken: string }>();
    for (const r of await ctx.db.query("quickbooksConnections").take(50)) {
      if (r.status === "connected" && !seen.has(r.realmId)) seen.set(r.realmId, { realmId: r.realmId, refreshToken: r.refreshToken });
    }
    return [...seen.values()];
  },
});

export const saveTokens = internalMutation({
  args: { realmId: v.string(), now: v.number(), ...tokenArgs },
  handler: async (ctx, a) => {
    const { realmId, now, ...tokens } = a;
    await shareTokens(ctx, realmId, { ...tokens, lastRefreshAt: now, lastError: "" });
    return null;
  },
});

export const markCompany = internalMutation({
  args: { realmId: v.string(), refused: v.boolean(), error: v.string() },
  handler: async (ctx, a) => {
    await shareTokens(ctx, a.realmId, a.refused ? { status: "needsReconnect", lastError: a.error } : { lastError: a.error });
    return null;
  },
});

export const purgeStates = internalMutation({
  args: { now: v.number() },
  handler: async (ctx, a) => {
    for (const r of await ctx.db.query("quickbooksOauthStates").take(200)) if (r.expiresAt < a.now) await ctx.db.delete(r._id);
    return null;
  },
});

/** The daily cron: refreshes each company's tokens so the connection never lapses (Intuit drops a refresh token after 100 days unused). */
export const refreshAll = internalAction({
  args: {},
  handler: async (ctx) => {
    await ctx.runMutation(internal.crm.quickbooks.purgeStates, { now: Date.now() });
    if (!configured()) return null;
    const s = settings();
    const companies: { realmId: string; refreshToken: string }[] = await ctx.runQuery(internal.crm.quickbooks.companiesToRefresh, {});
    for (const c of companies) {
      try {
        const t = await refreshTokens({ clientId: s.clientId, clientSecret: s.clientSecret, refreshToken: await decryptToken(c.refreshToken, s.key) });
        await ctx.runMutation(internal.crm.quickbooks.saveTokens, { realmId: c.realmId, now: Date.now(), ...(await sealed(t, s.key)) });
      } catch (e) {
        const refused = e instanceof QboError && e.refused;
        await ctx.runMutation(internal.crm.quickbooks.markCompany, {
          realmId: c.realmId, refused, error: refused ? "QuickBooks no longer lets the CRM in." : e instanceof Error ? e.message : "The refresh failed.",
        });
      }
    }
    return null;
  },
});
