/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { seeded } from "./pipelineSeed";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (data: unknown) => json({ status: { code: 200, description: "success" }, data });

/* A pretend Zoho Mail. Records "METHOD path?query" and the JSON body of each call. */
function fakeMail(opts: { thread?: boolean } = {}) {
  const calls: { auth: string; line: string; path: string; method: string; body: unknown; query: URLSearchParams }[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    let body: unknown = undefined;
    if (typeof init?.body === "string") body = JSON.parse(init.body);
    else if (init?.body instanceof FormData) body = "multipart";
    calls.push({ auth: new Headers(init?.headers).get("authorization") ?? "", line: `${method} ${url.host}${url.pathname}`, path: url.pathname, method, body, query: url.searchParams });
    const p = url.pathname;
    if (url.host !== "mail.zoho.com") return json({ message: "not found" }, 404);
    if (p === "/api/accounts/111/folders" || p === "/api/accounts/112/folders") return ok([{ folderId: "10", folderName: "Inbox", path: "/Inbox" }, { folderId: "99", folderName: "Trash", path: "/Trash" }]);
    if (p === "/api/accounts/111/messages/view") {
      if (url.searchParams.get("threadId")) {
        if (!opts.thread) return json({ status: { code: 404, description: "no" } }, 404);
        return ok([{ messageId: "m1", folderId: "10", threadId: "t1", receivedTime: "1000", sender: "Cara", fromAddress: "cara@client.com", toAddress: "sam@qualityfirstturf.com", subject: "Hi", hasAttachment: "0" },
          { messageId: "m2", folderId: "10", threadId: "t1", receivedTime: "2000", sender: "Sam", fromAddress: "sam@qualityfirstturf.com", toAddress: "cara@client.com", subject: "Re: Hi", hasAttachment: "0" }]);
      }
      return ok([{ messageId: "m1", folderId: "10", threadId: "0", receivedTime: "1000", sender: "Cara", fromAddress: "cara@client.com", toAddress: "sam@qualityfirstturf.com", subject: "Hi", summary: "Hello", hasAttachment: "0", status: "0", status2: "0" },
        { messageId: "m3", folderId: "10", threadId: "0", receivedTime: "900", sender: "Dan", fromAddress: "dan@client.com", toAddress: "sam@qualityfirstturf.com", subject: "Old", summary: "Read", hasAttachment: "0", status: "1", status2: "0" }]);
    }
    if (p === "/api/accounts/111/folders/10/messages/m1/details") return ok({ messageId: "m1", folderId: "10", threadId: "t1", receivedTime: "1000", sender: "Cara", fromAddress: "cara@client.com", toAddress: "sam@qualityfirstturf.com", subject: "Hi", hasAttachment: "1" });
    if (p.endsWith("/content")) return ok({ content: '<p onclick="x()">Hello</p><img src="https://track.example/p.gif"><a href="https://ok.example">link</a>' });
    if (p.endsWith("/attachmentinfo")) return ok({ attachments: [{ attachmentId: "a1", attachmentName: "plan.pdf", attachmentSize: 12 }], inline: [] });
    if (p.endsWith("/attachments/a1")) return new Response("PDFBYTES", { status: 200, headers: { "content-type": "application/pdf" } });
    if (p === "/api/accounts/111/messages/attachments") return ok([{ storeName: "s1", attachmentPath: "/p", attachmentName: "note.txt" }]);
    if (p === "/api/accounts/111/messages" || p === "/api/accounts/111/messages/m1") return ok({});
    if (p === "/api/accounts/111/updatemessage") return ok({});
    if (p === "/api/accounts/111") return ok({
      accountId: "111", primaryEmailAddress: "sam@qualityfirstturf.com",
      emailAddress: [{ mailId: "info@qualityfirstpatios.com", isAlias: true, isPrimary: false }, { mailId: "sam@qualityfirstturf.com", isAlias: false, isPrimary: true }, { mailId: "Admin@QualityFirstTurf.com", isAlias: true, isPrimary: false }],
      sendMailDetails: [{ fromAddress: "sam@qualityfirstturf.com", status: true }, { fromAddress: "outside@other.com", status: false }],
    });
    if (p === "/api/accounts/111/messages/search") return ok([
      { messageId: "s1", folderId: "10", threadId: "0", receivedTime: "3000", sender: "Cara", fromAddress: "cara@client.com", toAddress: "admin@qualityfirstturf.com", subject: "To admin", summary: "a", hasAttachment: "0", status: "0" },
      { messageId: "s3", folderId: "10", threadId: "0", receivedTime: "2800", sender: "Eve", fromAddress: "eve@client.com", toAddress: "bob@client.com", ccAddress: "admin@qualityfirstturf.com", subject: "Cc admin", summary: "c", hasAttachment: "0", status: "1" },
      { messageId: "s2", folderId: "10", threadId: "0", receivedTime: "2500", sender: "Dan", fromAddress: "dan@client.com", toAddress: "superadmin@qualityfirstturf.com", subject: "Not admin", summary: "b", hasAttachment: "0", status: "1" },
    ]);
    return json({ message: "not found" }, 404);
  };
  return { calls, impl };
}

