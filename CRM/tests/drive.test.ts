/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { DRIVE_MAX_BYTES } from "../../convex/crm/lib/zohoDrive";
import { MODULES, PRESETS } from "../../convex/crm/lib/permissions";
import { seeded } from "./pipelineSeed";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const denied = () => json({ errors: [{ id: "R008", title: "Unauthorized access" }] }, 403);

const file = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, type: "files",
  attributes: {
    name, type: extra.is_folder ? "folder" : "file", is_folder: false, extn: name.includes(".") ? name.split(".").pop() : "", parent_id: "PS1",
    storage_info: { size: "12 bytes", size_in_bytes: 12 }, modified_time_in_millisecond: 1700000000000, modified_by: "Sam Sales",
    permalink: `https://workdrive.zoho.com/file/${id}`, ...extra,
  },
});

/* A pretend WorkDrive. Records each call; Sam's token is AT-mine, Pat's is AT-pat. SECRET and THEIRS are refused for everyone. */
function fakeDrive(opts: { existing?: string[]; uploadFails?: boolean } = {}) {
  const calls: { auth: string; method: string; host: string; path: string; query: URLSearchParams; body: unknown; form: Record<string, string> }[] = [];
  const state = { downloadFails: false };
  const existing = new Set(opts.existing ?? []);
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    let body: unknown = undefined;
    const form: Record<string, string> = {};
    if (typeof init?.body === "string") body = JSON.parse(init.body);
    else if (init?.body) {
      // The upload is a streamed multipart body: read it back to see its parts.
      const text = await new Response(init.body as BodyInit).text();
      body = text;
      for (const m of text.matchAll(/name="([^"]+)"(?:; filename="[^"]*")?\r\n(?:Content-Type: [^\r]*\r\n)?\r\n([\s\S]*?)\r\n--/g)) form[m[1]] = m[2];
    }
    calls.push({ auth: new Headers(init?.headers).get("authorization") ?? "", method, host: url.host, path: url.pathname, query: url.searchParams, body, form });
    const p = url.pathname.replace("/workdrive/api/v1", "");
    if (url.host === "download.zoho.com") {
      if (state.downloadFails) return new Response("down", { status: 500 });
      if (p === "/v1/workdrive/download/FILE1") return new Response("PDFBYTES", { status: 200, headers: { "content-type": "application/pdf" } });
      return denied();
    }
    if (url.host !== "www.zohoapis.com") return json({ message: "not found" }, 404);
    if (p.includes("SECRET") || p.includes("THEIRS")) return denied();
    if (p === "/privatespace/PS1/files") return json({ data: [file("F1", "Jobs", { is_folder: true, type: "folder" }), file("FILE1", "plan.pdf")], links: { cursor: { has_next: false } } });
    if (p === "/teams/T1/teamfolders") return json({ data: [{ id: "TF1", type: "teamfolders", attributes: { name: "Office", parent_id: "T1", modified_time_in_millisecond: 1, storage_info: { size_in_bytes: 0 } } }] });
    if (p === "/files/F1/files") {
      if (method === "GET" && url.searchParams.has("page[next]")) return json({ data: [...existing].map((n, i) => file(`E${i}`, n)), links: { cursor: { has_next: false } } });
      return json({ data: [file("FILE1", "plan.pdf"), file("F2", "Old", { is_folder: true, type: "folder" })], links: { cursor: { has_next: true } } });
    }
    if (p === "/files/F1" && method === "GET") return json({ data: file("F1", "Jobs", { is_folder: true, type: "folder", parent_id: "PS1", permalink: "https://workdrive.zoho.com/folder/F1" }) });
    if (p === "/files/PS1" && method === "GET") return denied();
    if (p === "/files/FILE1" && method === "GET") return json({ data: file("FILE1", "plan.pdf") });
    if (p === "/files" && method === "POST") return json({ data: file("NEWF", "New") });
    if (p === "/files" && method === "PATCH") return json({ data: [] });
    if (p.startsWith("/files/") && method === "PATCH") return json({ data: file(p.slice(7), "Renamed") });
    if (p === "/upload" && method === "POST") {
      if (opts.uploadFails) return json({ errors: [{ id: "F000", title: "General Exception" }] }, 500);
      const name = decodeURIComponent(form.filename ?? "");
      if (existing.has(name)) return json({ errors: [{ id: "R002", title: "File with same name exists" }] }, 409);
      return json({ data: [{ type: "files", attributes: { resource_id: "NEW1", FileName: name, parent_id: form.parent_id } }] });
    }
    return json({ message: "not found" }, 404);
  };
  return {
    calls,
    impl,
    get downloadFails() {
      return state.downloadFails;
    },
    set downloadFails(on: boolean) {
      state.downloadFails = on;
    },
  };
}

