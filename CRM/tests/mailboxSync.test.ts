/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { encryptToken } from "../../convex/crm/lib/calendarCrypto";
import { mailDedupeKey } from "../../convex/crm/lib/mailDedupe";
import { seeded } from "./pipelineSeed";

const KEY = Buffer.alloc(32, 7).toString("base64");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (data: unknown) => json({ status: { code: 200, description: "success" }, data });

type Raw = Record<string, string>;
const CLIENT = "cara@client.com";

/** One listed Zoho message, the way messages/view and messages/search return it. */
const msg = (id: string, o: { from?: string; to?: string; cc?: string; subject?: string; t?: number; header?: string } = {}): Raw => ({
  messageId: id,
  threadId: "0",
  receivedTime: String(o.t ?? 1_000_000),
  sentDateInGMT: String(o.t ?? 1_000_000),
  sender: "Someone",
  fromAddress: o.from ?? "stranger@nowhere.test",
  toAddress: o.to ?? "sam@qualityfirstturf.com",
  ...(o.cc ? { ccAddress: o.cc } : {}),
  subject: o.subject ?? `Subject ${id}`,
  summary: `Preview ${id}`,
  hasAttachment: "0",
  ...(o.header ? { rfcMessageId: o.header } : {}),
});

type Box = { inbox: Raw[]; sent: Raw[]; unread?: number; notificationUnread?: number; spamUnread?: number };

/* A pretend Zoho: the sign-in server and Zoho Mail for several accounts. Records every call. */
function fakeZoho(boxes: Record<string, Box>) {
  const z = { calls: [] as { line: string; path: string; query: URLSearchParams; account: string }[], failRefresh: false, rateLimitViewOnce: false };
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const p = url.pathname;
    const account = p.match(/^\/api\/accounts\/([^/]+)/)?.[1] ?? "";
    z.calls.push({ line: `${init?.method ?? "GET"} ${url.host}${p}`, path: p, query: url.searchParams, account });
    if (url.host === "accounts.zoho.com" && p === "/oauth/v2/token") {
      if (z.failRefresh) return json({ error: "invalid_grant" }, 400);
      return json({ access_token: "AT-fresh", expires_in_sec: 3600 });
    }
    if (url.host !== "mail.zoho.com") return json({ message: "not found" }, 404);
    const box = boxes[account];
    if (!box) return json({ status: { code: 404, description: "no such account" } }, 404);
    if (p === `/api/accounts/${account}/folders`) {
      return ok([
        { folderId: `${account}-in`, folderName: "Inbox", path: "/Inbox", ...(box.unread === undefined ? {} : { unreadCount: box.unread }) },
        { folderId: `${account}-sent`, folderName: "Sent", path: "/Sent" },
        { folderId: `${account}-trash`, folderName: "Trash", path: "/Trash" },
        ...(box.notificationUnread === undefined ? [] : [{ folderId: `${account}-notif`, folderName: "Notification", path: "/Notification", unreadCount: box.notificationUnread }]),
        ...(box.spamUnread === undefined ? [] : [{ folderId: `${account}-spam`, folderName: "Spam", path: "/Spam", unreadCount: box.spamUnread }]),
      ]);
    }
    const start = Number(url.searchParams.get("start") ?? "1");
    const limit = Number(url.searchParams.get("limit") ?? "10");
    if (p === `/api/accounts/${account}/messages/view`) {
      if (z.rateLimitViewOnce) {
        z.rateLimitViewOnce = false;
        return json({ status: { code: 429, description: "slow down" } }, 429);
      }
      const folder = url.searchParams.get("folderId");
      if (url.searchParams.get("status") === "unread") {
        // Unread rows only matter for the counts (D-252): no folder is Zoho's Unread view (everything but Spam), or one folder.
        const fake = (n: number | undefined, id: string) => Array.from({ length: n ?? 0 }, (_, i) => ({ messageId: `${id}-u${i}`, folderId: id }));
        const all = [...fake(box.unread, `${account}-in`), ...fake(box.notificationUnread, `${account}-notif`)];
        return ok(folder === `${account}-spam` ? fake(box.spamUnread, folder) : folder ? all.filter((m) => m.folderId === folder) : all);
      }
      const list = folder === `${account}-in` ? box.inbox : folder === `${account}-sent` ? box.sent : [];
      return ok(list.slice(start - 1, start - 1 + limit).map((m) => ({ ...m, folderId: folder })));
    }
    if (p === `/api/accounts/${account}/messages/search`) {
      const [field, address] = (url.searchParams.get("searchKey") ?? "").split(":");
      const key = field === "sender" ? "fromAddress" : field === "to" ? "toAddress" : "ccAddress";
      const all = [...box.inbox.map((m) => ({ ...m, folderId: `${account}-in` })), ...box.sent.map((m) => ({ ...m, folderId: `${account}-sent` }))];
      return ok(all.filter((m) => (m[key] ?? "").toLowerCase().includes(address)).slice(start - 1, start - 1 + limit));
    }
    const content = p.match(/\/folders\/[^/]+\/messages\/([^/]+)\/content$/);
    if (content) return ok({ content: `<p onclick="x()">Body ${content[1]}</p><img src="https://t.example/p.gif">` });
    return json({ message: "not found" }, 404);
  };
  return { z, impl };
}

