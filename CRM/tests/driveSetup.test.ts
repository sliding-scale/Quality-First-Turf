/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { encryptToken } from "../../convex/crm/lib/calendarCrypto";
import { ADD_FAIL } from "../../convex/crm/driveSetup";
import { seeded } from "./pipelineSeed";
import { signedInAs } from "./helpers";

const KEY = Buffer.alloc(32, 7).toString("base64");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/* A pretend Zoho: the sign-in server (refresh can be made to fail) and the WorkDrive calls setup makes. Remembers what was created. */
function fakeZoho() {
  const z = {
    calls: [] as { method: string; path: string; auth: string; body: Record<string, unknown> | null }[],
    failRefresh: false, teamFolders: [] as { id: string; name: string }[], folders: [] as { id: string; name: string; parent: string }[], members: new Set<string>(), seq: 0,
  };
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    z.calls.push({ method, path: url.pathname, auth: new Headers(init?.headers).get("authorization") ?? "", body });
    if (url.pathname === "/oauth/v2/token") {
      if (z.failRefresh) return json({ error: "invalid_grant" }, 400);
      return json({ access_token: `AT-fresh-${++z.seq}`, expires_in_sec: 3600 });
    }
    if (url.host !== "www.zohoapis.com") return json({ message: "not found" }, 404);
    const p = url.pathname.replace("/workdrive/api/v1", "");
    const attrs = (body?.data as { attributes: Record<string, string> } | undefined)?.attributes ?? {};
    if (p === "/teams/T1/teamfolders" && method === "GET") return json({ data: z.teamFolders.map((f) => ({ id: f.id, type: "teamfolders", attributes: { name: f.name } })) });
    if (p === "/teamfolders" && method === "POST") {
      const id = `TFL${z.teamFolders.length + 1}`;
      z.teamFolders.push({ id, name: attrs.name });
      return json({ data: { id, type: "teamfolders", attributes: { name: attrs.name, parent_id: attrs.parent_id } } });
    }
    const list = p.match(/^\/files\/([^/]+)\/files$/);
    if (list && method === "GET") {
      return json({ data: z.folders.filter((f) => f.parent === list[1]).map((f) => ({ id: f.id, type: "files", attributes: { name: f.name, is_folder: true, type: "folder" } })), links: { cursor: { has_next: false } } });
    }
    if (p === "/files" && method === "POST") {
      const id = `BF${z.folders.length + 1}`;
      z.folders.push({ id, name: attrs.name, parent: attrs.parent_id });
      return json({ data: { id, type: "files", attributes: { name: attrs.name, is_folder: true, type: "folder", parent_id: attrs.parent_id } } });
    }
    if (p === "/members" && method === "POST") {
      const key = `${attrs.resource_id}|${attrs.email_id}`;
      if (z.members.has(key)) return json({ errors: [{ id: "R215", title: "Resource owned by user or already shared to user" }] }, 400);
      z.members.add(key);
      return json({ data: [{ id: `${attrs.resource_id}-1`, type: "members", attributes: { ...attrs, role_id: Number(attrs.role_id) } }] });
    }
    return json({ message: "not found" }, 404);
  };
  return { z, impl };
}