async function world(opts: { driveEnabled?: boolean; existing?: string[]; uploadFails?: boolean } = {}) {
  const w = await seeded();
  const fd = fakeDrive(opts);
  vi.stubGlobal("fetch", fd.impl);
  const users = await w.base.run((ctx) => ctx.db.query("users").collect());
  const sam = users.find((u) => u.email === "sales-1@example.com")!;
  const pat = users.find((u) => u.email === "pm-1@example.com")!;
  await w.base.run(async (ctx) => {
    for (const [u, token, on] of [[sam, "AT-mine", opts.driveEnabled ?? true], [pat, "AT-pat", true]] as const) {
      await ctx.db.insert("zohoAccounts", {
        userId: u._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken: "enc", accessToken: token, accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: true, driveEnabled: on, mailAccounts: [], driveTeamId: "T1", drivePrivateSpaceId: "PS1", connectedAt: 1, lastError: "",
      });
    }
  });
  return { ...w, fd, sam, pat };
}

type W = Awaited<ReturnType<typeof world>>;

const stage = async (w: W, text = "hello", who: "sales" | "pm" = "sales") => {
  const id = await w.base.run((ctx) => ctx.storage.store(new Blob([text], { type: "text/plain" })));
  await w[who].mutation(api.crm.drive.registerUpload, { storageId: id });
  return id;
};
const gone = (w: W, id: Id<"_storage">) => w.base.run(async (ctx) => (await ctx.storage.get(id)) === null);

beforeEach(() => {
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
});
afterEach(() => vi.unstubAllGlobals());