async function world(opts: { boxes?: Record<string, Box>; mailEnabled?: boolean; samAddress?: string; status?: "connected" | "needsReconnect"; expired?: boolean } = {}) {
  const w = await seeded();
  const boxes = opts.boxes ?? { "111": { inbox: [], sent: [] }, "999": { inbox: [], sent: [] } };
  const zoho = fakeZoho(boxes);
  vi.stubGlobal("fetch", zoho.impl);
  const users = await w.base.run((ctx) => ctx.db.query("users").collect());
  const sam = users.find((u) => u.email === "sales-1@example.com")!;
  const pat = users.find((u) => u.email === "pm-1@example.com")!;
  const refreshToken = await encryptToken("RT-secret", KEY);
  await w.base.run(async (ctx) => {
    await ctx.db.patch(w.clientId, { email: CLIENT });
    await ctx.db.insert("zohoAccounts", {
      userId: sam._id, status: opts.status ?? "connected", accountsUrl: "https://accounts.zoho.com", refreshToken,
      accessToken: opts.expired ? undefined : "AT-sam", accessTokenExpiresAt: opts.expired ? 0 : Date.now() + 3_600_000, scopes: "x",
      mailEnabled: opts.mailEnabled ?? true, driveEnabled: true,
      mailAccounts: [{ accountId: "111", address: opts.samAddress ?? "sam@qualityfirstturf.com", primary: true }, { accountId: "112", address: "sales@qualityfirstturf.com", primary: false }],
      connectedAt: 1, lastError: "",
    });
    await ctx.db.insert("zohoAccounts", {
      userId: pat._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken, accessToken: "AT-pat", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
      mailEnabled: true, driveEnabled: true, mailAccounts: [{ accountId: "999", address: "pat@qualityfirstturf.com", primary: true }], connectedAt: 1, lastError: "",
    });
  });
  const run = (userId: Id<"users">) => w.base.action(internal.crm.mailboxSync.runFor, { userId });
  const rows = () => w.base.run((ctx) => ctx.db.query("clientMailMessages").collect());
  const syncRow = (userId: Id<"users">) => w.base.run((ctx) => ctx.db.query("mailboxSyncs").withIndex("by_user", (q) => q.eq("userId", userId)).unique());
  const scheduled = () => w.base.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  const mailCalls = () => zoho.z.calls.filter((c) => c.line.includes("mail.zoho.com"));
  return { ...w, zoho, boxes, sam, pat, run, rows, syncRow, scheduled, mailCalls };
}

