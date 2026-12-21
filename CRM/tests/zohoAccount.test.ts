/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { decryptToken } from "../../convex/crm/lib/calendarCrypto";
import { ZOHO_SCOPES } from "../../convex/crm/lib/zohoScopes";
import { seeded } from "./pipelineSeed";

const KEY = Buffer.alloc(32, 7).toString("base64");

/* A pretend Zoho: sign-in server, Calendar, Mail accounts and WorkDrive. */
function fakeZoho() {
  const z = { calls: [] as string[], failRefresh: false, failMail: false, failDrive: false, oldPrivateSpaceRoute: false, revoked: 0, seq: 0 };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    z.calls.push(`${init?.method ?? "GET"} ${url.host}${url.pathname}`);
    if (url.pathname === "/oauth/v2/token/revoke") { z.revoked += 1; return json({ status: "success" }); }
    if (url.pathname === "/oauth/v2/token") {
      const grant = String((init?.body as URLSearchParams).get("grant_type"));
      if (grant === "refresh_token" && z.failRefresh) return json({ error: "invalid_grant" }, 400);
      return json({ access_token: `AT-secret-${++z.seq}`, ...(grant === "authorization_code" ? { refresh_token: "RT-secret" } : {}), expires_in_sec: 3600 });
    }
    if (url.host === "calendar.zoho.com" && url.pathname === "/api/v1/calendars") return json({ calendars: [{ uid: "cal1", name: "Sam's Calendar", isdefault: true, timezone: "America/Los_Angeles" }] });
    if (url.host === "mail.zoho.com" && url.pathname === "/api/accounts") {
      if (z.failMail) return json({ status: { code: 500, description: "boom" } }, 500);
      return json({ status: { code: 200, description: "success" }, data: [{ accountId: "1234567890123456789", primaryEmailAddress: "sam@qualityfirstturf.com" }] });
    }
    if (url.host === "www.zohoapis.com" && url.pathname.startsWith("/workdrive/api/v1")) {
      if (z.failDrive) return json({ errors: [{ title: "no" }] }, 500);
      const p = url.pathname.replace("/workdrive/api/v1", "");
      if (p === "/users/me") return json({ data: { id: "u1", type: "users" } });
      if (p === "/users/u1/teams") return json({ data: [{ id: "team1", type: "teams" }] });
      // R19: the documented route (currentuser, then the member's private space); the older team route is the fallback.
      if (p === "/teams/team1/currentuser" && !z.oldPrivateSpaceRoute) return json({ data: { id: "m1", type: "users" } });
      if (p === "/users/m1/privatespace" && !z.oldPrivateSpaceRoute) return json({ data: [{ id: "ps1", type: "privatespace" }] });
      if (p === "/teams/team1/privatespace" && z.oldPrivateSpaceRoute) return json({ data: [{ id: "ps-old", type: "privatespace" }] });
      if (p.startsWith("/teams/") || p.startsWith("/users/")) return json({ errors: [{ id: "F000", title: "not found" }] }, 404);
    }
    return json({ message: "not found" }, 404);
  };
  return { z, impl };
}