describe("WorkDrive", () => {
  it("my files lists the private space", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.drive.myRoot, {});
    expect(r.folderId).toBe("PS1");
    expect(r.items.map((i) => [i.id, i.name, i.kind])).toEqual([["F1", "Jobs", "folder"], ["FILE1", "plan.pdf", "file"]]);
    expect(r.items[1]).toMatchObject({ size: 12, modifiedAt: 1700000000000, modifiedBy: "Sam Sales", mime: "application/pdf", webUrl: "https://workdrive.zoho.com/file/FILE1" });
    const c = w.fd.calls.find((x) => x.path === "/workdrive/api/v1/privatespace/PS1/files")!;
    expect(c.auth).toBe("Zoho-oauthtoken AT-mine");
  });

  it("shared lists the team folders", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.drive.shared, {});
    expect(r.items).toEqual([expect.objectContaining({ id: "TF1", name: "Office", kind: "folder" })]);
  });

  it("a folder pages, carries breadcrumbs and its WorkDrive link", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.drive.folder, { folderId: "F1", page: 2 });
    expect(r.items.map((i) => i.id)).toEqual(["FILE1", "F2"]);
    expect(r.hasMore).toBe(true);
    expect(r.webUrl).toBe("https://workdrive.zoho.com/folder/F1");
    expect(r.breadcrumbs).toEqual([{ id: "F1", name: "Jobs" }]);
    const c = w.fd.calls.find((x) => x.path === "/workdrive/api/v1/files/F1/files")!;
    expect(c.query.get("page[offset]")).toBe("50");
    expect(c.query.get("page[limit]")).toBe("50");
  });

  it("a folder WorkDrive refuses shows the access message", async () => {
    const w = await world();
    await expect(w.sales.action(api.crm.drive.folder, { folderId: "SECRET", page: 1 })).rejects.toThrow("You do not have access to this folder in WorkDrive.");
  });

  it("new folder, rename and trash go to WorkDrive with the caller's token", async () => {
    const w = await world();
    await w.sales.action(api.crm.drive.newFolder, { folderId: "F1", name: "Photos" });
    await w.sales.action(api.crm.drive.rename, { id: "FILE1", name: "site.pdf" });
    await w.sales.action(api.crm.drive.trash, { ids: ["FILE1"] });
    const writes = w.fd.calls.filter((c) => c.method !== "GET");
    expect(writes.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /workdrive/api/v1/files", "PATCH /workdrive/api/v1/files/FILE1", "PATCH /workdrive/api/v1/files"]);
    expect(writes[0].body).toEqual({ data: { type: "files", attributes: { name: "Photos", parent_id: "F1" } } });
    expect(writes[1].body).toEqual({ data: { type: "files", attributes: { name: "site.pdf" } } });
    expect(writes[2].body).toEqual({ data: [{ type: "files", id: "FILE1", attributes: { status: "51" } }] });
    expect(writes.every((c) => c.auth === "Zoho-oauthtoken AT-mine")).toBe(true);
  });

  it("an installer can browse but not change WorkDrive", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      const ivan = (await ctx.db.query("users").collect()).find((u) => u.email === "inst-1@example.com")!;
      await ctx.db.insert("zohoAccounts", {
        userId: ivan._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken: "enc", accessToken: "AT-ivan", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: true, driveEnabled: true, mailAccounts: [], driveTeamId: "T1", drivePrivateSpaceId: "PS1", connectedAt: 1, lastError: "",
      });
    });
    await expect(w.installer.action(api.crm.drive.myRoot, {})).resolves.toBeDefined();
    await expect(w.installer.action(api.crm.drive.newFolder, { folderId: "F1", name: "x" })).rejects.toThrow("Your role can view this but not change it.");
  });

  it("a file over the cap is not sent and returns the WorkDrive folder link", async () => {
    const w = await world();
    const id = await stage(w);
    const r = await w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: id, name: "huge.mov", size: DRIVE_MAX_BYTES + 1, mode: "cancel" });
    expect(r).toEqual({ ok: false, reason: "tooLarge", webUrl: "https://workdrive.zoho.com/folder/F1" });
    expect(w.fd.calls.some((c) => c.path.endsWith("/upload"))).toBe(false);
    expect(await gone(w, id)).toBe(true);
  });

  it("the stored size decides, not the size the browser claims", async () => {
    const w = await world();
    const id = await stage(w, "hello");
    const r = await w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: id, name: "a.txt", size: 1, mode: "cancel" });
    expect(r).toEqual({ ok: true, id: "NEW1" });
    const up = w.fd.calls.find((c) => c.path.endsWith("/upload"))!;
    expect(up.form.parent_id).toBe("F1");
    expect(up.form["override-name-exist"]).toBe("false");
    expect(up.form.content).toBe("hello");
    expect(up.auth).toBe("Zoho-oauthtoken AT-mine");
  });

  it("a name clash returns exists, keepBoth uploads with a new name", async () => {
    const w = await world({ existing: ["plan.pdf", "plan (2).pdf"] });
    const id = await stage(w);
    const first = await w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: id, name: "plan.pdf", size: 5, mode: "cancel" });
    expect(first).toEqual({ ok: false, reason: "exists", webUrl: "https://workdrive.zoho.com/folder/F1" });
    expect(w.fd.calls.some((c) => c.path.endsWith("/upload"))).toBe(false);
    expect(await gone(w, id)).toBe(false); // kept so the person can choose Keep both
    const second = await w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: id, name: "plan.pdf", size: 5, mode: "keepBoth" });
    expect(second).toEqual({ ok: true, id: "NEW1" });
    const up = w.fd.calls.find((c) => c.path.endsWith("/upload"))!;
    expect(decodeURIComponent(up.form.filename)).toBe("plan (3).pdf");
    expect(await gone(w, id)).toBe(true);
  });

  it("a 409 from WorkDrive also reads as exists", async () => {
    const w = await world();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname.endsWith("/upload")) {
        if (init?.body) await new Response(init.body as BodyInit).text();
        return json({ errors: [{ id: "R002", title: "exists" }] }, 409);
      }
      return w.fd.impl(input, init);
    });
    const id = await stage(w);
    const r = await w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: id, name: "x.txt", size: 5, mode: "cancel" });
    expect(r).toEqual({ ok: false, reason: "exists", webUrl: "https://workdrive.zoho.com/folder/F1" });
  });

  it("the temporary Convex upload is deleted after the send, also on failure", async () => {
    const ok = await world();
    const a = await stage(ok);
    await ok.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: a, name: "a.txt", size: 5, mode: "cancel" });
    expect(await gone(ok, a)).toBe(true);
    expect(await ok.base.run((ctx) => ctx.db.query("mailUploads").collect())).toHaveLength(0);

    const bad = await world({ uploadFails: true });
    const b = await stage(bad);
    await expect(bad.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: b, name: "b.txt", size: 5, mode: "cancel" })).rejects.toThrow();
    expect(await gone(bad, b)).toBe(true);
    expect(await bad.base.run((ctx) => ctx.db.query("mailUploads").collect())).toHaveLength(0);
  });

  it("someone else's upload is refused and left alone", async () => {
    const w = await world();
    const theirs = await stage(w, "pat's", "pm");
    await expect(w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: theirs, name: "x.txt", size: 5, mode: "cancel" })).rejects.toThrow("not uploaded by you");
    const loose = await w.base.run((ctx) => ctx.storage.store(new Blob(["project photo"])));
    await expect(w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: loose, name: "x.txt", size: 5, mode: "cancel" })).rejects.toThrow("not uploaded by you");
    expect(await gone(w, theirs)).toBe(false);
    expect(await gone(w, loose)).toBe(false);
    expect(w.fd.calls.some((c) => c.path.endsWith("/upload"))).toBe(false);
  });

  it("a fresh upload can be claimed; one older than 10 minutes cannot", async () => {
    const w = await world();
    await expect(stage(w)).resolves.toBeDefined();
    const old = await w.base.run((ctx) => ctx.storage.store(new Blob(["project photo"])));
    const later = Date.now() + 11 * 60_000;
    const spy = vi.spyOn(Date, "now").mockReturnValue(later);
    try {
      await expect(w.sales.mutation(api.crm.drive.registerUpload, { storageId: old })).rejects.toThrow("too old");
    } finally {
      spy.mockRestore();
    }
    expect(await gone(w, old)).toBe(false);
  });

  it("uploading needs the drive module at edit", async () => {
    const w = await world();
    const id = await w.base.run((ctx) => ctx.storage.store(new Blob(["x"])));
    await expect(w.installer.mutation(api.crm.drive.uploadUrl, {})).rejects.toThrow("Your role can view this but not change it.");
    await expect(w.installer.mutation(api.crm.drive.registerUpload, { storageId: id })).rejects.toThrow("Your role can view this but not change it.");
  });

  it("a failure before the send (bad name) still drops the temporary file", async () => {
    const w = await world();
    const id = await stage(w);
    await expect(w.sales.action(api.crm.drive.upload, { folderId: "F1", storageId: id, name: "   ", size: 5, mode: "cancel" })).rejects.toThrow("Enter a name.");
    expect(await gone(w, id)).toBe(true);
  });

  it("a preview (inline) ticket works again within 60 seconds and not after (R13)", async () => {
    const w = await world();
    const link = await w.sales.action(api.crm.drive.fileLink, { fileId: "FILE1", inline: true });
    expect(link).toMatch(/^https:\/\/site\.convex\.test\/zoho\/file\?t=[0-9a-f]{48}$/);
    const t = new URL(link).searchParams.get("t")!;
    const first = await w.base.fetch(`/zoho/file?t=${t}`);
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("application/pdf");
    expect(first.headers.get("content-disposition")).toContain('inline; filename="plan.pdf"');
    expect(await first.text()).toBe("PDFBYTES");
    const dl = w.fd.calls.find((c) => c.host === "download.zoho.com")!;
    expect(dl.auth).toBe("Zoho-oauthtoken AT-mine");
    // The PDF viewer asks again: still good.
    const second = await w.base.fetch(`/zoho/file?t=${t}`);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe("PDFBYTES");
    await w.base.run(async (ctx) => {
      const row = await ctx.db.query("zohoFileTickets").withIndex("by_token", (q) => q.eq("token", t)).unique();
      await ctx.db.patch(row!._id, { expiresAt: Date.now() - 1 });
    });
    expect((await w.base.fetch(`/zoho/file?t=${t}`)).status).toBe(410);
    expect(await w.base.run((ctx) => ctx.db.query("zohoFileTickets").collect())).toHaveLength(0);
  });

  it("a download ticket works once, and expires after 60 seconds", async () => {
    const w = await world();
    const link = await w.sales.action(api.crm.drive.fileLink, { fileId: "FILE1", inline: false });
    const t = new URL(link).searchParams.get("t")!;
    const first = await w.base.fetch(`/zoho/file?t=${t}`);
    expect(first.status).toBe(200);
    expect(first.headers.get("content-disposition")).toContain('attachment; filename="plan.pdf"');
    expect(first.headers.get("content-security-policy")).toBe("sandbox");
    expect((await w.base.fetch(`/zoho/file?t=${t}`)).status).toBe(410);

    const later = await w.sales.action(api.crm.drive.fileLink, { fileId: "FILE1", inline: false });
    const t2 = new URL(later).searchParams.get("t")!;
    await w.base.run(async (ctx) => {
      const row = await ctx.db.query("zohoFileTickets").withIndex("by_token", (q) => q.eq("token", t2)).unique();
      await ctx.db.patch(row!._id, { expiresAt: Date.now() - 1 });
    });
    expect((await w.base.fetch(`/zoho/file?t=${t2}`)).status).toBe(410);
  });

  it("an inline PDF preview is not sandboxed but still blocks scripts", async () => {
    const w = await world();
    const link = await w.sales.action(api.crm.drive.fileLink, { fileId: "FILE1", inline: true });
    const r = await w.base.fetch(`/zoho/file?t=${new URL(link).searchParams.get("t")}`);
    const csp = r.headers.get("content-security-policy") ?? "";
    expect(csp).not.toContain("sandbox");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'none'");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("a ticket for another person's file is refused at issue", async () => {
    const w = await world();
    await expect(w.sales.action(api.crm.drive.fileLink, { fileId: "THEIRS", inline: false })).rejects.toThrow("You do not have access to this folder in WorkDrive.");
    expect(await w.base.run((ctx) => ctx.db.query("zohoFileTickets").collect())).toHaveLength(0);
  });

  it("a drive ticket stops working when its owner turns WorkDrive off", async () => {
    const w = await world();
    const link = await w.sales.action(api.crm.drive.fileLink, { fileId: "FILE1", inline: false });
    await w.base.run(async (ctx) => {
      const row = (await ctx.db.query("zohoAccounts").collect()).find((a) => a.userId === w.sam._id)!;
      await ctx.db.patch(row._id, { driveEnabled: false });
    });
    const r = await w.base.fetch(`/zoho/file?t=${new URL(link).searchParams.get("t")}`);
    expect(r.status).toBe(403);
    expect(w.fd.calls.some((c) => c.host === "download.zoho.com")).toBe(false);
  });

  it("/zoho/file answers 401 when the owner must reconnect, 403 when WorkDrive refuses the file, 502 otherwise (M3)", async () => {
    const w = await world();
    const ticket = (fileId: string) =>
      w.base.mutation(internal.crm.zohoFileHttp.issue, { userId: w.sam._id, kind: "drive", ref: JSON.stringify({ fileId, name: "x.pdf" }), inline: false, now: Date.now() });
    // WorkDrive refuses the file (403 from the download host).
    const refused = await w.base.fetch(`/zoho/file?t=${await ticket("NOTMINE")}`);
    expect(refused.status).toBe(403);
    expect(await refused.text()).toBe("You do not have access to this file in WorkDrive.");
    // Zoho or the network fails.
    w.fd.downloadFails = true;
    expect((await w.base.fetch(`/zoho/file?t=${await ticket("FILE1")}`)).status).toBe(502);
    w.fd.downloadFails = false;
    // The owner's connection needs reconnecting: 401 with the message.
    const t = await ticket("FILE1");
    await w.base.run(async (ctx) => {
      const row = (await ctx.db.query("zohoAccounts").collect()).find((a) => a.userId === w.sam._id)!;
      await ctx.db.patch(row._id, { status: "needsReconnect" });
    });
    const r = await w.base.fetch(`/zoho/file?t=${t}`);
    expect(r.status).toBe(401);
    expect(await r.text()).toContain("My Zoho");
  });

  it("WorkDrive off is refused", async () => {
    const w = await world({ driveEnabled: false });
    await expect(w.sales.action(api.crm.drive.myRoot, {})).rejects.toThrow("WorkDrive is turned off in My Zoho.");
    await expect(w.office.action(api.crm.drive.myRoot, {})).rejects.toThrow("WorkDrive is turned off in My Zoho.");
    expect(w.fd.calls).toHaveLength(0);
  });

  it("a person in no business is refused clearly", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      const u = (await ctx.db.query("users").collect()).find((x) => x.email === "sales-1@example.com")!;
      await ctx.db.patch(u._id, { businessIds: [] });
    });
    await expect(w.sales.action(api.crm.drive.myRoot, {})).rejects.toThrow("You are not in any business yet");
  });

  it("the drive module has the agreed presets", () => {
    expect(MODULES).toContain("drive");
    expect([PRESETS.admin.drive, PRESETS.office.drive, PRESETS.sales.drive, PRESETS.pm.drive, PRESETS.installer.drive]).toEqual(["full", "edit", "edit", "edit", "view"]);
  });
});