async function world() {
  const w = await seeded();
  const zoho = fakeZoho();
  vi.stubGlobal("fetch", zoho.impl);
  const users = await w.base.run((ctx) => ctx.db.query("users").collect());
  const sal = users.find((u) => u.email === "admin-test@example.com")!;
  const sam = users.find((u) => u.email === "sales-1@example.com")!;
  const pat = users.find((u) => u.email === "pm-1@example.com")!;
  const refreshToken = await encryptToken("RT-secret", KEY);
  await w.base.run(async (ctx) => {
    for (const [u, token, mailbox] of [[sal, "AT-admin", "sal@qualityfirstturf.com"], [sam, "AT-sam", "sam@qualityfirstturf.com"]] as const) {
      await ctx.db.insert("zohoAccounts", {
        userId: u._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken, accessToken: token, accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: true, driveEnabled: true, mailAccounts: [{ accountId: "1", address: mailbox, primary: true }], driveTeamId: "T1", drivePrivateSpaceId: "PS1", connectedAt: 1, lastError: "",
      });
    }
  });
  const businesses = await w.base.run((ctx) => ctx.db.query("businesses").collect());
  const done = () => w.base.finishAllScheduledFunctions(vi.runAllTimers);
  const account = (userId: Id<"users">) => w.base.run((ctx) => ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", userId)).unique());
  /** A Zoho connect as calendarConnect.finish makes it (Mail and WorkDrive discovery fail here, which does not matter). */
  const connect = (userId: Id<"users">, accessToken: string) =>
    w.base.action(internal.crm.zohoAccount.saveFromGrant, { userId, accountsUrl: "https://accounts.zoho.com", refreshToken, accessToken, accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x", now: Date.now() });
  const posts = (path: string) => zoho.z.calls.filter((c) => c.method === "POST" && c.path === `/workdrive/api/v1${path}`);
  return { ...w, zoho, sal, sam, pat, businesses, done, account, connect, posts };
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

describe("Launchpad Projects team folder", () => {
  it("only an Admin can set up", async () => {
    const w = await world();
    await expect(w.sales.action(api.crm.driveSetup.setUp, {})).rejects.toThrow("Only an Admin can do this.");
    await expect(w.office.action(api.crm.driveSetup.setUp, {})).rejects.toThrow("Only an Admin can do this.");
    expect(w.zoho.z.calls).toHaveLength(0);
    // Anyone with WorkDrive access can read the status.
    expect(await w.sales.query(api.crm.driveSetup.status, {})).toEqual({ ready: false, teamFolderId: null, businessFolders: [], setupBy: null, lastError: "" });
  });

  it("setup makes one team folder and a folder per business and remembers them", async () => {
    const w = await world();
    const r = await w.admin.action(api.crm.driveSetup.setUp, {});
    expect(r).toEqual({ teamFolderId: "TFL1", created: 1 + w.businesses.length });
    const [tf] = w.posts("/teamfolders");
    expect(w.posts("/teamfolders")).toHaveLength(1);
    expect(tf.auth).toBe("Zoho-oauthtoken AT-admin");
    expect(tf.body).toMatchObject({ data: { type: "teamfolders", attributes: { name: "Launchpad Projects", parent_id: "T1", is_public_within_team: false } } });
    expect(w.zoho.z.folders.map((f) => [f.name, f.parent]).sort()).toEqual(w.businesses.map((b) => [b.name, "TFL1"]).sort());

    const s = await w.sales.query(api.crm.driveSetup.status, {});
    expect(s.ready).toBe(true);
    expect(s.teamFolderId).toBe("TFL1");
    expect(s.setupBy).toBe("Sal");
    expect(s.lastError).toBe("");
    expect(s.businessFolders.map((b) => b.name).sort()).toEqual(w.businesses.map((b) => b.name).sort());
    for (const b of s.businessFolders) expect(w.zoho.z.folders.find((f) => f.id === b.folderId)?.name).toBe(b.name);
    const row = await w.base.run((ctx) => ctx.db.query("driveSettings").unique());
    expect(row?.setupUserId).toBe(w.sal._id);
    // No token in what staff can read.
    expect(JSON.stringify(s)).not.toContain("AT-");

    // Every connected person except the setup Admin is added as an Editor.
    await w.done();
    const adds = w.posts("/members");
    expect(adds).toHaveLength(1);
    expect(adds[0].body).toMatchObject({ data: { type: "members", attributes: { resource_id: "TFL1", email_id: "sam@qualityfirstturf.com", shared_type: "workspace", role_id: "5" } } });
    expect(adds[0].auth).toBe("Zoho-oauthtoken AT-admin");
  });

  it("running setup twice makes nothing new", async () => {
    const w = await world();
    await w.admin.action(api.crm.driveSetup.setUp, {});
    await w.done();
    const before = { tf: w.posts("/teamfolders").length, files: w.posts("/files").length };
    const again = await w.admin.action(api.crm.driveSetup.setUp, {});
    await w.done();
    expect(again).toEqual({ teamFolderId: "TFL1", created: 0 });
    expect(w.posts("/teamfolders").length).toBe(before.tf);
    expect(w.posts("/files").length).toBe(before.files);
    expect(await w.base.run((ctx) => ctx.db.query("driveSettings").collect())).toHaveLength(1);
    // Sam was already a member: Zoho's "already shared" counts as added, so no note.
    expect((await w.account(w.sam._id))!.lastError).toBe("");

    // A setup that stopped after making the folders but before saving them finds them by name instead of making more.
    await w.base.run(async (ctx) => {
      const row = (await ctx.db.query("driveSettings").unique())!;
      await ctx.db.patch(row._id, { teamFolderId: "", businessFolders: [], lastError: "Setup: stopped" });
    });
    const third = await w.admin.action(api.crm.driveSetup.setUp, {});
    expect(third).toEqual({ teamFolderId: "TFL1", created: 0 });
    expect(w.posts("/teamfolders").length).toBe(before.tf);
    expect(w.posts("/files").length).toBe(before.files);
  });

  it("a person who connects is added as editor", async () => {
    const w = await world();
    await w.admin.action(api.crm.driveSetup.setUp, {});
    await w.done();
    await w.connect(w.pat._id, "AT-pat");
    await w.done();
    const pat = w.posts("/members").find((c) => (c.body as { data: { attributes: { email_id: string } } }).data.attributes.email_id === "pm-1@example.com");
    expect(pat?.body).toMatchObject({ data: { attributes: { resource_id: "TFL1", role_id: "5", shared_type: "workspace" } } });
    expect(pat?.auth).toBe("Zoho-oauthtoken AT-admin");
    expect((await w.account(w.pat._id))!.lastError).not.toContain(ADD_FAIL);
  });

  it("before setup, a connect adds nobody", async () => {
    const w = await world();
    await w.connect(w.pat._id, "AT-pat");
    await w.done();
    expect(w.posts("/members")).toHaveLength(0);
    expect((await w.account(w.pat._id))!.lastError).not.toContain(ADD_FAIL);
  });

  it("when the setup Admin's connection is broken, adding fails visibly and retries on their reconnect", async () => {
    const w = await world();
    await w.admin.action(api.crm.driveSetup.setUp, {});
    await w.done();
    // Sal's token runs out and Zoho no longer accepts the refresh token.
    await w.base.run(async (ctx) => {
      const sal = (await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sal._id)).unique())!;
      await ctx.db.patch(sal._id, { accessToken: undefined, accessTokenExpiresAt: 0 });
    });
    w.zoho.z.failRefresh = true;
    await w.connect(w.pat._id, "AT-pat");
    await w.done();
    expect(w.posts("/members").some((c) => JSON.stringify(c.body).includes("pm-1@example.com"))).toBe(false);
    expect((await w.account(w.pat._id))!.lastError).toContain(ADD_FAIL);
    expect((await w.account(w.sal._id))!.status).toBe("needsReconnect");
    const s = await w.pm.query(api.crm.driveSetup.status, {});
    expect(s.lastError).toContain("pm-1@example.com");
    expect(s.lastError).toContain("must be connected again");
    expect(s.lastError).not.toContain("RT-secret");

    // Sal reconnects: Pat is tried again with Sal's new token, and the note goes.
    w.zoho.z.failRefresh = false;
    await w.connect(w.sal._id, "AT-admin-2");
    await w.done();
    const added = w.posts("/members").find((c) => JSON.stringify(c.body).includes("pm-1@example.com"));
    expect(added?.auth).toBe("Zoho-oauthtoken AT-admin-2");
    expect((await w.account(w.pat._id))!.lastError).not.toContain(ADD_FAIL);
  });
  it("people limited to assigned records are not added (R18); everyone else still is", async () => {
    const w = await world();
    const users = await w.base.run((ctx) => ctx.db.query("users").collect());
    const ivan = users.find((u) => u.email === "inst-1@example.com")!;
    // An Installer (assigned-only by default) connected before setup: setUp's add-everyone loop leaves them out.
    await w.connect(ivan._id, "AT-ivan");
    await w.done();
    await w.admin.action(api.crm.driveSetup.setUp, {});
    await w.done();
    const emails = () => w.posts("/members").map((c) => (c.body as { data: { attributes: { email_id: string } } }).data.attributes.email_id);
    expect(emails()).toEqual(["sam@qualityfirstturf.com"]);
    expect((await w.account(ivan._id))!.lastError).not.toContain(ADD_FAIL);
    // Connecting again after setup does not add them either, and leaves no error on their row.
    await w.connect(ivan._id, "AT-ivan-2");
    await w.done();
    expect(emails()).not.toContain("inst-1@example.com");
    expect((await w.account(ivan._id))!.lastError).not.toContain(ADD_FAIL);
    expect((await w.base.run((ctx) => ctx.db.query("driveSettings").unique()))!.lastError).toBe("");
    // A normal person who connects is still added.
    await w.connect(w.pat._id, "AT-pat");
    await w.done();
    expect(emails()).toContain("pm-1@example.com");
    // A Sales person an Admin switched to "assigned records only" is left out too.
    await w.base.run(async (ctx) => {
      await ctx.db.patch(w.pat._id, { assignedOnly: true });
      const row = (await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.pat._id)).unique())!;
      await ctx.db.patch(row._id, { lastError: ADD_FAIL });
    });
    const before = w.posts("/members").length;
    await w.connect(w.pat._id, "AT-pat-2");
    await w.done();
    expect(w.posts("/members").length).toBe(before);
    expect((await w.account(w.pat._id))!.lastError).not.toContain(ADD_FAIL);
  });

  it("another Admin takes over setup when the setup Admin's connection is gone or needs reconnecting", async () => {
    const w = await world();
    await w.admin.action(api.crm.driveSetup.setUp, {});
    await w.done();
    const ada = await signedInAs(w.base, { key: "admin-2", roles: ["admin"], name: "Ada" });
    const adaId = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.email === "admin-2@example.com")!._id;
    const setupUser = async () => (await w.base.run((ctx) => ctx.db.query("driveSettings").unique()))!.setupUserId;
    const refreshToken = await encryptToken("RT-secret", KEY);
    await w.base.run((ctx) =>
      ctx.db.insert("zohoAccounts", {
        userId: adaId, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken, accessToken: "AT-ada", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: true, driveEnabled: true, mailAccounts: [{ accountId: "7", address: "ada@qualityfirstturf.com", primary: true }], driveTeamId: "T1", drivePrivateSpaceId: "PS7", connectedAt: 1, lastError: "",
      }),
    );
    // While Sal is connected, Ada running setup keeps Sal as the setup Admin.
    await ada.action(api.crm.driveSetup.setUp, {});
    await w.done();
    expect(await setupUser()).toBe(w.sal._id);

    // Sal needs reconnecting: Ada takes over, the team folder is kept, and her login is used from then on.
    await w.base.run(async (ctx) => {
      const sal = (await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sal._id)).unique())!;
      await ctx.db.patch(sal._id, { status: "needsReconnect" });
    });
    const r = await ada.action(api.crm.driveSetup.setUp, {});
    expect(r.teamFolderId).toBe("TFL1");
    expect(await setupUser()).toBe(adaId);
    expect(w.posts("/teamfolders")).toHaveLength(1);
    await w.connect(w.pat._id, "AT-pat");
    await w.done();
    const pat = w.posts("/members").find((c) => JSON.stringify(c.body).includes("pm-1@example.com"));
    expect(pat?.auth).toBe("Zoho-oauthtoken AT-ada");

    // Ada disconnects (her row is gone): Sal, reconnected, takes it back.
    await w.base.run(async (ctx) => {
      const sal = (await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sal._id)).unique())!;
      await ctx.db.patch(sal._id, { status: "connected" });
      const a = (await ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", adaId)).unique())!;
      await ctx.db.delete(a._id);
    });
    await w.admin.action(api.crm.driveSetup.setUp, {});
    expect(await setupUser()).toBe(w.sal._id);
  });
});
