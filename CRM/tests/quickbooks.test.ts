/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { decryptToken } from "../../convex/crm/lib/calendarCrypto";
import { safeReturn } from "../../convex/crm/lib/quickbooksApi";
import { seeded } from "./pipelineSeed";

/* Connect QuickBooks (D-242): one connection for all businesses (user, 2026-12-31), the connection only. A pretend Intuit stands in for
   the sign-in server and the company API. */

const KEY = Buffer.alloc(32, 7).toString("base64");
const NOW = Date.UTC(2026, 11, 16, 20, 0, 0);

function fakeIntuit() {
  const q = { seq: 0, failRefresh: false, revoked: [] as string[], refreshedWith: [] as string[], codes: [] as string[] };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.href === "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer") {
      expect(new Headers(init?.headers).get("authorization")).toBe(`Basic ${btoa("qbo-client:qbo-secret")}`);
      const body = new URLSearchParams(String(init?.body));
      if (body.get("grant_type") === "refresh_token") {
        q.refreshedWith.push(String(body.get("refresh_token")));
        if (q.failRefresh) return json({ error: "invalid_grant" }, 400);
      } else q.codes.push(String(body.get("code")));
      q.seq += 1;
      return json({ access_token: `AT${q.seq}`, refresh_token: `RT${q.seq}`, expires_in: 3600, x_refresh_token_expires_in: 8_726_400, token_type: "bearer" });
    }
    if (url.href === "https://developer.api.intuit.com/v2/oauth2/tokens/revoke") {
      q.revoked.push(String((JSON.parse(String(init?.body)) as { token: string }).token));
      return json({});
    }
    const m = /^\/v3\/company\/(\d+)\/companyinfo\/\d+$/.exec(url.pathname);
    if (url.host === "sandbox-quickbooks.api.intuit.com" && m) return json({ CompanyInfo: { CompanyName: `Turf Books ${m[1]}` } });
    return json({ message: "not found" }, 404);
  };
  return { q, impl };
}

async function world() {
  const w = await seeded();
  const intuit = fakeIntuit();
  vi.stubGlobal("fetch", intuit.impl);
  const connect = async (realmId: string, returnTo = "https://crm.test") => {
    const { url } = await w.admin.mutation(api.crm.quickbooks.start, { now: Date.now(), returnTo });
    const state = new URL(url).searchParams.get("state")!;
    const done = await w.base.action(internal.crm.quickbooks.finish, { code: `code-${realmId}`, state, realmId, denied: false });
    return { url, state, done };
  };
  const rows = () => w.base.run((ctx) => ctx.db.query("quickbooksConnections").collect());
  const finishScheduled = () => w.base.finishAllScheduledFunctions(vi.runAllTimers);
  return { ...w, intuit, connect, rows, finishScheduled };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
  process.env.QBO_CLIENT_ID = "qbo-client";
  process.env.QBO_CLIENT_SECRET = "qbo-secret";
  process.env.QBO_ENVIRONMENT = "sandbox";
  process.env.CALENDAR_TOKEN_KEY = KEY;
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
  process.env.CRM_APP_URL = "https://crm.test";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the return address", () => {
  it("only goes back to this CRM", () => {
    expect(safeReturn("https://staging.qualityfirstturf.com", "https://crm.test")).toBe("https://staging.qualityfirstturf.com");
    expect(safeReturn("http://localhost:3001", "https://crm.test")).toBe("http://localhost:3001");
    expect(safeReturn("https://crm.test/", "https://crm.test")).toBe("https://crm.test");
    expect(safeReturn("https://evil.example.com", "https://crm.test")).toBe("https://crm.test");
    expect(safeReturn("https://qualityfirstturf.com.evil.com", "https://crm.test")).toBe("https://crm.test");
    expect(safeReturn("http://staging.qualityfirstturf.com", "https://crm.test")).toBe("https://crm.test");
    expect(safeReturn("javascript:alert(1)", "https://crm.test")).toBe("https://crm.test");
    expect(safeReturn(undefined, "https://crm.test")).toBe("https://crm.test");
  });
});

