/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { encryptToken } from "../../convex/crm/lib/calendarCrypto";
import { SUBFOLDERS } from "../../convex/crm/lib/zohoDrive";
import { NOT_SHARED } from "../../convex/crm/projectDrive";
import { NOW, seeded } from "./pipelineSeed";

const KEY = Buffer.alloc(32, 7).toString("base64");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/* A pretend WorkDrive: folders by parent, a 409 for a name already in a folder (as WorkDrive does), and a 403 for folders a token may not touch. */
function fakeZoho() {
  const z = {
    calls: [] as { method: string; path: string; auth: string; body: Record<string, unknown> | null }[],
    folders: [] as { id: string; name: string; parent: string }[],
    /** Tokens WorkDrive refuses inside Launchpad Projects (not members). */
    outsiders: new Set<string>(),
    seq: 0,
  };
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    z.calls.push({ method, path: url.pathname, auth, body });
    if (url.pathname === "/oauth/v2/token") return json({ access_token: `AT-fresh-${++z.seq}`, expires_in_sec: 3600 });
    if (url.host !== "www.zohoapis.com") return json({ message: "not found" }, 404);
    if (z.outsiders.has(auth.replace("Zoho-oauthtoken ", ""))) return json({ errors: [{ id: "R008", title: "Permission denied" }] }, 403);
    const p = url.pathname.replace("/workdrive/api/v1", "");
    const attrs = (body?.data as { attributes: Record<string, string> } | undefined)?.attributes ?? {};
    const list = p.match(/^\/files\/([^/]+)\/files$/);
    if (list && method === "GET") {
      return json({ data: z.folders.filter((f) => f.parent === list[1]).map((f) => ({ id: f.id, type: "files", attributes: { name: f.name, is_folder: true, type: "folder" } })), links: { cursor: { has_next: false } } });
    }
    if (p === "/files" && method === "POST") {
      if (z.folders.some((f) => f.parent === attrs.parent_id && f.name.toLowerCase() === attrs.name.toLowerCase())) return json({ errors: [{ id: "R002", title: "Name already exists" }] }, 409);
      const id = `F${z.folders.length + 1}`;
      z.folders.push({ id, name: attrs.name, parent: attrs.parent_id });
      return json({ data: { id, type: "files", attributes: { name: attrs.name, is_folder: true, type: "folder", parent_id: attrs.parent_id, permalink: `https://workdrive.zoho.com/folder/${id}` } } });
    }
    return json({ message: "not found" }, 404);
  };
  return { z, impl };
}

async function world(opts: { setUp?: boolean } = {}) {
  const w = await seeded();
  const zoho = fakeZoho();
  vi.stubGlobal("fetch", zoho.impl);
  const users = await w.base.run((ctx) => ctx.db.query("users").collect());
  const sal = users.find((u) => u.email === "admin-test@example.com")!;
  const sam = users.find((u) => u.email === "sales-1@example.com")!;
  const ivan = users.find((u) => u.email === "inst-1@example.com")!;
  const refreshToken = await encryptToken("RT-secret", KEY);
  await w.base.run(async (ctx) => {
    for (const [u, token] of [[sal, "AT-admin"], [sam, "AT-sam"], [ivan, "AT-ivan"]] as const) {
      await ctx.db.insert("zohoAccounts", {
        userId: u._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken, accessToken: token, accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: true, driveEnabled: true, mailAccounts: [], driveTeamId: "T1", drivePrivateSpaceId: `PS-${token}`, connectedAt: 1, lastError: "",
      });
    }
    if (opts.setUp !== false) {
      await ctx.db.insert("driveSettings", { singleton: "default", teamFolderId: "TFL1", businessFolders: [{ businessId: w.qft, folderId: "BF-qft" }], setupUserId: sal._id, lastError: "" });
    }
  });
  const client = await w.base.run(async (ctx) => (await ctx.db.get((await ctx.db.get(w.project))!.clientId))!);
  /** Another project of the QFT client (same client, title of choice). */
  const another = (title: string, extra: { pipeline?: "Construction"; installerIds?: Id<"users">[]; businessId?: Id<"businesses"> } = {}) =>
    w.base.run(async (ctx) => {
      const businessId = extra.businessId ?? w.qft;
      const clientId = businessId === w.qft ? client._id : (await ctx.db.query("clients").collect()).find((c) => c.businessId === businessId)!._id;
      return await ctx.db.insert("opportunities", {
        businessId, clientId, code: `T-${title}`, title, pipeline: extra.pipeline ?? "Sales", stage: extra.pipeline ? "Construction Scheduled" : "Onsite Consultation",
        requestedAt: NOW, owner: "Unassigned", searchText: `${client.name} ${title}`, ...(extra.installerIds ? { installerIds: extra.installerIds } : {}),
      });
    });
  const posts = () => zoho.z.calls.filter((c) => c.method === "POST");
  const rows = () => w.base.run((ctx) => ctx.db.query("projectDriveFolders").collect());
  return { ...w, zoho, sal, sam, ivan, client, another, posts, rows };
}

