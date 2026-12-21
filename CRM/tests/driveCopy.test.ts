/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { api, internal } from "../../convex/_generated/api";
import type { TableNames } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { encryptToken } from "../../convex/crm/lib/calendarCrypto";
import { DRIVE_EXCLUDED, DRIVE_SOURCES } from "../../convex/crm/lib/driveSources";
import { RUN_LIMITS } from "../../convex/crm/driveCopy";
import { NOW, seeded } from "./pipelineSeed";

const KEY = Buffer.alloc(32, 7).toString("base64");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/* A pretend WorkDrive: folders and files by parent, a 409 for a name already in a folder, and switches for the upload's answer. */
function fakeZoho() {
  const z = {
    calls: [] as { method: string; path: string; auth: string }[],
    items: [] as { id: string; name: string; parent: string; folder: boolean }[],
    uploads: [] as { parent: string; name: string; auth: string }[],
    /** What the next uploads answer: ok, 429, 401, 500, or 409 for every name. */
    upload: "ok" as "ok" | "429" | "401" | "500" | "409",
    /** What Zoho's token endpoint answers: ok, or a 500. */
    token: "ok" as "ok" | "500",
    seq: 0,
  };
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    z.calls.push({ method, path: url.pathname, auth });
    if (url.pathname === "/oauth/v2/token") {
      if (z.token === "500") return json({ error: "server error" }, 500);
      return json({ access_token: `AT-fresh-${++z.seq}`, expires_in_sec: 3600 });
    }
    if (url.host !== "www.zohoapis.com") return json({ message: "not found" }, 404);
    const p = url.pathname.replace("/workdrive/api/v1", "");
    const list = p.match(/^\/files\/([^/]+)\/files$/);
    if (list && method === "GET") {
      return json({ data: z.items.filter((f) => f.parent === list[1]).map((f) => ({ id: f.id, type: "files", attributes: { name: f.name, is_folder: f.folder, type: f.folder ? "folder" : "file" } })), links: { cursor: { has_next: false } } });
    }
    if (p === "/files" && method === "POST") {
      const attrs = (JSON.parse(String(init?.body)) as { data: { attributes: Record<string, string> } }).data.attributes;
      if (z.items.some((f) => f.parent === attrs.parent_id && f.name.toLowerCase() === attrs.name.toLowerCase())) return json({ errors: [{ id: "R002", title: "Name already exists" }] }, 409);
      const id = `F${++z.seq}`;
      z.items.push({ id, name: attrs.name, parent: attrs.parent_id, folder: true });
      return json({ data: { id, type: "files", attributes: { name: attrs.name, is_folder: true, type: "folder", parent_id: attrs.parent_id, permalink: `https://workdrive.zoho.com/folder/${id}` } } });
    }
    if (p === "/upload" && method === "POST") {
      const form = init?.body as FormData;
      const parent = String(form.get("parent_id"));
      const name = decodeURIComponent(String(form.get("filename")));
      z.uploads.push({ parent, name, auth });
      if (z.upload === "429") return json({ errors: [{ id: "F429", title: "Too many requests" }] }, 429);
      if (z.upload === "500") return json({ errors: [{ id: "F000", title: "General Exception" }] }, 500);
      if (z.upload === "401") return json({ errors: [{ id: "F401", title: "Invalid OAuth token" }] }, 401);
      if (z.upload === "409") return json({ errors: [{ id: "R002", title: "File with same name exists" }] }, 409);
      if (z.items.some((f) => f.parent === parent && f.name.toLowerCase() === name.toLowerCase())) return json({ errors: [{ id: "R002", title: "File with same name exists" }] }, 409);
      const id = `FILE${++z.seq}`;
      z.items.push({ id, name, parent, folder: false });
      return json({ data: [{ type: "files", attributes: { resource_id: id, FileName: name, parent_id: parent } }] });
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
  const refreshToken = await encryptToken("RT-secret", KEY);
  await w.base.run(async (ctx) => {
    await ctx.db.insert("zohoAccounts", {
      userId: sal._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken, accessToken: "AT-admin", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
      mailEnabled: true, driveEnabled: true, mailAccounts: [], driveTeamId: "T1", drivePrivateSpaceId: "PS-admin", connectedAt: 1, lastError: "",
    });
    if (opts.setUp !== false) {
      await ctx.db.insert("driveSettings", { singleton: "default", teamFolderId: "TFL1", businessFolders: [{ businessId: w.qft, folderId: "BF-qft" }], setupUserId: sal._id, lastError: "" });
    }
  });
  const store = (text: string, type = "image/jpeg") => w.base.run((ctx) => ctx.storage.store(new Blob([text], { type })));
  const addFile = async (name: string, project = w.project) => {
    const storageId = await store(`file ${name}`, "application/pdf");
    await w.base.run((ctx) => ctx.db.insert("opportunityFiles", { businessId: w.qft, opportunityId: project, storageId, name, contentType: "application/pdf", size: 10, kind: "other", uploadedByName: "Sam", createdAt: NOW }));
    return storageId;
  };
  const copies = () => w.base.run((ctx) => ctx.db.query("driveCopies").collect());
  const begin = () => w.base.run(async (ctx) => ctx.db.patch((await ctx.db.query("driveSettings").unique())!._id, { copyStarted: true }));
  const tick = () => w.base.action(internal.crm.driveCopy.tick, {});
  /** The project's subfolder in the fake WorkDrive, once the copy job made it. */
  const subfolder = async (name: string, project = w.project) => {
    const row = await w.base.run((ctx) => ctx.db.query("projectDriveFolders").withIndex("by_opportunity", (q) => q.eq("opportunityId", project)).unique());
    return row?.subfolders.find((s) => s.name === name)?.folderId;
  };
  return { ...w, zoho, sal, store, addFile, copies, begin, tick, subfolder };
}

beforeEach(() => {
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

type VJson = { type: string; tableName?: string; value?: unknown; values?: { fieldType: VJson } };

/** Every path in a validator's JSON that holds a `_storage` id, written as driveSources writes them ("areas[].sections[].photoIds[]"). */
function storagePaths(v: VJson, path: string, out: Set<string>) {
  if (v.type === "id" && v.tableName === "_storage") out.add(path);
  else if (v.type === "object") for (const [k, f] of Object.entries(v.value as Record<string, { fieldType: VJson }>)) storagePaths(f.fieldType, path ? `${path}.${k}` : k, out);
  else if (v.type === "array") storagePaths(v.value as VJson, `${path}[]`, out);
  else if (v.type === "union") for (const m of v.value as VJson[]) storagePaths(m, path, out);
  else if (v.type === "record" && v.values) storagePaths(v.values.fieldType, `${path}.*`, out);
}

describe("copying uploads to WorkDrive", { timeout: 60_000 }, () => {
  it("every storage field in the schema is a source or excluded", () => {
    const found = new Map<string, Set<string>>();
    for (const [table, def] of Object.entries(schema.tables)) {
      const paths = new Set<string>();
      storagePaths((def as unknown as { validator: { json: VJson } }).validator.json, "", paths);
      if (paths.size) found.set(table, paths);
    }
    const excluded = new Set<string>(DRIVE_EXCLUDED);
    for (const [table, paths] of found) {
      if (excluded.has(table)) continue;
      const src = DRIVE_SOURCES.find((s) => s.table === table);
      expect(src, `${table} has storage (${[...paths].join(", ")}) but is neither a source nor excluded`).toBeDefined();
      expect(new Set(src!.storageFields), `${table}'s storage fields`).toEqual(paths);
    }
    // No stale entries: every source and exclusion still has storage.
    for (const s of DRIVE_SOURCES) expect(found.has(s.table), `${s.table} has no storage field`).toBe(true);
    for (const t of DRIVE_EXCLUDED) expect(found.has(t), `${t} has no storage field`).toBe(true);
    expect(new Set(DRIVE_SOURCES.map((s) => s.table)).size).toBe(DRIVE_SOURCES.length);
  });

  it("the scan queues each file once", async () => {
    const w = await world();
    const plan = await w.addFile("plan.pdf");
    const photo = await w.store("photo");
    // The same visit photo on the visit and on a quote line: one row, filed under Visit photos.
    await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      await ctx.db.insert("opportunityVisits", {
        businessId: w.qft, opportunityId: w.project, notes: "", updatedAt: NOW, updatedByName: "x",
        areas: [{ id: "a", label: "Front", service: "Turf", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [photo], sections: [{ id: "s", name: "A", length: null, width: null, size: null, photoIds: [photo] }] }],
      });
      const quoteId = await ctx.db.insert("quotes", {
        businessId: w.qft, clientId: p.clientId, opportunityId: w.project, number: 9001, title: "Q", status: "Draft", salesperson: "Sam", createdAt: NOW,
        introHeading: "", introText: "", clientMessage: "", contract: "", depositPercent: 0, totalCents: 0, searchText: "Q",
      });
      await ctx.db.insert("quoteLineItems", { quoteId, position: 0, name: "Turf", description: "", quantity: 1, unitPriceCents: 0, optional: false, selected: true, visitPhotoIds: [photo] });
    });
    for (let i = 0; i < 3; i++) for (const s of DRIVE_SOURCES) await w.base.mutation(internal.crm.driveCopy.scan, { table: s.table });
    const rows = await w.copies();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.storageId === plan)).toMatchObject({ sourceTable: "opportunityFiles", subfolder: "Files", fileName: "plan.pdf", status: "queued", opportunityId: w.project });
    expect(rows.find((r) => r.storageId === photo)).toMatchObject({ sourceTable: "opportunityVisits", subfolder: "Visit photos", status: "queued" });
    expect(rows.find((r) => r.storageId === photo)!.fileName).toMatch(/^opportunityVisits-.{8}\.jpg$/);
  });

  it("a new upload after the backfill is queued by the next scan, and so is a photo added to an older row", async () => {
    const w = await world();
    await w.addFile("one.pdf");
    expect(await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunityFiles" })).toEqual({ queued: 1, done: true });
    const two = await w.addFile("two.pdf");
    await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunityFiles" });
    expect((await w.copies()).map((r) => r.storageId)).toContain(two);

    // A signed contract added to the project row itself after its first pass.
    await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunities" });
    const contract = await w.store("contract", "application/pdf");
    await w.base.run((ctx) => ctx.db.patch(w.project, { signedContractId: contract, signedContractName: "Contract" }));
    for (let i = 0; i < 3; i++) await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunities" });
    expect((await w.copies()).find((r) => r.storageId === contract)).toMatchObject({ sourceTable: "opportunities", fileName: "Contract.pdf", subfolder: "Files" });
    const cursor = await w.base.run((ctx) => ctx.db.query("driveScanCursors").withIndex("by_table", (q) => q.eq("sourceTable", "opportunities")).unique());
    expect(cursor?.done).toBe(true);
  });

  it("copies into the project's subfolder with the setup Admin's login and keeps the Convex file", async () => {
    const w = await world();
    const plan = await w.addFile("plan.pdf");
    await w.begin();
    await w.tick();
    const [row] = await w.copies();
    expect(row).toMatchObject({ status: "copied", fileName: "plan.pdf", attempts: 0 });
    const files = await w.subfolder("Files");
    expect(w.zoho.z.uploads).toEqual([{ parent: files, name: "plan.pdf", auth: "Zoho-oauthtoken AT-admin" }]);
    expect(row.workdriveFileId).toBe(w.zoho.z.items.find((i) => i.name === "plan.pdf")!.id);
    // The Convex file is never deleted.
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(plan)) !== null)).toBe(true);
    // Nothing is sent twice.
    await w.tick();
    expect(w.zoho.z.uploads).toHaveLength(1);
  });

  it("one run sends up to 50 files, so a first copy of a few dozen files is done in one run (user, 2026-12-21)", async () => {
    const w = await world();
    for (let i = 1; i <= 36; i++) await w.addFile(`f${i}.pdf`);
    await w.begin();
    await w.tick();
    expect((await w.copies()).filter((r) => r.status === "copied")).toHaveLength(36);
  });

  it("a 409 makes a renamed copy", async () => {
    const w = await world();
    await w.addFile("plan.pdf");
    await w.base.action(internal.crm.projectDrive.ensureAsSetup, { opportunityId: w.project });
    const files = (await w.subfolder("Files"))!;
    w.zoho.z.items.push({ id: "OLD", name: "plan.pdf", parent: files, folder: false });
    await w.begin();
    await w.tick();
    expect(w.zoho.z.uploads.map((u) => u.name)).toEqual(["plan.pdf", "plan (2).pdf"]);
    expect((await w.copies())[0]).toMatchObject({ status: "copied", fileName: "plan (2).pdf" });
  });

  it("a 429 stops the run without counting a failure", async () => {
    const w = await world();
    await w.addFile("a.pdf");
    await w.addFile("b.pdf");
    await w.begin();
    w.zoho.z.upload = "429";
    await w.tick();
    expect(w.zoho.z.uploads).toHaveLength(1); // the second file was not tried
    for (const r of await w.copies()) expect(r).toMatchObject({ status: "queued", attempts: 0, lastError: "" });
    expect((await w.copies()).every((r) => r.claimedUntil === undefined)).toBe(true);
    // The next run sends both.
    w.zoho.z.upload = "ok";
    await w.tick();
    expect((await w.copies()).map((r) => r.status)).toEqual(["copied", "copied"]);
  });

  it("a run stops after its time or byte limit and leaves the rest queued for the next run", async () => {
    const saved = { ...RUN_LIMITS };
    try {
      const w = await world();
      for (const n of ["a.pdf", "b.pdf", "c.pdf"]) await w.addFile(n);
      await w.begin();
      // Byte limit: the first file's bytes already reach it, so one file goes per run.
      RUN_LIMITS.bytes = 1;
      await w.tick();
      expect(w.zoho.z.uploads).toHaveLength(1);
      let rows = await w.copies();
      expect(rows.filter((r) => r.status === "copied")).toHaveLength(1);
      for (const r of rows.filter((r) => r.status === "queued")) expect(r).toMatchObject({ attempts: 0, lastError: "" });
      expect(rows.every((r) => r.claimedUntil === undefined)).toBe(true);
      expect((await w.base.run((ctx) => ctx.db.query("driveSettings").unique()))!.copyLastError ?? "").toBe("");
      // Time limit: already used up, so again only the first file of the run is sent.
      RUN_LIMITS.bytes = saved.bytes;
      RUN_LIMITS.ms = 0;
      await w.tick();
      expect(w.zoho.z.uploads).toHaveLength(2);
      // Normal limits: the last one goes.
      RUN_LIMITS.ms = saved.ms;
      await w.tick();
      rows = await w.copies();
      expect(rows.map((r) => r.status)).toEqual(["copied", "copied", "copied"]);
    } finally {
      Object.assign(RUN_LIMITS, saved);
    }
  });

  it("three failures leave the row failed with its error and retry queues it again", async () => {
    const w = await world();
    await w.addFile("a.pdf");
    await w.begin();
    w.zoho.z.upload = "500";
    await w.tick();
    expect((await w.copies())[0]).toMatchObject({ status: "queued", attempts: 1, lastError: "General Exception" });
    await w.tick();
    await w.tick();
    const [row] = await w.copies();
    expect(row).toMatchObject({ status: "failed", attempts: 3, lastError: "General Exception" });
    await w.tick();
    expect(w.zoho.z.uploads).toHaveLength(3); // a failed row is not tried again by itself

    const p = await w.admin.query(api.crm.driveCopy.progress, {});
    expect(p.counts).toEqual({ queued: 0, copied: 0, failed: 1, skipped: 0 });
    expect(p.more).toEqual({ queued: false, copied: false, failed: false, skipped: false });
    expect(p.failed).toEqual([expect.objectContaining({ id: row._id, fileName: "a.pdf", error: "General Exception", attempts: 3 })]);

    vi.useFakeTimers();
    expect(await w.admin.mutation(api.crm.driveCopy.retry, { ids: [row._id] })).toBe(1);
    vi.useRealTimers();
    expect((await w.copies())[0]).toMatchObject({ status: "queued", attempts: 0, lastError: "" });
    w.zoho.z.upload = "ok";
    await w.tick();
    expect((await w.copies())[0]).toMatchObject({ status: "copied" });
    // Retrying a copied row does nothing, so it is never sent twice.
    expect(await w.admin.mutation(api.crm.driveCopy.retry, { ids: [row._id] })).toBe(0);
  });

  it("the Convex file is never deleted, whatever happens to the copy", async () => {
    const w = await world();
    const ok = await w.addFile("ok.pdf");
    await w.begin();
    await w.tick();
    const bad = await w.addFile("bad.pdf");
    w.zoho.z.upload = "500";
    for (let i = 0; i < 4; i++) await w.tick();
    expect((await w.copies()).map((r) => r.status).sort()).toEqual(["copied", "failed"]);
    for (const id of [ok, bad]) expect(await w.base.run(async (ctx) => (await ctx.storage.get(id)) !== null)).toBe(true);
  });

  it("workAreas is read but never written", async () => {
    const w = await world();
    const photo = await w.store("forms photo");
    await w.base.run(async (ctx) => {
      const projectId = await ctx.db.insert("projects", {
        status: "on-site saved", firstName: "Fay", lastName: "Form", phone: "", email: "", street1: "", street2: "", city: "", state: "", zip: "", services: [], products: [], addOns: [],
        answers: [], notes: "", measurements: [], jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null,
      } as never);
      await ctx.db.insert("workAreas", { projectId, label: "Back", length: null, width: null, quantity: null, notes: "", photoIds: [photo] });
      await ctx.db.patch(w.project, { sourceProjectId: projectId });
    });
    // Every source table, as it is before the job runs.
    const snapshot = () => w.base.run(async (ctx) => {
      const out: Record<string, unknown[]> = {};
      for (const s of DRIVE_SOURCES) out[s.table] = await ctx.db.query(s.table as TableNames).collect();
      out.projects = await ctx.db.query("projects").collect();
      return out;
    });
    const before = await snapshot();
    await w.begin();
    await w.tick();
    expect(await snapshot()).toEqual(before);
    const row = (await w.copies()).find((r) => r.storageId === photo);
    expect(row).toMatchObject({ sourceTable: "workAreas", subfolder: "Visit photos", status: "copied", opportunityId: w.project });
    expect(w.zoho.z.uploads.find((u) => u.name === row!.fileName)?.parent).toBe(await w.subfolder("Visit photos"));
  });

  it("a file whose project is gone is skipped", async () => {
    const w = await world();
    const gone = await w.base.run(async (ctx) => {
      const p = (await ctx.db.get(w.project))!;
      return await ctx.db.insert("opportunities", { businessId: w.qft, clientId: p.clientId, code: "GONE", title: "Gone", pipeline: "Sales", stage: "Onsite Consultation", requestedAt: NOW, owner: "Unassigned", searchText: "gone" });
    });
    await w.addFile("old.pdf", gone);
    await w.begin();
    await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunityFiles" });
    await w.base.run((ctx) => ctx.db.delete(gone));
    await w.tick();
    expect((await w.copies())[0]).toMatchObject({ status: "skipped", lastError: "The project no longer exists." });
    expect(w.zoho.z.uploads).toHaveLength(0);
  });

  it("before setup, or with the setup Admin's login refused, nothing is sent and rows stay queued with the reason shown", async () => {
    const w = await world({ setUp: false });
    await w.addFile("a.pdf");
    await expect(w.admin.mutation(api.crm.driveCopy.start, {})).rejects.toThrow("not set up");
    await w.base.run(async (ctx) => {
      await ctx.db.insert("driveSettings", { singleton: "default", teamFolderId: "TFL1", businessFolders: [{ businessId: w.qft, folderId: "BF-qft" }], setupUserId: w.sal._id, lastError: "", copyStarted: true });
      await ctx.db.patch((await ctx.db.query("zohoAccounts").first())!._id, { status: "needsReconnect" });
    });
    await w.tick();
    expect((await w.copies())[0]).toMatchObject({ status: "queued", attempts: 0 });
    expect(w.zoho.z.calls).toHaveLength(0);
    const p = await w.admin.query(api.crm.driveCopy.progress, {});
    expect(p.started).toBe(true);
    expect(p.blocked).toMatch(/connected again/);
    expect(p.counts.queued).toBe(1);
  });

  it("only an Admin sees the progress or starts and retries copying; start only sets the flag", async () => {
    const w = await world();
    await expect(w.sales.query(api.crm.driveCopy.progress, {})).rejects.toThrow("Only an Admin");
    await expect(w.office.mutation(api.crm.driveCopy.start, {})).rejects.toThrow("Only an Admin");
    await expect(w.pm.mutation(api.crm.driveCopy.retry, { ids: [] })).rejects.toThrow("Only an Admin");
    await w.addFile("a.pdf");
    vi.useFakeTimers();
    await w.admin.mutation(api.crm.driveCopy.start, {});
    vi.useRealTimers();
    expect((await w.admin.query(api.crm.driveCopy.progress, {})).started).toBe(true);
    expect(w.zoho.z.uploads).toHaveLength(0); // nothing copied inline
    // Not started: the cron does nothing.
    await w.base.run(async (ctx) => ctx.db.patch((await ctx.db.query("driveSettings").unique())!._id, { copyStarted: false }));
    await w.tick();
    expect(await w.copies()).toHaveLength(0);
  });

  it("a scan stays inside its lookup budget: huge rows with repeated photos are queued over several calls, each once", async () => {
    const w = await world();
    const photos: Id<"_storage">[] = [];
    for (let i = 0; i < 30; i++) photos.push(await w.store(`p${i}`));
    const visit = (ids: Id<"_storage">[]) => w.base.run((ctx) => ctx.db.insert("opportunityVisits", {
      businessId: w.qft, opportunityId: w.project, notes: "", updatedAt: NOW, updatedByName: "x",
      areas: [{ id: "a", label: "Front", service: "Turf", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: ids }],
    }));
    // One row with all 30 photos (far over a budget of 8), then saved copies repeating them.
    await visit(photos);
    await visit(photos.slice(0, 10));
    await visit([...photos.slice(20), ...photos.slice(0, 5)]);
    let calls = 0;
    for (; calls < 60; calls++) {
      const r = await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunityVisits", budget: 8 });
      if (r.done) break;
    }
    expect(calls).toBeGreaterThan(3);
    const rows = await w.copies();
    expect(rows).toHaveLength(30);
    expect(new Set(rows.map((r) => r.storageId)).size).toBe(30);
    const cursor = await w.base.run((ctx) => ctx.db.query("driveScanCursors").withIndex("by_table", (q) => q.eq("sourceTable", "opportunityVisits")).unique());
    expect(cursor).toMatchObject({ done: true, afterCreationTime: 0 });
    expect(cursor?.partialRowId).toBeUndefined();
  });

  it("a table whose scan throws is recorded and does not stop the other tables or the copying", async () => {
    const w = await world();
    await w.addFile("plan.pdf");
    const src = DRIVE_SOURCES.find((s) => s.table === "workAreas")!;
    const real = src.projectOf;
    src.projectOf = async () => { throw new Error("boom"); };
    try {
      await w.base.run(async (ctx) => {
        const projectId = await ctx.db.insert("projects", {
          status: "on-site saved", firstName: "F", lastName: "F", phone: "", email: "", street1: "", street2: "", city: "", state: "", zip: "", services: [], products: [], addOns: [],
          answers: [], notes: "", measurements: [], jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null,
        } as never);
        await ctx.db.insert("workAreas", { projectId, label: "Back", length: null, width: null, quantity: null, notes: "", photoIds: [] });
      });
      await w.begin();
      await w.tick();
    } finally {
      src.projectOf = real;
    }
    expect((await w.copies())[0]).toMatchObject({ sourceTable: "opportunityFiles", status: "copied" });
    const p = await w.admin.query(api.crm.driveCopy.progress, {});
    expect(p.scanErrors).toEqual([{ table: "workAreas", error: "boom" }]);
    // The next scan that works clears it.
    await w.tick();
    expect((await w.admin.query(api.crm.driveCopy.progress, {})).scanErrors).toEqual([]);
  });

  it("a setup token that cannot be refreshed, or a 401 from WorkDrive, stops the run with the reason on the panel, cleared once a run gets through", async () => {
    const w = await world();
    await w.addFile("a.pdf");
    await w.begin();
    // The access token has run out and Zoho's token endpoint fails (not invalid_grant): the account stays connected.
    await w.base.run(async (ctx) => ctx.db.patch((await ctx.db.query("zohoAccounts").first())!._id, { accessTokenExpiresAt: 0 }));
    w.zoho.z.token = "500";
    await w.tick();
    expect(w.zoho.z.uploads).toHaveLength(0);
    expect((await w.copies())[0]).toMatchObject({ status: "queued", attempts: 0 });
    let p = await w.admin.query(api.crm.driveCopy.progress, {});
    expect(p.blocked).toMatch(/setup Admin's/);
    expect(p.blockedAt).not.toBeNull();

    // Token fine, but WorkDrive answers 401 to the upload.
    w.zoho.z.token = "ok";
    w.zoho.z.upload = "401";
    await w.tick();
    expect((await w.copies())[0]).toMatchObject({ status: "queued", attempts: 0 });
    p = await w.admin.query(api.crm.driveCopy.progress, {});
    expect(p.blocked).toMatch(/401/);

    w.zoho.z.upload = "ok";
    await w.tick();
    expect((await w.copies())[0]).toMatchObject({ status: "copied" });
    p = await w.admin.query(api.crm.driveCopy.progress, {});
    expect(p.blocked).toBeNull();
  });

  it("a 429 is a quiet wait: nothing is recorded for the panel", async () => {
    const w = await world();
    await w.addFile("a.pdf");
    await w.begin();
    w.zoho.z.upload = "429";
    await w.tick();
    expect((await w.admin.query(api.crm.driveCopy.progress, {})).blocked).toBeNull();
  });

  it("a 409 on the renamed copy too counts one attempt", async () => {
    const w = await world();
    await w.addFile("plan.pdf");
    await w.begin();
    w.zoho.z.upload = "409";
    await w.tick();
    expect(w.zoho.z.uploads.map((u) => u.name)).toEqual(["plan.pdf", "plan (2).pdf"]);
    expect((await w.copies())[0]).toMatchObject({ status: "queued", attempts: 1 });
  });

  it("two overlapping runs claim different rows", async () => {
    const w = await world();
    for (let i = 0; i < 55; i++) await w.addFile(`f${i}.pdf`);
    await w.base.mutation(internal.crm.driveCopy.scan, { table: "opportunityFiles" });
    const now = Date.now();
    const a = await w.base.mutation(internal.crm.driveCopy.claim, { now });
    const b = await w.base.mutation(internal.crm.driveCopy.claim, { now });
    expect(a).toHaveLength(50);
    expect(b).toHaveLength(5);
    expect(a.filter((x) => b.some((y) => y.id === x.id))).toEqual([]);
  });

  it("Retry all puts back every failed file, not just the 50 listed", async () => {
    const w = await world();
    const storageId = await w.store("x");
    await w.base.run(async (ctx) => {
      for (let i = 0; i < 60; i++) {
        await ctx.db.insert("driveCopies", { sourceTable: "opportunityFiles", sourceId: `s${i}`, storageId, opportunityId: w.project, subfolder: "Files", fileName: `f${i}.pdf`, status: "failed", attempts: 3, lastError: "x", updatedAt: NOW });
      }
    });
    expect((await w.admin.query(api.crm.driveCopy.progress, {})).failed).toHaveLength(50);
    await expect(w.sales.mutation(api.crm.driveCopy.retryAll, {})).rejects.toThrow("Only an Admin");
    expect(await w.admin.mutation(api.crm.driveCopy.retryAll, {})).toBe(60);
    expect((await w.copies()).every((r) => r.status === "queued" && r.attempts === 0)).toBe(true);
  });
});