async function world(opts: { mailEnabled?: boolean; thread?: boolean } = {}) {
  const w = await seeded();
  const fm = fakeMail(opts);
  vi.stubGlobal("fetch", fm.impl);
  const user = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.email === "sales-1@example.com")!;
  const other = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.email === "pm-1@example.com")!;
  await w.base.run(async (ctx) => {
    await ctx.db.insert("zohoAccounts", {
      userId: user._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken: "enc", accessToken: "AT-mine", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
      mailEnabled: opts.mailEnabled ?? true, driveEnabled: true, mailAccounts: [{ accountId: "111", address: "sam@qualityfirstturf.com", primary: true }, { accountId: "112", address: "sales@qualityfirstturf.com", primary: false }], connectedAt: 1, lastError: "",
    });
    await ctx.db.insert("zohoAccounts", {
      userId: other._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken: "enc", accessToken: "AT-pat", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
      mailEnabled: true, driveEnabled: true, mailAccounts: [{ accountId: "999", address: "pat@qualityfirstturf.com", primary: true }], connectedAt: 1, lastError: "",
    });
  });
  return { ...w, fm, user, pat: other };
}

beforeEach(() => {
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
});
afterEach(() => vi.unstubAllGlobals());

const upload = async (w: Awaited<ReturnType<typeof world>>, text = "hello") => {
  const id = await w.base.run((ctx) => ctx.storage.store(new Blob([text], { type: "text/plain" })));
  await w.sales.mutation(api.crm.mailbox.registerUpload, { storageId: id });
  return id;
};