async function world(opts: { failMail?: boolean; failDrive?: boolean; oldPrivateSpaceRoute?: boolean } = {}) {
  const w = await seeded();
  const zoho = fakeZoho();
  zoho.z.oldPrivateSpaceRoute = opts.oldPrivateSpaceRoute ?? false;
  zoho.z.failMail = opts.failMail ?? false;
  zoho.z.failDrive = opts.failDrive ?? false;
  vi.stubGlobal("fetch", zoho.impl);
  const user = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.email === "sales-1@example.com")!;
  const start = await w.sales.mutation(api.crm.calendarConnect.start, { businessId: w.qft, now: Date.now() });
  const state = new URL(start.url).searchParams.get("state")!;
  const done = await w.base.action(internal.crm.calendarConnect.finish, { code: "the-code", state, accountsServer: "https://accounts.zoho.com" });
  const cals = () => w.base.run((ctx) => ctx.db.query("calendarConnections").collect());
  const accts = () => w.base.run((ctx) => ctx.db.query("zohoAccounts").collect());
  return { ...w, zoho, user, start, done, cals, accts };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
  process.env.ZOHO_CAL_CLIENT_ID = "cal-client";
  process.env.ZOHO_CAL_CLIENT_SECRET = "cal-secret";
  process.env.CALENDAR_TOKEN_KEY = KEY;
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
  process.env.CRM_APP_URL = "https://crm.test";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("one Zoho connection", () => {
  it("start asks for calendar, mail and WorkDrive scopes", async () => {
    const w = await world();
    expect(new URL(w.start.url).searchParams.get("scope")).toBe(ZOHO_SCOPES);
    for (const s of ["ZohoCalendar.event.ALL", "ZohoMail.messages.ALL", "WorkDrive.files.ALL"]) expect(ZOHO_SCOPES).toContain(s);
  });

  it("finish saves both rows from one grant", async () => {
    const w = await world();
    expect(w.done).toEqual({ ok: true });
    const [cal] = await w.cals();
    const [acct] = await w.accts();
    expect(await w.cals()).toHaveLength(1);
    expect(await w.accts()).toHaveLength(1);
    expect(await decryptToken(acct.refreshToken, KEY)).toBe("RT-secret");
    expect(await decryptToken(acct.refreshToken, KEY)).toBe(await decryptToken(cal.refreshToken, KEY));
    expect(acct).toMatchObject({
      userId: w.user._id, status: "connected", mailEnabled: true, driveEnabled: true, driveTeamId: "team1", drivePrivateSpaceId: "ps1", lastError: "", scopes: ZOHO_SCOPES,
      mailAccounts: [{ accountId: "1234567890123456789", address: "sam@qualityfirstturf.com", primary: true }],
    });
  });

  it("the private space comes from currentuser then the member's privatespace, and falls back to the team route", async () => {
    const w = await world();
    const [acct] = await w.accts();
    expect(acct.drivePrivateSpaceId).toBe("ps1");
    expect(w.zoho.z.calls).toContain("GET www.zohoapis.com/workdrive/api/v1/teams/team1/currentuser");
    expect(w.zoho.z.calls).toContain("GET www.zohoapis.com/workdrive/api/v1/users/m1/privatespace");
    expect(w.zoho.z.calls).not.toContain("GET www.zohoapis.com/workdrive/api/v1/teams/team1/privatespace");

    const old = await world({ oldPrivateSpaceRoute: true });
    const [acct2] = await old.accts();
    expect(acct2.drivePrivateSpaceId).toBe("ps-old");
    expect(acct2.lastError).toBe("");
    expect(old.zoho.z.calls).toContain("GET www.zohoapis.com/workdrive/api/v1/teams/team1/privatespace");
  });

  it("mail discovery failing still saves the calendar", async () => {
    const w = await world({ failMail: true });
    expect(w.done).toEqual({ ok: true });
    expect(await w.cals()).toHaveLength(1);
    const [acct] = await w.accts();
    expect(acct.mailAccounts).toEqual([]);
    expect(acct.lastError).toMatch(/Mail/);
    expect(acct.drivePrivateSpaceId).toBe("ps1");
  });

  it("a crash while saving the Zoho account still saves the calendar and schedules the first pull", async () => {
    const w = await seeded();
    const zoho = fakeZoho();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("mail.zoho.com")) throw Object.defineProperty(new Error("x"), "message", { get() { throw new Error("broken"); } });
      return zoho.impl(input, init);
    });
    const start = await w.sales.mutation(api.crm.calendarConnect.start, { businessId: w.qft, now: Date.now() });
    const done = await w.base.action(internal.crm.calendarConnect.finish, { code: "c", state: new URL(start.url).searchParams.get("state")!, accountsServer: "https://accounts.zoho.com" });
    expect(done).toEqual({ ok: true });
    const [cal] = await w.base.run((ctx) => ctx.db.query("calendarConnections").collect());
    expect(cal.lastError).toMatch(/Connect again/);
    const jobs = await w.base.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(jobs.some((j) => j.name.includes("pullConnection"))).toBe(true);
  });

  it("WorkDrive discovery failing still saves the calendar and mail", async () => {
    const w = await world({ failDrive: true });
    expect(w.done).toEqual({ ok: true });
    const [acct] = await w.accts();
    expect(acct.mailAccounts).toHaveLength(1);
    expect(acct.driveTeamId).toBeUndefined();
    expect(acct.lastError).toMatch(/WorkDrive/);
  });

  it("mine never returns a token", async () => {
    const w = await world();
    const mine = await w.sales.query(api.crm.zohoAccount.mine, {});
    expect(mine.account).toMatchObject({ status: "connected", mailEnabled: true, mailAddresses: [{ address: "sam@qualityfirstturf.com", primary: true }] });
    // The mailbox switcher on the Email tab needs each mailbox's id (the caller's own; mailbox.ts refuses anyone else's).
    expect(mine.account?.mailAddresses[0].accountId).toBe("1234567890123456789");
    expect(mine.calendar).toMatchObject({ on: true });
    const text = JSON.stringify(mine);
    expect(text).not.toContain("RT-secret");
    expect(text).not.toContain("AT-secret");
    expect(text).not.toContain((await w.accts())[0].refreshToken);
    expect((await w.pm.query(api.crm.zohoAccount.mine, {})).account).toBeNull();
  });

  it("invalid_grant marks needsReconnect and stops", async () => {
    const w = await world();
    await w.base.run(async (ctx) => { const [a] = await ctx.db.query("zohoAccounts").collect(); await ctx.db.patch(a._id, { accessToken: undefined, accessTokenExpiresAt: 0 }); });
    w.zoho.z.failRefresh = true;
    w.zoho.z.calls.length = 0;
    await expect(w.base.action(internal.crm.zohoAccount.accessToken, { userId: w.user._id })).rejects.toThrow(/Reconnect Zoho in Settings > My Zoho\./);
    expect((await w.accts())[0].status).toBe("needsReconnect");
    expect(w.zoho.z.calls).toHaveLength(1);
    // a second try does not call Zoho again
    await expect(w.base.action(internal.crm.zohoAccount.accessToken, { userId: w.user._id })).rejects.toThrow(/Reconnect/);
    expect(w.zoho.z.calls).toHaveLength(1);
  });

  it("a 400 that is not invalid_grant leaves the account connected and throws", async () => {
    const w = await world();
    await w.base.run(async (ctx) => { const [a] = await ctx.db.query("zohoAccounts").collect(); await ctx.db.patch(a._id, { accessToken: undefined, accessTokenExpiresAt: 0 }); });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "invalid_client" }), { status: 400, headers: { "content-type": "application/json" } }));
    await expect(w.base.action(internal.crm.zohoAccount.accessToken, { userId: w.user._id })).rejects.toThrow();
    expect((await w.accts())[0].status).toBe("connected");
  });

  it("returns the saved access token while it is fresh", async () => {
    const w = await world();
    w.zoho.z.calls.length = 0;
    expect(await w.base.action(internal.crm.zohoAccount.accessToken, { userId: w.user._id })).toMatch(/^AT-secret/);
    expect(w.zoho.z.calls).toHaveLength(0);
  });

  it("calendar off is skipped by the cron", async () => {
    const w = await world();
    const ids = () => w.base.query(internal.crm.calendarSync.activeIds, {});
    expect(await ids()).toHaveLength(1);
    await w.sales.mutation(api.crm.zohoAccount.setService, { service: "calendar", on: false });
    expect((await w.cals())[0].enabled).toBe(false);
    expect(await ids()).toHaveLength(0);
    expect((await w.sales.query(api.crm.zohoAccount.mine, {})).calendar?.on).toBe(false);
    await w.sales.mutation(api.crm.zohoAccount.setService, { service: "calendar", on: true });
    expect(await ids()).toHaveLength(1);
  });

  it("mail and WorkDrive switches and the calendar business are the caller's own", async () => {
    const w = await world();
    await w.sales.mutation(api.crm.zohoAccount.setService, { service: "mail", on: false });
    await w.sales.mutation(api.crm.zohoAccount.setService, { service: "drive", on: false });
    expect(await w.accts()).toMatchObject([{ mailEnabled: false, driveEnabled: false }]);
    await expect(w.sales.mutation(api.crm.zohoAccount.setCalendarBusiness, { businessId: w.other })).rejects.toThrow();
    await expect(w.pm.mutation(api.crm.zohoAccount.setService, { service: "mail", on: false })).rejects.toThrow(/Connect Zoho/);
  });

  it("check now schedules the calendar pull only when calendar is on", async () => {
    const w = await world();
    // Check now also starts the mailbox sync (Task 4); this test counts calendar pulls only.
    const pulls = async () => (await w.base.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter((s) => s.name.includes("calendarSync"));
    await w.sales.mutation(api.crm.zohoAccount.setService, { service: "calendar", on: false });
    const before = await pulls();
    await w.sales.mutation(api.crm.zohoAccount.syncNow, {});
    const after = await pulls();
    expect(after).toHaveLength(before.length);
    await w.sales.mutation(api.crm.zohoAccount.setService, { service: "calendar", on: true });
    const mid = await pulls();
    await w.sales.mutation(api.crm.zohoAccount.syncNow, {});
    const end = await pulls();
    expect(end.length).toBe(mid.length + 1);
  });

  it("disconnect removes both rows and revokes once", async () => {
    const w = await world();
    await w.sales.mutation(api.crm.zohoAccount.disconnect, {});
    expect(await w.cals()).toHaveLength(0);
    expect(await w.accts()).toHaveLength(0);
    await vi.waitFor(() => expect(w.zoho.z.revoked).toBe(1));
    expect((await w.sales.query(api.crm.zohoAccount.mine, {})).account).toBeNull();
  });

  it("disconnect keeps the client mail already copied from that mailbox", async () => {
    const w = await world();
    await w.base.run((ctx) => ctx.db.insert("clientMailMessages", {
      businessId: w.qft, clientId: w.clientId, zohoAccountId: "1234567890123456789", zohoMessageId: "m1", folderId: "f1", threadId: "t1", subject: "Hello", fromName: "Client", fromAddress: "c@example.com",
      toAddresses: ["sam@qualityfirstturf.com"], ccAddresses: [], direction: "incoming", receivedAt: 1, preview: "hi", hasAttachment: false, contentStatus: "stored", imagesHidden: false,
    }));
    await w.sales.mutation(api.crm.zohoAccount.disconnect, {});
    expect(await w.base.run((ctx) => ctx.db.query("clientMailMessages").collect())).toHaveLength(1);
  });
});