beforeEach(() => {
  process.env.ZOHO_CAL_CLIENT_ID = "cal-client";
  process.env.ZOHO_CAL_CLIENT_SECRET = "cal-secret";
  process.env.CALENDAR_TOKEN_KEY = KEY;
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
  process.env.CRM_APP_URL = "https://crm.test";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project folders", { timeout: 30_000 }, () => {
  it("ensure creates the folder once and reuses it", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project });
    if (!("folderId" in r)) throw new Error(`expected a folder, got ${JSON.stringify(r)}`);
    const made = w.zoho.z.folders.find((f) => f.id === r.folderId)!;
    expect(made).toMatchObject({ name: `${w.client.name} - Test turf`, parent: "BF-qft" });
    expect(r.webUrl).toBe(`https://workdrive.zoho.com/folder/${r.folderId}`);
    // Made with Sam's own login, and the seven subfolders inside.
    expect(w.posts().every((c) => c.auth === "Zoho-oauthtoken AT-sam")).toBe(true);
    expect(w.zoho.z.folders.filter((f) => f.parent === r.folderId).map((f) => f.name)).toEqual([...SUBFOLDERS]);
    const [row] = await w.rows();
    expect(row).toMatchObject({ opportunityId: w.project, businessId: w.qft, folderId: r.folderId });
    expect(row.subfolders.map((s) => s.name)).toEqual([...SUBFOLDERS]);

    // Opened again, by Sam or the Admin: the same folder, nothing new in WorkDrive.
    const before = w.posts().length;
    expect(await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toEqual({ folderId: r.folderId, webUrl: r.webUrl });
    expect(await w.admin.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toEqual({ folderId: r.folderId, webUrl: r.webUrl });
    expect(w.posts().length).toBe(before);
    expect(await w.rows()).toHaveLength(1);
    // The list shows it has a folder.
    const list = await w.sales.query(api.crm.projectDrive.list, { businessId: w.qft, search: "Test turf", page: 1 });
    expect(list.rows.find((x) => x.id === w.project)?.folder?.webUrl).toBe(r.webUrl);
  });

  it("two projects with the same name get different folders", async () => {
    const w = await world();
    const twin = await w.another("Test turf");
    const a = await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project });
    const b = await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: twin });
    if (!("folderId" in a) || !("folderId" in b)) throw new Error("expected folders");
    expect(a.folderId).not.toBe(b.folderId);
    const names = [a, b].map((x) => w.zoho.z.folders.find((f) => f.id === x.folderId)!.name);
    expect(names).toEqual([`${w.client.name} - Test turf`, `${w.client.name} - Test turf (${twin.slice(-5)})`]);
  });

  it("an installer sees only assigned projects in the list", async () => {
    const w = await world();
    const mine = await w.another("Back yard", { pipeline: "Construction", installerIds: [w.ivan._id] });
    const notMine = await w.another("Front yard", { pipeline: "Construction" });
    const ivan = await w.installer.query(api.crm.projectDrive.list, { businessId: w.qft, search: "", page: 1 });
    expect(ivan.rows.map((r) => r.id)).toEqual([mine]);
    expect(ivan.hasMore).toBe(false);
    // Search does not widen it.
    expect((await w.installer.query(api.crm.projectDrive.list, { businessId: w.qft, search: "yard", page: 1 })).rows.map((r) => r.id)).toEqual([mine]);
    // The office sees both.
    const office = await w.office.query(api.crm.projectDrive.list, { businessId: w.qft, search: "yard", page: 1 });
    expect(office.rows.map((r) => r.id)).toEqual(expect.arrayContaining([mine, notMine]));
    // Someone from another business is refused.
    await expect(w.outsider.query(api.crm.projectDrive.list, { businessId: w.qft, search: "", page: 1 })).rejects.toThrow();
    // R18: people limited to assigned records are not in Launchpad Projects, so the assigned one says so and WorkDrive is not called.
    const before = w.posts().length;
    const r = await w.installer.action(api.crm.projectDrive.ensure, { opportunityId: mine });
    expect(r).toEqual({ unavailable: true, why: NOT_SHARED });
    expect(w.posts().length).toBe(before);
    // An unrestricted person still gets the folder.
    const o = await w.admin.action(api.crm.projectDrive.ensure, { opportunityId: mine });
    expect("folderId" in o).toBe(true);
  });

  it("the list pages with Previous / Next", async () => {
    const w = await world();
    const before = (await w.office.query(api.crm.projectDrive.list, { businessId: w.qft, search: "", page: 1 }));
    expect(before.pageSize).toBe(25);
    for (let i = 0; i < 30; i++) await w.another(`Lot ${i}`);
    const one = await w.office.query(api.crm.projectDrive.list, { businessId: w.qft, search: "", page: 1 });
    const two = await w.office.query(api.crm.projectDrive.list, { businessId: w.qft, search: "", page: 2 });
    expect(one.rows).toHaveLength(25);
    expect(one.hasMore).toBe(true);
    expect(two.rows.length).toBeGreaterThan(0);
    expect(new Set([...one.rows, ...two.rows].map((r) => r.id)).size).toBe(one.rows.length + two.rows.length);
  });

  it("ensure is refused for a project the caller cannot see", async () => {
    const w = await world();
    const notMine = await w.another("Front yard", { pipeline: "Construction" });
    await expect(w.installer.action(api.crm.projectDrive.ensure, { opportunityId: notMine })).rejects.toThrow("That project no longer exists.");
    await expect(w.installer.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).rejects.toThrow();
    await expect(w.outsider.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).rejects.toThrow();
    expect(w.zoho.z.calls).toHaveLength(0);
    expect(await w.rows()).toHaveLength(0);
  });

  it("without a Zoho connection ensure returns notConnected instead of throwing", async () => {
    const w = await world();
    // Pat (PM) has never connected Zoho.
    await w.base.run((ctx) => ctx.db.patch(w.project, { pipeline: "Construction", stage: "Construction Scheduled" }));
    const pat = await w.pm.action(api.crm.projectDrive.ensure, { opportunityId: w.project });
    expect(pat).toMatchObject({ notConnected: true });
    // Sam with WorkDrive turned off, then with a connection Zoho refused.
    const sam = async () => (await w.base.run((ctx) => ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sam._id)).unique()))!;
    const samId = (await sam())._id;
    await w.base.run((ctx) => ctx.db.patch(samId, { driveEnabled: false }));
    expect(await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toMatchObject({ notConnected: true });
    await w.base.run((ctx) => ctx.db.patch(samId, { driveEnabled: true, status: "needsReconnect" }));
    expect(await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toMatchObject({ notConnected: true });
    expect(w.zoho.z.calls).toHaveLength(0);
    expect(await w.rows()).toHaveLength(0);
  });

  it("before Launchpad Projects is set up, ensure says so (and that an Admin can set it up)", async () => {
    const w = await world({ setUp: false });
    expect(await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toMatchObject({ notSetUp: true, canSetUp: false });
    expect(await w.admin.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toMatchObject({ notSetUp: true, canSetUp: true });
    expect(w.zoho.z.calls).toHaveLength(0);
  });

  it("a business with no folder yet gets one with the setup Admin's login, and the project folder with the caller's", async () => {
    const w = await world();
    await w.base.run(async (ctx) => ctx.db.patch((await ctx.db.query("driveSettings").unique())!._id, { businessFolders: [] }));
    const r = await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project });
    if (!("folderId" in r)) throw new Error("expected a folder");
    const business = await w.base.run(async (ctx) => (await ctx.db.get(w.qft))!);
    const bf = w.zoho.z.folders.find((f) => f.parent === "TFL1")!;
    expect(bf.name).toBe(business.name);
    expect(w.posts().find((c) => (c.body as { data: { attributes: { parent_id: string } } }).data.attributes.parent_id === "TFL1")?.auth).toBe("Zoho-oauthtoken AT-admin");
    expect(w.zoho.z.folders.find((f) => f.id === r.folderId)?.parent).toBe(bf.id);
    expect(w.posts().find((c) => (c.body as { data: { attributes: { parent_id: string } } }).data.attributes.parent_id === bf.id)?.auth).toBe("Zoho-oauthtoken AT-sam");
    const s = await w.base.run(async (ctx) => (await ctx.db.query("driveSettings").unique())!);
    expect(s.businessFolders).toEqual([{ businessId: w.qft, folderId: bf.id }]);
  });

  it("someone WorkDrive has not let into Launchpad Projects gets a calm note", async () => {
    const w = await world();
    w.zoho.z.outsiders.add("AT-sam");
    expect(await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toMatchObject({ unavailable: true, why: expect.stringContaining("Ask an Admin") });
    expect(await w.rows()).toHaveLength(0);
  });

  it("two people opening a new project at once keep the first folder recorded", async () => {
    const w = await world();
    const first = await w.base.mutation(internal.crm.projectDrive.record, { opportunityId: w.project, businessId: w.qft, folderId: "A", webUrl: "https://workdrive.zoho.com/folder/A", now: 1 });
    const second = await w.base.mutation(internal.crm.projectDrive.record, { opportunityId: w.project, businessId: w.qft, folderId: "B", webUrl: "https://workdrive.zoho.com/folder/B", now: 2 });
    expect(first.folderId).toBe("A");
    expect(second.folderId).toBe("A");
    expect(await w.rows()).toHaveLength(1);
    // A folder already named for this project, made by the other person: the clash check finds their row instead of making "(xxxxx)".
    await w.base.run(async (ctx) => {
      for (const r of await ctx.db.query("projectDriveFolders").collect()) await ctx.db.delete(r._id);
    });
    const raced = await w.another("Raced");
    w.zoho.z.folders.push({ id: "THEIRS", name: `${w.client.name} - Raced`, parent: "BF-qft" });
    await w.base.mutation(internal.crm.projectDrive.record, { opportunityId: raced, businessId: w.qft, folderId: "THEIRS", webUrl: "https://workdrive.zoho.com/folder/THEIRS", now: 3 });
    const r = await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: raced });
    expect(r).toMatchObject({ folderId: "THEIRS" });
    expect(w.zoho.z.folders.filter((f) => f.name.startsWith(`${w.client.name} - Raced`))).toHaveLength(1);
  });

  it("ensureAsSetup makes the folder with the setup Admin's login and returns the subfolders", async () => {
    const w = await world();
    const f = await w.base.action(internal.crm.projectDrive.ensureAsSetup, { opportunityId: w.project });
    expect(f.subfolders.map((s) => s.name)).toEqual([...SUBFOLDERS]);
    expect(w.posts().every((c) => c.auth === "Zoho-oauthtoken AT-admin")).toBe(true);
    // The caller later gets the same folder.
    expect(await w.sales.action(api.crm.projectDrive.ensure, { opportunityId: w.project })).toMatchObject({ folderId: f.folderId });
  });
});