describe("live mailbox", () => {
  it("list reads the caller's own primary mailbox", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.mailbox.list, { folderId: "10", page: 2 });
    expect(r.messages).toHaveLength(2);
    const c = w.fm.calls.find((x) => x.path === "/api/accounts/111/messages/view")!;
    expect(c.query.get("folderId")).toBe("10");
    expect(c.query.get("start")).toBe("26");
    expect(c.query.get("limit")).toBe("25");
  });

  it("Zoho's views read across folders: Unread asks for unread mail, Flagged for flagged, All messages for everything (D-252)", async () => {
    const w = await world();
    for (const view of ["unread", "flagged", "all"] as const) await w.sales.action(api.crm.mailbox.list, { folderId: "", page: 1, view });
    const calls = w.fm.calls.filter((x) => x.path === "/api/accounts/111/messages/view");
    expect(calls.map((c) => [c.query.get("folderId"), c.query.get("status"), c.query.get("flaggedMails")])).toEqual([
      [null, "unread", null], [null, null, "true"], [null, null, null],
    ]);
  });

  it("list carries Zoho's read state: status 0 is unread, 1 is read", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.mailbox.list, { folderId: "10", page: 1 });
    expect(r.messages.map((m) => [m.messageId, m.unread])).toEqual([["m1", true], ["m3", false]]);
  });

  it("another person's accountId is refused before any mail call", async () => {
    const w = await world();
    await expect(w.sales.action(api.crm.mailbox.list, { accountId: "999", folderId: "10", page: 1 })).rejects.toThrow("That mailbox is not yours.");
    expect(w.fm.calls.filter((c) => c.path.startsWith("/api/accounts"))).toHaveLength(0);
    // and their second own mailbox is allowed
    await expect(w.sales.action(api.crm.mailbox.folders, { accountId: "112" })).resolves.toBeDefined();
  });

  it("mail off is refused", async () => {
    const w = await world({ mailEnabled: false });
    await expect(w.sales.action(api.crm.mailbox.folders, {})).rejects.toThrow("Mail is turned off in My Zoho.");
    expect(w.fm.calls).toHaveLength(0);
  });

  it("signed-out and unconnected callers are refused", async () => {
    const w = await world();
    await expect(w.base.action(api.crm.mailbox.folders, {})).rejects.toThrow();
    await expect(w.office.action(api.crm.mailbox.folders, {})).rejects.toThrow("Connect Zoho");
  });

  it("thread hides images and links the client", async () => {
    const w = await world({ thread: true });
    await w.base.run(async (ctx) => {
      const c = await ctx.db.get(w.clientId);
      await ctx.db.patch(w.clientId, { email: "cara@client.com" });
      expect(c).toBeTruthy();
    });
    const r = await w.sales.action(api.crm.mailbox.thread, { folderId: "10", messageId: "m1" });
    expect(r.messages.map((m) => m.messageId)).toEqual(["m1", "m2"]);
    expect(r.messages[0].html).not.toContain("<img");
    expect(r.messages[0].html).not.toContain("onclick");
    expect(r.messages[0].imagesHidden).toBe(true);
    expect(r.messages[0].clientId).toBe(w.clientId);
    expect(r.messages[1].clientId).toBe(w.clientId);
  });

  it("Show images keeps https images and still sanitizes", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.mailbox.thread, { folderId: "10", messageId: "m1", showImages: true });
    expect(r.messages[0].html).toContain('<img src="https://track.example/p.gif" referrerpolicy="no-referrer" loading="lazy">');
    expect(r.messages[0].html).not.toContain("onclick");
    expect(r.messages[0].imagesHidden).toBe(false);
  });

  it("thread falls back to the one message when Zoho cannot list the conversation", async () => {
    const w = await world({ thread: false });
    const r = await w.sales.action(api.crm.mailbox.thread, { folderId: "10", messageId: "m1" });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0].attachments).toEqual([{ attachmentId: "a1", name: "plan.pdf", size: 12 }]);
  });

  it("a client in another business is not linked", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      await ctx.db.patch(w.clientId, { email: "cara@client.com", businessId: w.other });
    });
    const r = await w.sales.action(api.crm.mailbox.thread, { folderId: "10", messageId: "m1" });
    expect(r.messages[0].clientId).toBeNull();
  });

  it("send uploads attachments then sends and deletes the temporary files", async () => {
    const w = await world();
    const id = await upload(w);
    await w.sales.action(api.crm.mailbox.send, { to: ["Cara <cara@client.com>"], cc: [], bcc: [], subject: "Quote", html: "<p>Hi</p>", attachmentStorageIds: [id], attachmentNames: ["note.txt"] });
    const lines = w.fm.calls.filter((c) => c.line.startsWith("POST"));
    expect(lines.map((c) => c.path)).toEqual(["/api/accounts/111/messages/attachments", "/api/accounts/111/messages"]);
    const sent = lines[1].body as Record<string, unknown>;
    expect(sent).toMatchObject({ fromAddress: "sam@qualityfirstturf.com", toAddress: "cara@client.com", subject: "Quote", mailFormat: "html" });
    expect(sent.attachments).toEqual([{ storeName: "s1", attachmentPath: "/p", attachmentName: "note.txt" }]);
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(id)) === null)).toBe(true);
  });

  it("unregistered and foreign uploads are refused", async () => {
    const w = await world();
    const loose = await w.base.run((ctx) => ctx.storage.store(new Blob(["x"])));
    const send = (id: typeof loose) => w.sales.action(api.crm.mailbox.send, { to: ["a@b.com"], cc: [], bcc: [], subject: "s", html: "x", attachmentStorageIds: [id] });
    await expect(send(loose)).rejects.toThrow("not uploaded by you");
    const theirs = await w.base.run((ctx) => ctx.storage.store(new Blob(["y"])));
    await w.pm.mutation(api.crm.mailbox.registerUpload, { storageId: theirs });
    await expect(send(theirs)).rejects.toThrow("not uploaded by you");
    expect(w.fm.calls).toHaveLength(0);
  });

  it("a fresh upload can be claimed; one older than 10 minutes cannot", async () => {
    const w = await world();
    await expect(upload(w)).resolves.toBeDefined();
    const old = await w.base.run((ctx) => ctx.storage.store(new Blob(["signature"])));
    const spy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000);
    try {
      await expect(w.sales.mutation(api.crm.mailbox.registerUpload, { storageId: old })).rejects.toThrow("too old");
    } finally {
      spy.mockRestore();
    }
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(old)) !== null)).toBe(true);
  });

  it("the body is sanitised before it reaches Zoho", async () => {
    const w = await world();
    await w.sales.action(api.crm.mailbox.send, { to: ["a@b.com"], cc: [], bcc: [], subject: "s", attachmentStorageIds: [], html: '<p onclick="x()">Hi</p><script>alert(1)</script><iframe src="https://e"></iframe><a href="javascript:alert(1)">bad</a><a href="https://ok.example">ok</a>' });
    const body = (w.fm.calls.find((c) => c.method === "POST")!.body as { content: string }).content;
    expect(body).not.toMatch(/script|onclick|iframe|javascript:/i);
    expect(body).toContain("Hi");
    expect(body).toContain('href="https://ok.example"');
  });

  it("the sweep removes old uploads and keeps recent ones", async () => {
    const w = await world();
    const oldId = await upload(w, "old");
    const newId = await upload(w, "new");
    await w.base.run(async (ctx) => {
      const row = await ctx.db.query("mailUploads").withIndex("by_storage", (q) => q.eq("storageId", oldId)).first();
      await ctx.db.patch(row!._id, { createdAt: Date.now() - 25 * 3_600_000 });
    });
    await w.base.mutation(internal.crm.mailbox.sweepUploads, {});
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(oldId)) === null)).toBe(true);
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(newId)) !== null)).toBe(true);
    expect(await w.base.run((ctx) => ctx.db.query("mailUploads").collect())).toHaveLength(1);
  });

  it("a failed send keeps the temporary files", async () => {
    const w = await world();
    vi.stubGlobal("fetch", async () => json({ status: { code: 500, description: "boom" } }, 500));
    const id = await upload(w);
    await expect(w.sales.action(api.crm.mailbox.send, { to: ["a@b.com"], cc: [], bcc: [], subject: "s", html: "x", attachmentStorageIds: [id] })).rejects.toThrow();
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(id)) !== null)).toBe(true);
  });

  it("reply uses the original message id", async () => {
    const w = await world();
    await w.sales.action(api.crm.mailbox.send, { to: ["cara@client.com"], cc: [], bcc: [], subject: "Re: Hi", html: "<p>ok</p>", attachmentStorageIds: [], replyTo: { messageId: "m1", folderId: "10", action: "reply" } });
    const c = w.fm.calls.find((x) => x.method === "POST")!;
    expect(c.path).toBe("/api/accounts/111/messages/m1");
    expect(c.body).toMatchObject({ action: "reply" });
  });

  it("mark and move use updatemessage", async () => {
    const w = await world();
    await w.sales.action(api.crm.mailbox.mark, { messageIds: ["m1"], read: true });
    await w.sales.action(api.crm.mailbox.mark, { messageIds: ["m1"], read: false });
    await w.sales.action(api.crm.mailbox.move, { messageIds: ["m1"], folderId: "10" });
    const puts = w.fm.calls.filter((c) => c.method === "PUT");
    expect(puts.map((c) => c.path)).toEqual(Array(3).fill("/api/accounts/111/updatemessage"));
    expect(puts.map((c) => c.body)).toEqual([
      { mode: "markAsRead", messageId: ["m1"] }, { mode: "markAsUnread", messageId: ["m1"] }, { mode: "moveMessage", messageId: ["m1"], destfolderId: "10" },
    ]);
  });

  it("remove moves to Trash, never deletes forever", async () => {
    const w = await world();
    await w.sales.action(api.crm.mailbox.remove, { folderId: "10", messageIds: ["m1"] });
    expect(w.fm.calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(w.fm.calls.find((c) => c.method === "PUT")!.body).toEqual({ mode: "moveMessage", messageId: ["m1"], destfolderId: "99" });
    await expect(w.sales.action(api.crm.mailbox.remove, { folderId: "99", messageIds: ["m1"] })).rejects.toThrow("already in Trash");
    expect(w.fm.calls.some((c) => c.method === "DELETE")).toBe(false);
  });
});