describe("connecting", () => {
  it("sends the Admin to Intuit, stores the tokens encrypted with the company's name, and shows no token", async () => {
    const w = await world();
    const { url, done } = await w.connect("123145");
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://appcenter.intuit.com/connect/oauth2");
    expect(u.searchParams.get("client_id")).toBe("qbo-client");
    expect(u.searchParams.get("scope")).toBe("com.intuit.quickbooks.accounting");
    expect(u.searchParams.get("redirect_uri")).toBe("https://site.convex.test/quickbooks/callback");
    expect(done).toEqual({ ok: true, returnTo: "https://crm.test" });
    const [row] = await w.rows();
    expect(row.businessId).toBeUndefined();
    expect(row).toMatchObject({ realmId: "123145", companyName: "Turf Books 123145", status: "connected", environment: "sandbox" });
    expect(row.refreshToken).not.toContain("RT1");
    expect(await decryptToken(row.refreshToken, KEY)).toBe("RT1");
    expect(await decryptToken(row.accessToken, KEY)).toBe("AT1");
    const view = await w.admin.query(api.crm.quickbooks.overview, {});
    expect(view.available).toBe(true);
    expect(view.connection).toMatchObject({ status: "connected", companyName: "Turf Books 123145" });
    expect(view.businesses.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(view)).not.toMatch(/RT1|AT1/);
  });

  it("uses a state once, and refuses a stale one", async () => {
    const w = await world();
    const { state } = await w.connect("1");
    expect(await w.base.action(internal.crm.quickbooks.finish, { code: "c", state, realmId: "1", denied: false })).toEqual({ ok: false, error: "expired", returnTo: "https://crm.test" });
    const { url } = await w.admin.mutation(api.crm.quickbooks.start, { now: Date.now() - 11 * 60_000, returnTo: "https://crm.test" });
    const old = new URL(url).searchParams.get("state")!;
    expect(await w.base.action(internal.crm.quickbooks.finish, { code: "c", state: old, realmId: "1", denied: false })).toMatchObject({ ok: false, error: "expired" });
  });

  it("goes back to the CRM it came from, and stores nothing when the Admin says no", async () => {
    const w = await world();
    const { url } = await w.admin.mutation(api.crm.quickbooks.start, { now: Date.now(), returnTo: "https://staging.qualityfirstturf.com" });
    const state = new URL(url).searchParams.get("state")!;
    expect(await w.base.action(internal.crm.quickbooks.finish, { state, denied: true })).toEqual({ ok: false, error: "cancelled", returnTo: "https://staging.qualityfirstturf.com" });
    expect(await w.rows()).toHaveLength(0);
  });

  it("is for Admins only", async () => {
    const w = await world();
    await expect(w.sales.query(api.crm.quickbooks.overview, {})).rejects.toThrow(/Admin/);
    await expect(w.sales.mutation(api.crm.quickbooks.start, { now: NOW, returnTo: "https://crm.test" })).rejects.toThrow(/Admin/);
    await expect(w.sales.mutation(api.crm.quickbooks.disconnect, {})).rejects.toThrow(/Admin/);
  });

  it("says it is not set up, and refuses to start, without Intuit's keys", async () => {
    const w = await world();
    delete process.env.QBO_CLIENT_ID;
    expect((await w.admin.query(api.crm.quickbooks.overview, {})).available).toBe(false);
    await expect(w.admin.mutation(api.crm.quickbooks.start, { now: NOW, returnTo: "https://crm.test" })).rejects.toThrow(/not set up/);
  });
});

describe("one connection for all businesses", () => {
  it("a new Connect replaces the connection, and revokes the old company", async () => {
    const w = await world();
    await w.connect("1");
    await w.connect("2");
    await w.finishScheduled();
    expect(w.intuit.q.revoked).toEqual(["RT1"]);
    expect((await w.rows()).map((r) => r.realmId)).toEqual(["2"]);
  });

  it("reconnecting the same company keeps its access and leaves one row", async () => {
    const w = await world();
    await w.connect("777");
    await w.connect("777");
    await w.finishScheduled();
    expect(w.intuit.q.revoked).toEqual([]);
    const rows = await w.rows();
    expect(rows).toHaveLength(1);
    expect(await decryptToken(rows[0].refreshToken, KEY)).toBe("RT2");
  });

  it("folds in rows left from per-business connections: the newest shows, and Disconnect clears them all", async () => {
    const w = await world();
    await w.connect("777");
    const [row] = await w.rows();
    const { _id, _creationTime, ...copy } = row;
    void _id; void _creationTime;
    await w.base.run((ctx) => ctx.db.insert("quickbooksConnections", { ...copy, businessId: w.qft, realmId: "555", companyName: "Older Books", connectedAt: row.connectedAt - 1000 }));
    expect((await w.admin.query(api.crm.quickbooks.overview, {})).connection?.companyName).toBe("Turf Books 777");
    await w.admin.mutation(api.crm.quickbooks.disconnect, {});
    await w.finishScheduled();
    expect(await w.rows()).toHaveLength(0);
    expect(w.intuit.q.revoked.sort()).toEqual(["RT1", "RT1"]);
    expect((await w.admin.query(api.crm.quickbooks.overview, {})).connection).toBeNull();
  });

  it("still accepts a businessId from a page opened before the change", async () => {
    const w = await world();
    const { url } = await w.admin.mutation(api.crm.quickbooks.start, { businessId: w.qft, now: Date.now(), returnTo: "https://crm.test" });
    expect(url).toContain("appcenter.intuit.com");
    await w.admin.mutation(api.crm.quickbooks.disconnect, { businessId: w.qft });
  });
});

describe("keeping it alive", () => {
  it("refreshes the company and stores the new tokens", async () => {
    const w = await world();
    await w.connect("777");
    await w.base.action(internal.crm.quickbooks.refreshAll, {});
    expect(w.intuit.q.refreshedWith).toEqual(["RT1"]);
    const [r] = await w.rows();
    expect(await decryptToken(r.refreshToken, KEY)).toBe("RT2");
    expect(r.lastRefreshAt).toBeGreaterThan(0);
  });

  it("marks the connection Needs reconnecting when Intuit refuses, and keeps the row", async () => {
    const w = await world();
    await w.connect("777");
    w.intuit.q.failRefresh = true;
    await w.base.action(internal.crm.quickbooks.refreshAll, {});
    const rows = await w.rows();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("needsReconnect");
    // A connection that needs reconnecting is not refreshed again.
    await w.base.action(internal.crm.quickbooks.refreshAll, {});
    expect(w.intuit.q.refreshedWith).toHaveLength(1);
  });
});
