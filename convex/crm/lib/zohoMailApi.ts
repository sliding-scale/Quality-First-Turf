import { ZohoError, extractAddresses, parseZohoJson, readContent, readFolders, readListedMessages, readMailboxAddresses, unwrapZoho, type ListedMessage } from "./zohoMail";

/* Live Zoho Mail calls for one person's mailbox. Pure fetch wrappers: the caller gives the API root (mailBase), the person's own access token and
   the mailbox's account id. Nothing here reads the database, and no error message carries the token. */

export type Z = { base: string; token: string; accountId: string };
export type Attachment = { attachmentId: string; name: string; size: number };
export type UploadedFile = Record<string, unknown>;

const acct = (z: Z) => `${z.base}/accounts/${encodeURIComponent(z.accountId)}`;
const enc = encodeURIComponent;

async function call(z: Z, method: string, url: string, body?: unknown): Promise<unknown> {
  if (!url.startsWith("https://")) throw new ZohoError("Refusing a Zoho request that is not https.", 400);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Zoho-oauthtoken ${z.token}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return unwrapZoho(res.status, text ? parseZohoJson(text) : {});
}

const withQuery = (url: string, q: Record<string, string>) => {
  const u = new URL(url);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return u.toString();
};

/** A plain GET under the mailbox, unparsed: for the background sync, which reads fields the parsers drop (unread count, sent time). */
export async function getMail(z: Z, path: string, query: Record<string, string> = {}): Promise<unknown> {
  return await call(z, "GET", withQuery(`${acct(z)}${path}`, query));
}

export async function listFolders(z: Z) {
  return readFolders(await call(z, "GET", `${acct(z)}/folders`));
}

/** `start` is Zoho's 1-based position, not a page number. */
/** Zoho's list rows carry the read state in `status`: "0" unread, "1" read (Zoho's list-emails sample and its `status=read|unread`
 *  filter). The shared parser (zohoMail.ts, also the office sync's) drops it, so it is read here from the raw rows. */
function unreadById(data: unknown): Map<string, boolean> {
  const rows = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).messages) ? ((data as Record<string, unknown>).messages as unknown[]) : [];
  const out = new Map<string, boolean>();
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (o.messageId !== undefined && o.status !== undefined) out.set(String(o.messageId), String(o.status) === "0");
  }
  return out;
}

function withUnread(data: unknown, fallbackFolderId: string): { messages: (ListedMessage & { unread: boolean })[]; total: number } {
  const r = readListedMessages(data, fallbackFolderId);
  const unread = unreadById(data);
  return { total: r.total, messages: r.messages.map((m) => ({ ...m, unread: unread.get(m.messageId) ?? false })) };
}

export async function listMessages(z: Z, folderId: string, start: number, limit: number) {
  const url = withQuery(`${acct(z)}/messages/view`, { folderId, start: String(start), limit: String(limit), includeto: "true", sortBy: "date", sortorder: "false" });
  return withUnread(await call(z, "GET", url), folderId);
}

/** Zoho's views across folders (D-252): unread mail, everything, or flagged mail. Spam, Trash and Sent are left out, as in Zoho's own views. */
export type MailView = "unread" | "all" | "flagged";
export async function listView(z: Z, view: MailView, start: number, limit: number) {
  const which: Record<string, string> = view === "unread" ? { status: "unread" } : view === "flagged" ? { flaggedMails: "true" } : {};
  const url = withQuery(`${acct(z)}/messages/view`, { ...which, start: String(start), limit: String(limit), includeto: "true", sortBy: "date", sortorder: "false" });
  return withUnread(await call(z, "GET", url), "");
}

export async function searchMessages(z: Z, query: string, start: number, limit: number) {
  const url = withQuery(`${acct(z)}/messages/search`, { searchKey: `entire:${query}`, start: String(start), limit: String(limit), includeto: "true" });
  return withUnread(await call(z, "GET", url), "");
}

/** The mailbox's own addresses: its primary and its aliases (readMailboxAddresses). */
export async function mailboxAddresses(z: Z): Promise<string[]> {
  return readMailboxAddresses(await call(z, "GET", acct(z)));
}

/** Mail sent to one of the mailbox's addresses (an alias tab, user 2026-12-23), newest first, optionally narrowed by a search. Zoho's `to:`
 *  search may match part of an address, so a listed message whose To names other addresses but never this one exactly is dropped.
 *  `receivedTime` is now: Zoho's default leaves out the last two minutes. */
export async function listSentTo(z: Z, address: string, start: number, limit: number, query = "") {
  // To or Cc (user, 2026-12-24). Checked live on dev: `to:x::or:cc:x` returns both; the words go first, since
  // `entire:w::to:x::or:cc:x` keeps the words for both branches. Zoho has no Bcc search: a Bcc'd copy names nobody in To/Cc.
  const either = `to:${address}::or:cc:${address}`;
  const key = query ? `entire:${query}::${either}` : either;
  const url = withQuery(`${acct(z)}/messages/search`, { searchKey: key, start: String(start), limit: String(limit), includeto: "true", receivedTime: String(Date.now()) });
  const r = withUnread(await call(z, "GET", url), "");
  const want = address.toLowerCase();
  const messages = r.messages.filter((m) => {
    const listed = [...m.toAddresses, ...m.ccAddresses].flatMap((x) => extractAddresses(x));
    return listed.length === 0 || listed.includes(want);
  });
  return { messages, total: r.total };
}