beforeEach(() => {
  // Scheduled continuations stay queued so each test drives the runs itself.
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
  process.env.ZOHO_CAL_CLIENT_ID = "cal-client";
  process.env.ZOHO_CAL_CLIENT_SECRET = "cal-secret";
  process.env.CALENDAR_TOKEN_KEY = KEY;
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
  delete process.env.ZOHO_MAILBOX;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("mailDedupeKey", () => {
  it("uses the RFC Message-ID lower-cased, else sender, subject and the minute", () => {
    expect(mailDedupeKey({ messageIdHeader: " <ABC@Mail.Example> ", fromAddress: "x@y.com", subject: "Hi", sentAt: 1 })).toBe("<abc@mail.example>");
    const a = mailDedupeKey({ fromAddress: "Cara@Client.com", subject: "  Turf   Quote ", sentAt: 120_000 });
    expect(a).toBe("cara@client.com|turf quote|2");
    expect(mailDedupeKey({ fromAddress: "cara@client.com", subject: "turf quote", sentAt: 179_999 })).toBe(a);
  });
});

describe("client mail from every mailbox", () => {
  it("stores only mail with a client address", async () => {
    const w = await world({
      boxes: {
        "111": { inbox: [msg("m1", { from: CLIENT, subject: "Quote please" }), msg("m2")], sent: [msg("s1", { from: "sam@qualityfirstturf.com", to: `Cara <${CLIENT}>`, subject: "Re: Quote please", t: 2_000_000 })] },
        "999": { inbox: [], sent: [] },
      },
    });
    await w.run(w.sam._id);
    const rows = await w.rows();
    expect(rows.map((r) => r.zohoMessageId).sort()).toEqual(["m1", "s1"]);
    for (const r of rows) {
      expect(r.clientId).toBe(w.clientId);
      expect(r.mailboxUserId).toBe(w.sam._id);
      expect(r.dedupeKey).toBeTruthy();
      expect(r.zohoAccountId).toBe("111");
      expect(r.contentStatus).toBe("stored");
    }
    expect(rows.find((r) => r.zohoMessageId === "s1")!.direction).toBe("outgoing");
    expect(rows.find((r) => r.zohoMessageId === "m1")!.direction).toBe("incoming");
    const bodies = await w.base.run((ctx) => ctx.db.query("clientMailBodies").collect());
    expect(bodies).toHaveLength(2);
    expect(bodies.every((b) => !b.html.includes("onclick") && !b.html.includes("<img"))).toBe(true);
    const threads = await w.base.run((ctx) => ctx.db.query("clientMailThreads").collect());
    expect(threads.length).toBeGreaterThan(0);
    // The delegated mailbox (112) is never read.
    expect(w.mailCalls().some((c) => c.account === "112")).toBe(false);
    // A second run stores nothing new.
    await w.run(w.sam._id);
    expect(await w.rows()).toHaveLength(2);
  });

  it("the same email seen by office and Sal shows once", async () => {
    const t = 5_000_000;
    const w = await world({
      boxes: {
        "111": { inbox: [], sent: [msg("sal-copy", { from: "sam@qualityfirstturf.com", to: CLIENT, cc: "office@qualityfirstturf.com", subject: "Your quote", t, header: "<Q1@mail.zoho.com>" })] },
        "999": { inbox: [], sent: [] },
      },
    });
    // The office sync already stored its own copy (different Zoho id, delivered 30 seconds later).
    await w.base.mutation(internal.crm.clientMail.saveListed, {
      mailbox: "office@qualityfirstturf.com", accountId: "office-acct",
      messages: [{ messageId: "office-copy", folderId: "f", threadId: "office-copy", subject: "Your quote", fromName: "Sam", fromAddress: "sam@qualityfirstturf.com", toAddresses: [CLIENT], ccAddresses: ["office@qualityfirstturf.com"], receivedAt: t + 30_000, preview: "p", hasAttachment: false }],
    });
    expect(await w.rows()).toHaveLength(1);
    await w.run(w.sam._id);
    const rows = await w.rows();
    expect(rows).toHaveLength(1);
    expect(rows[0].zohoMessageId).toBe("office-copy");
    expect(rows[0].dedupeKey).toBeTruthy();
  });

  it("an office row with the same Message-ID stops Sal's copy", async () => {
    const w = await world({
      boxes: { "111": { inbox: [msg("sal-copy", { from: CLIENT, subject: "Hello", t: 9_000_000, header: "<SAME@x.com>" })], sent: [] }, "999": { inbox: [], sent: [] } },
    });
    await w.base.run(async (ctx) => {
      await ctx.db.insert("clientMailMessages", {
        businessId: (await ctx.db.get(w.clientId))!.businessId, clientId: w.clientId, zohoAccountId: "office-acct", zohoMessageId: "office-copy", folderId: "f", threadId: "t",
        subject: "Hello", fromName: "Cara", fromAddress: CLIENT, toAddresses: [], ccAddresses: [], direction: "incoming", receivedAt: 1, preview: "", hasAttachment: false,
        contentStatus: "stored", imagesHidden: false, dedupeKey: "<same@x.com>",
      });
    });
    await w.run(w.sam._id);
    expect((await w.rows()).map((r) => r.zohoMessageId)).toEqual(["office-copy"]);
  });

  it("the office sync skips an email a staff mailbox already stored", async () => {
    const t = 7_000_000;
    const w = await world({
      boxes: { "111": { inbox: [], sent: [msg("sal-copy", { from: "sam@qualityfirstturf.com", to: CLIENT, subject: "Visit", t })] }, "999": { inbox: [], sent: [] } },
    });
    await w.run(w.sam._id);
    expect(await w.rows()).toHaveLength(1);
    const saved = await w.base.mutation(internal.crm.clientMail.saveListed, {
      mailbox: "office@qualityfirstturf.com", accountId: "office-acct",
      messages: [{ messageId: "office-copy", folderId: "f", threadId: "o", subject: "Visit", fromName: "Sam", fromAddress: "sam@qualityfirstturf.com", toAddresses: [CLIENT], ccAddresses: [], receivedAt: t + 20_000, preview: "p", hasAttachment: false }],
    });
    expect(saved.inserted).toBe(0);
    expect(await w.rows()).toHaveLength(1);
  });

  it("walks history in pages and resumes after a stop", async () => {
    // 230 messages newest first; every tenth is from the client.
    const inbox = Array.from({ length: 230 }, (_, i) => msg(`h${i}`, { from: i % 10 === 0 ? CLIENT : "stranger@nowhere.test", t: 1_800_000_000_000 - i * 600_000 }));
    const w = await world({ boxes: { "111": { inbox, sent: [] }, "999": { inbox: [], sent: [] } } });
    const perRun: number[] = [];
    let before = 0;
    await w.run(w.sam._id);
    perRun.push(w.mailCalls().length - before);
    const first = (await w.syncRow(w.sam._id))!;
    expect(first.inboxDone).toBe(false);
    expect(first.running).toBe(false);
    expect((await w.scheduled()).some((s) => s.name.includes("mailboxSync") && s.state.kind === "pending")).toBe(true);
    // A stop: Zoho limits the next listing. Nothing is lost and the cursor stays put.
    w.zoho.z.rateLimitViewOnce = true;
    before = w.mailCalls().length;
    await w.run(w.sam._id);
    perRun.push(w.mailCalls().length - before);
    const stopped = (await w.syncRow(w.sam._id))!;
    expect(stopped.inboxCursor).toBe(first.inboxCursor);
    expect(stopped.lastError).toMatch(/limit/i);
    expect(stopped.running).toBe(false);
    for (let i = 0; i < 10 && !(await w.syncRow(w.sam._id))!.inboxDone; i++) {
      before = w.mailCalls().length;
      await w.run(w.sam._id);
      perRun.push(w.mailCalls().length - before);
    }
    const done = (await w.syncRow(w.sam._id))!;
    expect(done.inboxDone).toBe(true);
    expect(done.sentDone).toBe(true);
    const rows = await w.rows();
    expect(rows).toHaveLength(23);
    expect(new Set(rows.map((r) => r.zohoMessageId)).size).toBe(23);
    expect(Math.max(...perRun)).toBeLessThanOrEqual(20);
    // Newest first, and the walk restarted where it stopped, never from the top.
    const walk = w.mailCalls().filter((c) => c.path.endsWith("/messages/view") && c.query.get("folderId") === "111-in" && c.query.get("limit") === "200" && !c.query.get("status"));
    expect(walk.every((c) => c.query.get("sortorder") === "false")).toBe(true);
    const starts = walk.map((c) => Number(c.query.get("start")));
    expect(starts[0]).toBe(1);
    expect(starts.slice(1).every((n, i) => n > 1 && n >= starts[i])).toBe(true);
  });

  it("stops on needsReconnect without retrying", async () => {
    const w = await world({ expired: true, boxes: { "111": { inbox: [msg("m1", { from: CLIENT })], sent: [] }, "999": { inbox: [], sent: [] } } });
    w.zoho.z.failRefresh = true;
    await w.run(w.sam._id);
    const acct = await w.base.run((ctx) => ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sam._id)).unique());
    expect(acct!.status).toBe("needsReconnect");
    expect(w.mailCalls()).toHaveLength(0);
    expect((await w.scheduled()).filter((s) => s.name.includes("mailboxSync"))).toHaveLength(0);
    const row = await w.syncRow(w.sam._id);
    if (row) {
      expect(row.running).toBe(false);
      expect(row.lastError).not.toContain("AT-");
    }
    // Later runs do not even try to refresh.
    const tokenCalls = w.zoho.z.calls.length;
    await w.run(w.sam._id);
    await w.base.mutation(internal.crm.mailboxSync.tick, {});
    expect(w.zoho.z.calls.length).toBe(tokenCalls);
    expect((await w.scheduled()).filter((s) => s.name.includes("runFor") && (s.args[0] as { userId: string }).userId === w.sam._id)).toHaveLength(0);
    expect(await w.rows()).toHaveLength(0);
  });

  it("a mailbox with mail off is skipped", async () => {
    const w = await world({ mailEnabled: false, boxes: { "111": { inbox: [msg("m1", { from: CLIENT })], sent: [] }, "999": { inbox: [], sent: [] } } });
    await w.run(w.sam._id);
    expect(w.zoho.z.calls).toHaveLength(0);
    await w.base.mutation(internal.crm.mailboxSync.tick, {});
    const runs = (await w.scheduled()).filter((s) => s.name.includes("runFor")).map((s) => (s.args[0] as { userId: string }).userId);
    expect(runs).toEqual([w.pat._id]);
  });

  it("never syncs office@ a second time", async () => {
    const w = await world({ samAddress: "office@qualityfirstturf.com", boxes: { "111": { inbox: [msg("m1", { from: CLIENT })], sent: [] }, "999": { inbox: [], sent: [] } } });
    await w.run(w.sam._id);
    expect(w.zoho.z.calls).toHaveLength(0);
    expect(await w.rows()).toHaveLength(0);
    await w.base.mutation(internal.crm.mailboxSync.tick, {});
    const runs = (await w.scheduled()).filter((s) => s.name.includes("runFor")).map((s) => (s.args[0] as { userId: string }).userId);
    expect(runs).not.toContain(w.sam._id);
  });

  it("a client added later is searched in each mailbox", async () => {
    const LATE = "late@client.com";
    const w = await world({
      boxes: {
        "111": { inbox: [msg("a1", { from: LATE, subject: "From late" })], sent: [] },
        "999": { inbox: [msg("b1", { to: `pat@qualityfirstturf.com, ${LATE}`, from: "pat@qualityfirstturf.com", subject: "To late" })], sent: [] },
      },
    });
    await w.run(w.sam._id);
    await w.run(w.pat._id);
    expect(await w.rows()).toHaveLength(0);
    expect((await w.syncRow(w.sam._id))!.inboxDone).toBe(true);
    const lateId = await w.base.run(async (ctx) => {
      const c = (await ctx.db.get(w.clientId))!;
      const { _id, _creationTime, ...rest } = c;
      void _id; void _creationTime;
      return await ctx.db.insert("clients", { ...rest, email: LATE, emails: [], contacts: [], name: "Late Client", nameKey: "late client" });
    });
    for (let i = 0; i < 4; i++) {
      await w.run(w.sam._id);
      await w.run(w.pat._id);
    }
    const searches = w.mailCalls().filter((c) => c.path.endsWith("/messages/search"));
    expect(searches.some((c) => c.account === "111" && c.query.get("searchKey") === `sender:${LATE}`)).toBe(true);
    expect(searches.some((c) => c.account === "999" && c.query.get("searchKey") === `sender:${LATE}`)).toBe(true);
    const rows = await w.rows();
    expect(rows.filter((r) => r.clientId === lateId).map((r) => r.zohoMessageId).sort()).toEqual(["a1", "b1"]);
    expect(rows.find((r) => r.zohoMessageId === "b1")!.mailboxUserId).toBe(w.pat._id);
    const watched = await w.base.run((ctx) => ctx.db.query("mailboxWatchedAddresses").collect());
    expect(watched.filter((x) => x.address === LATE && x.done)).toHaveLength(2);
  });

  /** Sam's walk finishes before al@x.com becomes a client, so only the search can find his mail. The fake search matches by substring, as Zoho's might. */
  async function nearMatch() {
    const w = await world({
      boxes: {
        "111": { inbox: [msg("near", { from: "pascal@x.com", subject: "Private" }), msg("exact", { from: "Al <AL@x.com>", subject: "Turf" })], sent: [] },
        "999": { inbox: [], sent: [] },
      },
    });
    await w.run(w.sam._id);
    expect((await w.syncRow(w.sam._id))!.inboxDone).toBe(true);
    const alId = await w.base.run(async (ctx) => {
      const { _id, _creationTime, ...rest } = (await ctx.db.get(w.clientId))!;
      void _id; void _creationTime;
      return await ctx.db.insert("clients", { ...rest, email: "al@x.com", emails: [], contacts: [], name: "Al", nameKey: "al" });
    });
    for (let i = 0; i < 4; i++) await w.run(w.sam._id);
    const searched = w.mailCalls().filter((c) => c.path.endsWith("/messages/search")).map((c) => c.query.get("searchKey"));
    expect(searched).toContain("sender:al@x.com");
    return { w, alId, rows: await w.rows() };
  }

  it("a search hit on a near-match address is not stored", async () => {
    const { rows } = await nearMatch();
    expect(rows.some((r) => r.zohoMessageId === "near")).toBe(false);
    expect(rows.some((r) => r.fromAddress === "pascal@x.com")).toBe(false);
  });

  it("a search hit on the exact client address is stored", async () => {
    const { rows, alId } = await nearMatch();
    expect(rows.filter((r) => r.clientId === alId).map((r) => r.zohoMessageId)).toEqual(["exact"]);
  });

  it("mail between staff never reaches a client that has a staff or office address saved", async () => {
    const w = await world({
      boxes: {
        "111": {
          inbox: [
            msg("int1", { from: "office@qualityfirstturf.com", to: "sam@qualityfirstturf.com", subject: "Internal note" }),
            msg("int2", { from: "Pat <PAT@qualityfirstturf.com>", to: "sam@qualityfirstturf.com", cc: "sales-1@example.com", subject: "Private" }),
            msg("ext1", { from: CLIENT, to: "sam@qualityfirstturf.com", cc: "office@qualityfirstturf.com", subject: "Client mail" }),
          ],
          sent: [msg("int3", { from: "sam@qualityfirstturf.com", to: "pm-1@example.com", subject: "To a colleague" })],
        },
        "999": { inbox: [], sent: [] },
      },
    });
    // The client record carries the office mailbox, a colleague's Zoho address and a colleague's sign-in email as contacts.
    await w.base.run(async (ctx) => {
      await ctx.db.patch(w.clientId, {
        contacts: [
          { name: "Office", role: "", phone: "", email: "office@qualityfirstturf.com" },
          { name: "Pat", role: "", phone: "", email: "pat@qualityfirstturf.com" },
          { name: "Pat sign-in", role: "", phone: "", email: "pm-1@example.com" },
        ],
      });
    });
    for (let i = 0; i < 3; i++) await w.run(w.sam._id);
    const rows = await w.rows();
    expect(rows.map((r) => r.zohoMessageId).sort()).toEqual(["ext1"]);
    // The internal addresses are never searched either.
    const searched = w.mailCalls().filter((c) => c.path.endsWith("/messages/search")).map((c) => c.query.get("searchKey") ?? "");
    expect(searched.some((k) => k.includes("qualityfirstturf.com") || k.includes("pm-1@example.com"))).toBe(false);
  });

  it("the unread count adds Zoho's Notification folder and leaves Spam out of the total, with Spam's own count kept", async () => {
    const w = await world({ boxes: { "111": { inbox: [], sent: [], unread: 2, notificationUnread: 1, spamUnread: 5 }, "999": { inbox: [], sent: [] } } });
    await w.run(w.sam._id);
    const acct = await w.base.run((ctx) => ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sam._id)).unique());
    expect(acct!.inboxUnread).toBe(3);
    expect(acct!.folderUnread).toEqual([{ folderId: "111-in", count: 2 }, { folderId: "111-notif", count: 1 }, { folderId: "111-spam", count: 5 }]);
  });

  it("the inbox unread count is saved, no message is stored for non-client mail", async () => {
    const w = await world({ boxes: { "111": { inbox: [msg("m1"), msg("m2")], sent: [msg("s1", { from: "sam@qualityfirstturf.com", to: "else@nowhere.test" })], unread: 7 }, "999": { inbox: [], sent: [] } } });
    await w.run(w.sam._id);
    const acct = await w.base.run((ctx) => ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", w.sam._id)).unique());
    expect(acct!.inboxUnread).toBe(7);
    expect(await w.rows()).toHaveLength(0);
    // No body was fetched for mail that is not a client's.
    expect(w.mailCalls().some((c) => c.path.endsWith("/content"))).toBe(false);
  });

  it("Check now also starts the mailbox sync", async () => {
    const w = await world();
    await w.sales.mutation((await import("../../convex/_generated/api")).api.crm.zohoAccount.syncNow, {});
    const runs = (await w.scheduled()).filter((s) => s.name.includes("runFor")).map((s) => (s.args[0] as { userId: string }).userId);
    expect(runs).toEqual([w.sam._id]);
  });
});