describe("attachment tickets", () => {
  const ticketOf = (url: string) => new URL(url).searchParams.get("t")!;

  it("issues a link with a random ticket, not a token, and it works once", async () => {
    const w = await world();
    const url = await w.sales.action(api.crm.mailbox.attachmentUrl, { folderId: "10", messageId: "m1", attachmentId: "a1" });
    expect(url.startsWith("https://site.convex.test/zoho/file?t=")).toBe(true);
    expect(url).not.toContain("AT-");
    const first = await w.base.fetch(`/zoho/file?t=${ticketOf(url)}`);
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("PDFBYTES");
    expect(first.headers.get("content-disposition")).toContain('attachment; filename="plan.pdf"');
    expect(JSON.stringify([...first.headers])).not.toContain("AT-");
    const second = await w.base.fetch(`/zoho/file?t=${ticketOf(url)}`);
    expect(second.status).toBe(410);
  });

  it("inline is allowed only for safe types", async () => {
    const w = await world();
    const url = await w.sales.action(api.crm.mailbox.attachmentUrl, { folderId: "10", messageId: "m1", attachmentId: "a1", inline: true });
    const r = await w.base.fetch(`/zoho/file?t=${ticketOf(url)}`);
    expect(r.headers.get("content-disposition")).toContain("inline");
    expect(r.headers.get("content-type")).toBe("application/pdf");
    // Mail tickets are unchanged by R13: sandboxed, and one use even inline.
    expect(r.headers.get("content-security-policy")).toBe("sandbox");
    expect((await w.base.fetch(`/zoho/file?t=${ticketOf(url)}`)).status).toBe(410);
  });

  it("an expired ticket is refused", async () => {
    const w = await world();
    const url = await w.sales.action(api.crm.mailbox.attachmentUrl, { folderId: "10", messageId: "m1", attachmentId: "a1" });
    await w.base.run(async (ctx) => {
      for (const t of await ctx.db.query("zohoFileTickets").collect()) await ctx.db.patch(t._id, { expiresAt: Date.now() - 1 });
    });
    expect((await w.base.fetch(`/zoho/file?t=${ticketOf(url)}`)).status).toBe(410);
  });

  it("no ticket for another person's mailbox, and none for an unknown attachment", async () => {
    const w = await world();
    await expect(w.sales.action(api.crm.mailbox.attachmentUrl, { accountId: "999", folderId: "10", messageId: "m1", attachmentId: "a1" })).rejects.toThrow("That mailbox is not yours.");
    await expect(w.sales.action(api.crm.mailbox.attachmentUrl, { folderId: "10", messageId: "m1", attachmentId: "zzz" })).rejects.toThrow("not found");
    expect(await w.base.run((ctx) => ctx.db.query("zohoFileTickets").collect())).toHaveLength(0);
  });

  it("a ticket is fetched with its owner's grant, and a made-up ticket is refused", async () => {
    const w = await world();
    const url = await w.sales.action(api.crm.mailbox.attachmentUrl, { folderId: "10", messageId: "m1", attachmentId: "a1" });
    await w.base.fetch(`/zoho/file?t=${ticketOf(url)}`);
    const dl = w.fm.calls.find((c) => c.path.endsWith("/attachments/a1"))!;
    expect(dl.auth).toBe("Zoho-oauthtoken AT-mine");
    expect(w.fm.calls.every((c) => c.auth === "" || c.auth === "Zoho-oauthtoken AT-mine")).toBe(true);
    expect((await w.base.fetch("/zoho/file?t=nope")).status).toBe(410);
    expect((await w.base.fetch("/zoho/file")).status).toBe(400);
  });
});