/** The messages of one conversation. Zoho's docs have no thread call, so this asks the list for the conversation and the caller falls back to the one message. */
export async function getThread(z: Z, folderId: string, threadId: string): Promise<ListedMessage[]> {
  const url = withQuery(`${acct(z)}/messages/view`, { folderId, threadId, threadedMails: "true", includeto: "true", limit: "50", start: "1" });
  return readListedMessages(await call(z, "GET", url), folderId).messages;
}

/** One message's header fields (subject, sender, recipients, time). */
export async function getDetails(z: Z, folderId: string, messageId: string): Promise<ListedMessage[]> {
  const data = await call(z, "GET", `${acct(z)}/folders/${enc(folderId)}/messages/${enc(messageId)}/details`);
  return readListedMessages([data], folderId).messages;
}

export async function getContent(z: Z, folderId: string, messageId: string): Promise<string> {
  return readContent(await call(z, "GET", withQuery(`${acct(z)}/folders/${enc(folderId)}/messages/${enc(messageId)}/content`, { includeBlockContent: "true" })));
}

export async function listAttachments(z: Z, folderId: string, messageId: string): Promise<Attachment[]> {
  const data = await call(z, "GET", `${acct(z)}/folders/${enc(folderId)}/messages/${enc(messageId)}/attachmentinfo`);
  const rows = data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).attachments) ? ((data as Record<string, unknown>).attachments as unknown[]) : [];
  const out: Attachment[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const attachmentId = o.attachmentId === undefined ? "" : String(o.attachmentId);
    if (attachmentId) out.push({ attachmentId, name: typeof o.attachmentName === "string" ? o.attachmentName : "attachment", size: Number(o.attachmentSize) || 0 });
  }
  return out;
}

/** The raw Zoho response, for streaming. Never JSON-parsed. */
export async function downloadAttachment(z: Z, folderId: string, messageId: string, attachmentId: string): Promise<Response> {
  const url = `${acct(z)}/folders/${enc(folderId)}/messages/${enc(messageId)}/attachments/${enc(attachmentId)}`;
  const res = await fetch(url, { headers: { Authorization: `Zoho-oauthtoken ${z.token}` } });
  if (res.status === 401 || res.status === 403) throw new ZohoError("Zoho refused the attachment.", res.status);
  if (!res.ok) throw new ZohoError(`Zoho could not give the attachment (${res.status}).`, res.status);
  return res;
}

/** Zoho takes attachments in two steps: each file is uploaded alone, and the message lists what came back. */
export async function uploadAttachment(z: Z, file: { name: string; type: string; bytes: ArrayBuffer }): Promise<UploadedFile> {
  const form = new FormData();
  form.append("attach", new Blob([file.bytes], { type: file.type || "application/octet-stream" }), file.name);
  const res = await fetch(`${acct(z)}/messages/attachments?uploadType=multipart`, { method: "POST", headers: { Accept: "application/json", Authorization: `Zoho-oauthtoken ${z.token}` }, body: form });
  const text = await res.text();
  const data = unwrapZoho(res.status, text ? parseZohoJson(text) : {});
  const first = Array.isArray(data) ? data[0] : data;
  if (typeof first !== "object" || first === null) throw new ZohoError(`Zoho did not accept the file ${file.name}.`, 502);
  return first as UploadedFile;
}

export type Outgoing = { fromAddress: string; to: string[]; cc: string[]; bcc: string[]; subject: string; html: string; attachments: UploadedFile[] };

const payload = (m: Outgoing) => ({
  fromAddress: m.fromAddress, toAddress: m.to.join(","), subject: m.subject, content: m.html, mailFormat: "html", askReceipt: "no",
  ...(m.cc.length ? { ccAddress: m.cc.join(",") } : {}), ...(m.bcc.length ? { bccAddress: m.bcc.join(",") } : {}),
  ...(m.attachments.length ? { attachments: m.attachments } : {}),
});

export async function sendMessage(z: Z, m: Outgoing): Promise<void> {
  await call(z, "POST", `${acct(z)}/messages`, payload(m));
}

/** Reply, reply all or forward, always against the original message id. Zoho's docs confirm only "reply". */
export async function replyTo(z: Z, messageId: string, action: "reply" | "replyall" | "forward", m: Outgoing): Promise<void> {
  await call(z, "POST", `${acct(z)}/messages/${enc(messageId)}`, { ...payload(m), action });
}

export async function updateMessages(z: Z, ids: string[], op: "markRead" | "markUnread" | "move", folderId?: string): Promise<void> {
  if (op === "move") {
    if (!folderId) throw new ZohoError("Choose a folder to move to.", 400);
    await call(z, "PUT", `${acct(z)}/updatemessage`, { mode: "moveMessage", messageId: ids, destfolderId: folderId });
    return;
  }
  await call(z, "PUT", `${acct(z)}/updatemessage`, { mode: op === "markRead" ? "markAsRead" : "markAsUnread", messageId: ids });
}

/** Zoho's own delete: from a normal folder it goes to Trash, from Trash it is gone for good. The CRM's remove moves to Trash instead and never calls this. */
export async function deleteMessages(z: Z, folderId: string, ids: string[]): Promise<void> {
  for (const id of ids) await call(z, "DELETE", `${acct(z)}/folders/${enc(folderId)}/messages/${enc(id)}`);
}