describe("alias inboxes (user, 2026-12-23)", () => {
  it("addresses lists the primary first, then the aliases, once each and in lower case", async () => {
    const w = await world();
    expect(await w.sales.action(api.crm.mailbox.addresses, {})).toEqual(["sam@qualityfirstturf.com", "info@qualityfirstpatios.com", "admin@qualityfirstturf.com"]);
  });

  it("list with an alias searches mail sent to it and drops partial-address matches", async () => {
    const w = await world();
    const r = await w.sales.action(api.crm.mailbox.list, { folderId: "", page: 1, alias: "admin@qualityfirstturf.com" });
    expect(r.messages.map((m) => m.messageId)).toEqual(["s1", "s3"]);
    const c = w.fm.calls.find((x) => x.path === "/api/accounts/111/messages/search")!;
    expect(c.query.get("searchKey")).toBe("to:admin@qualityfirstturf.com::or:cc:admin@qualityfirstturf.com");
    expect(c.query.get("receivedTime")).toBeTruthy();
  });

  it("search within an alias adds the words to the alias search", async () => {
    const w = await world();
    await w.sales.action(api.crm.mailbox.search, { query: "turf", page: 1, alias: "admin@qualityfirstturf.com" });
    const c = w.fm.calls.find((x) => x.path === "/api/accounts/111/messages/search")!;
    expect(c.query.get("searchKey")).toBe("entire:turf::to:admin@qualityfirstturf.com::or:cc:admin@qualityfirstturf.com");
  });

  it("an alias that is not a plain address is refused", async () => {
    const w = await world();
    await expect(w.sales.action(api.crm.mailbox.list, { folderId: "", page: 1, alias: "x::entire:y" })).rejects.toThrow(/not an email address/);
  });

  it("send can go from an alias of the mailbox, and not from any other address", async () => {
    const w = await world();
    await w.sales.action(api.crm.mailbox.send, { to: ["a@b.com"], cc: [], bcc: [], subject: "s", html: "x", attachmentStorageIds: [], fromAddress: "admin@qualityfirstturf.com" });
    const sent = w.fm.calls.find((x) => x.method === "POST" && x.path === "/api/accounts/111/messages")!;
    expect((sent.body as { fromAddress: string }).fromAddress).toBe("admin@qualityfirstturf.com");
    await expect(w.sales.action(api.crm.mailbox.send, { to: ["a@b.com"], cc: [], bcc: [], subject: "s", html: "x", attachmentStorageIds: [], fromAddress: "outside@other.com" })).rejects.toThrow(/not one of your mailbox/);
  });
});
