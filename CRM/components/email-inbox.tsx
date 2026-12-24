"use client";

/* The Email tab of Messages (spec 2026-12-18-zoho-mail-workdrive, section 2): the signed-in person's own Zoho mailbox, read live through
   api.crm.mailbox.*. Folders, the folder's messages (25 a page, Previous and Next: Zoho gives no total) with Zoho's search, and the reading pane.
   Three columns on a desktop, one at a time on a phone. Nothing read here is stored. */

import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { quoteDate, quoteDateTime, quoteMonthDay, quoteTime } from "@/lib/format";
import {
  fileSize, replyRecipients, replySubject, useMailActions, useMailAddresses, useMailFolders, useMailList, useMailThread,
  type MailFolder, type MailListed, type MailMessage, type MailView, type ReplyAction,
} from "@/lib/email";
import { failure } from "@/lib/pipeline";
import { useZohoMine } from "@/lib/zoho";
import { ConfirmDelete } from "./confirm-delete";
import { EmailCompose, type ComposeStart } from "./email-compose";
import { Icon } from "./icon";
import { EmailGridSkeleton, EmailListRowsSkeleton, EmailReadSkeleton, Sk } from "./skeletons";
import { useUI } from "./ui-provider";

type Box = { accountId: string; address: string; primary: boolean };

export function EmailTab() {
  const mine = useZohoMine();
  if (mine === undefined) return <EmailGridSkeleton />;
  const a = mine.account;
  if (!a || a.status !== "connected" || !a.mailEnabled || a.mailAddresses.length === 0) {
    const why = !a
      ? "Connect your Zoho account in My Zoho to read and send your email from Launchpad."
      : a.status !== "connected"
        ? "Zoho no longer accepts your connection. Reconnect in My Zoho to use email here."
        : !a.mailEnabled
          ? "Mail is turned off in My Zoho. Turn it on to use email here."
          : "No mailbox was found for your Zoho account. Connect again in My Zoho.";
    return (
      <div className="empty-state em-connect">
        <h2>Connect Zoho to use email here</h2>
        <p>{why}</p>
        <Link className="btn primary" href="/settings/zoho">Open My Zoho</Link>
      </div>
    );
  }
  return <EmailInbox boxes={a.mailAddresses} folderUnread={a.folderUnread} unreadTotal={a.inboxUnread ?? 0} />;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isPath = (f: MailFolder | undefined, path: string) => f?.path.toLowerCase() === path;
/** Whether a folder's unread mail is in the count beside Messages: everything but Spam, as Zoho's Unread view (D-252). */
const inBadge = (f: MailFolder | undefined) => !isPath(f, "/spam");
/** Zoho's views across folders, below the folder list (D-252). A chosen view is kept as `view:<name>` in place of a folder id. */
const VIEWS: { view: MailView; name: string }[] = [{ view: "unread", name: "Unread" }, { view: "all", name: "All messages" }, { view: "flagged", name: "Flagged" }];
const viewOf = (choice: string | null): MailView | null => (choice?.startsWith("view:") ? (choice.slice(5) as MailView) : null);
const Count = ({ n }: { n: number }) => (n > 0 ? <small className="em-unread" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</small> : null);
const when = (ms: number) => (quoteDate(ms) === quoteDate(Date.now()) ? quoteTime(ms) : quoteMonthDay(ms));

function EmailInbox({ boxes, folderUnread, unreadTotal }: { boxes: Box[]; folderUnread: { folderId: string; count: number }[]; unreadTotal: number }) {
  const { toast, dropdown } = useUI();
  const actions = useMailActions();
  const primary = boxes.find((b) => b.primary) ?? boxes[0];
  const [accountId, setAccountId] = useState(primary.accountId);
  const box = boxes.find((b) => b.accountId === accountId) ?? primary;
  // The unread count beside a folder, kept by the mailbox sync for the primary mailbox only (D-251).
  const unreadIn = (folderId: string) => (box.primary ? (folderUnread.find((f) => f.folderId === folderId)?.count ?? 0) : 0);
  const unreadAll = box.primary ? unreadTotal : 0;
  const accountArg = box.accountId;
  const folders = useMailFolders(accountArg);
  // One tab per address of the mailbox: All mail, then the mail sent to each address, the primary and its aliases (user, 2026-12-23).
  const addresses = useMailAddresses(accountArg);
  const tabs = addresses.data ?? [];
  const [aliasChoice, setAliasChoice] = useState<string | null>(null);
  const alias = aliasChoice && tabs.includes(aliasChoice) ? aliasChoice : null;
  const [folderChoice, setFolderChoice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ folderId: string; messageId: string } | null>(null);
  const [showImages, setShowImages] = useState(false);
  const [compose, setCompose] = useState<ComposeStart | null>(null);
  const [deleting, setDeleting] = useState<{ folderId: string; messageId: string } | null>(null);
  const [working, setWorking] = useState(false);
  // Read state changed here since the list loaded (opened, or Mark unread), by message id. Zoho's own state shows for everything else.
  const [unreadNow, setUnreadNow] = useState<Record<string, boolean>>({});

  const inbox = folders.data?.find((f) => isPath(f, "/inbox"));
  // Opens on All messages (user, 2026-12-22, D-253); choosing a mailbox goes back to it.
  const view = viewOf(folderChoice ?? "view:all");
  const folderId = view ? null : (folderChoice ?? inbox?.folderId ?? folders.data?.[0]?.folderId ?? null);
  const folder = folders.data?.find((f) => f.folderId === folderId);
  const list = useMailList(accountArg, folderId, page, query, view, alias);
  const thread = useMailThread(accountArg, open, showImages);
  const messages = thread.data?.messages;
  const latest = messages?.[messages.length - 1];
  const openFolder = folders.data?.find((f) => f.folderId === open?.folderId);

  const chooseBox = (id: string) => {
    setAccountId(id);
    setAliasChoice(null);
    setFolderChoice(null);
    setPage(1);
    setQuery("");
    setDraft("");
    setOpen(null);
  };
  const chooseFolder = (id: string) => {
    setAliasChoice(null);
    setFolderChoice(id);
    setPage(1);
    setQuery("");
    setDraft("");
    setOpen(null);
  };
  const chooseAlias = (address: string | null) => {
    setAliasChoice(address);
    setPage(1);
    setQuery("");
    setDraft("");
    setOpen(null);
  };
  const openMessage = (m: MailListed) => {
    const where = m.folderId || folderId || "";
    setOpen({ folderId: where, messageId: m.messageId });
    setShowImages(false);
    const wasUnread = unreadNow[m.messageId] ?? m.unread;
    setUnreadNow((u) => ({ ...u, [m.messageId]: false }));
    // Opening a message reads it, as in Zoho. Best effort: a failure here is not worth a message.
    const inFolder = folders.data?.find((f) => f.folderId === where);
    void actions.mark({ accountId: accountArg, messageIds: [m.messageId], read: true, changed: wasUnread, inBadge: inBadge(inFolder), folderId: where }).catch(() => undefined);
  };

  async function act(run: () => Promise<unknown>, done: string, fail: string) {
    setWorking(true);
    try {
      await run();
      toast(done);
      setOpen(null);
      list.reload();
    } catch (e) {
      toast(failure(e, fail));
    } finally {
      setWorking(false);
    }
  }

  const reply = (action: ReplyAction) => {
    if (!latest) return;
    // Never quote remote images, even after Show images: the editor would load them.
    const quoted = latest.html.replace(/<img\b[^>]*>/gi, "");
    const who = escapeHtml(latest.fromName ? `${latest.fromName} <${latest.fromAddress}>` : latest.fromAddress);
    const head = action === "forward"
      ? `---------- Forwarded message ----------<br>From: ${who}<br>Date: ${escapeHtml(quoteDateTime(latest.receivedAt))}<br>Subject: ${escapeHtml(latest.subject)}<br>To: ${escapeHtml(latest.toAddresses.join(", "))}<br><br>`
      : `On ${escapeHtml(quoteDateTime(latest.receivedAt))}, ${who} wrote:<br>`;
    setCompose({
      ...replyRecipients(latest, action, [...boxes.map((b) => b.address), ...tabs]),
      subject: replySubject(latest.subject, action),
      html: action === "forward" ? `<div>${head}${quoted}</div>` : `<div>${head}</div><blockquote>${quoted}</blockquote>`,
      replyTo: { messageId: latest.messageId, folderId: latest.folderId, action },
    });
  };

  const folderList = folders.data ?? [];
  const searching = query !== "";
  // In an alias tab nothing in the folder list is the one shown; choosing one there goes back to All mail.
  const inFolders = !searching && !alias;

  return (
    <div className={`em${open ? " reading" : ""}`}>
      <div className={`em-bar${boxes.length > 1 ? " has-box" : ""}`}>
        {boxes.length > 1 && (
          <label className="em-select">
            <span className="sr">Mailbox</span>
            <select value={box.accountId} onChange={(e) => chooseBox(e.target.value)}>
              {boxes.map((b) => <option key={b.accountId} value={b.accountId}>{b.address}</option>)}
            </select>
          </label>
        )}
        <label className="em-select em-phone">
          <span className="sr">Folder</span>
          <select value={searching || alias ? "" : view ? `view:${view}` : folderId ?? ""} onChange={(e) => chooseFolder(e.target.value)} disabled={folderList.length === 0}>
            {(searching || alias) && <option value="">{alias ? `Sent to ${alias}` : "Search results"}</option>}
            <optgroup label="Views">
              {VIEWS.map((x) => <option key={x.view} value={`view:${x.view}`}>{x.name}{x.view === "unread" && unreadAll > 0 ? ` (${unreadAll})` : ""}</option>)}
            </optgroup>
            <optgroup label="Folders">
              {folderList.map((f) => <option key={f.folderId} value={f.folderId}>{f.name}{unreadIn(f.folderId) > 0 ? ` (${unreadIn(f.folderId)})` : ""}</option>)}
            </optgroup>
          </select>
        </label>
        <button type="button" className="btn primary em-phone" onClick={() => setCompose({})}><Icon name="compose" size={18} /> Compose</button>
      </div>
      {(addresses.loading || tabs.length > 1) && (
        <div className="tabs em-alias-tabs" role="tablist" aria-label="Inboxes">
          {addresses.loading ? (
            [0, 1, 2].map((i) => <Sk key={i} w={150} h={16} style={{ margin: "12px 18px 12px 0" }} />)
          ) : (
            [null, ...tabs].map((t) => (
              <button key={t ?? "all"} type="button" role="tab" aria-selected={alias === t} className={`tab${alias === t ? " active" : ""}`} onClick={() => chooseAlias(t)}>
                {t ?? "All mail"}
              </button>
            ))
          )}
        </div>
      )}
      <div className="em-grid">
        <nav className="card em-folders" aria-label="Folders">
          <button type="button" className="btn primary em-compose-btn" onClick={() => setCompose({})}><Icon name="compose" size={18} /> Compose</button>
          {folders.loading ? (
            <div className="em-folder-sk">{[0, 1, 2, 3, 4].map((i) => <Sk key={i} w="70%" h={16} style={{ margin: "10px 12px" }} />)}</div>
          ) : folders.error && !folders.data ? (
            <div className="em-empty">{folders.error} <button type="button" className="linkbtn" onClick={folders.reload}>Try again</button></div>
          ) : (
            <div className="em-folder-scroll">
              <h4 className="em-folder-head">Views</h4>
              <ul>
                {VIEWS.map((x) => {
                  const on = inFolders && view === x.view;
                  const n = x.view === "unread" ? unreadAll : 0;
                  return (
                    <li key={x.view}>
                      <button type="button" className={`em-folder${on ? " on" : ""}${n > 0 ? " has-unread" : ""}`} aria-current={on ? "true" : undefined} onClick={() => chooseFolder(`view:${x.view}`)}>
                        <span>{x.name}</span>
                        <Count n={n} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <h4 className="em-folder-head">Folders</h4>
              <ul>
                {folderList.map((f) => {
                  const on = inFolders && f.folderId === folderId;
                  const n = unreadIn(f.folderId);
                  return (
                    <li key={f.folderId}>
                      <button type="button" className={`em-folder${on ? " on" : ""}${n > 0 ? " has-unread" : ""}`} aria-current={on ? "true" : undefined} onClick={() => chooseFolder(f.folderId)}>
                        <span>{f.name}</span>
                        <Count n={n} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </nav>

        <section className="card em-list" aria-label={alias ? `Mail sent to ${alias}` : searching ? "Search results" : view ? VIEWS.find((x) => x.view === view)?.name : folder?.name ?? "Messages"}>
          <div className="em-list-head">
            <form className="searchbox" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(draft.trim()); setPage(1); setOpen(null); }}>
              <span><Icon name="search" size={20} /></span>
              <input type="search" placeholder={alias ? `Search mail sent to ${alias}` : "Search mail (press Enter)"} aria-label="Search mail" value={draft} onChange={(e) => { setDraft(e.target.value); if (!e.target.value && query) { setQuery(""); setPage(1); } }} />
            </form>
            <button type="button" className="btn small" onClick={list.reload} disabled={list.loading}>Refresh</button>
          </div>
          {searching && (
            <div className="em-searching">
              Results for “{query}” <button type="button" className="linkbtn" onClick={() => { setQuery(""); setDraft(""); setPage(1); }}>Clear</button>
            </div>
          )}
          {list.error && list.data && <div className="em-warn" role="status">{list.error}</div>}
          {list.loading || (folders.loading && !searching) ? (
            <EmailListRowsSkeleton />
          ) : list.error && !list.data ? (
            <div className="em-empty">{list.error} <button type="button" className="linkbtn" onClick={list.reload}>Try again</button></div>
          ) : !list.data || list.data.messages.length === 0 ? (
            <div className="em-empty">{searching ? "Nothing matches that search." : page > 1 ? "No more messages." : alias ? `No mail sent to ${alias}.` : view === "unread" ? "No unread messages." : view === "flagged" ? "No flagged messages." : "No messages in this folder."}</div>
          ) : (
            <ul className="em-rows">
              {list.data.messages.map((m) => {
                const on = open?.messageId === m.messageId;
                const sent = isPath(folder, "/sent") && !searching;
                return (
                  <li key={m.messageId}>
                    <button type="button" className={`em-row${on ? " on" : ""}${unreadNow[m.messageId] ?? m.unread ? " unread" : ""}`} onClick={() => openMessage(m)}>
                      {(unreadNow[m.messageId] ?? m.unread) && <span className="sr">Unread. </span>}
                      <span className="em-row-top">
                        <b title={sent ? m.toAddresses.join(", ") : m.fromAddress}>{sent ? `To: ${m.toAddresses[0] ?? ""}` : m.fromName || m.fromAddress}</b>
                        <small>{when(m.receivedAt)}</small>
                      </span>
                      <span className="em-row-subject">{m.hasAttachment && <Icon name="file" size={14} />}{m.subject || "(no subject)"}</span>
                      <span className="em-row-preview">{m.preview}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {(page > 1 || list.data?.hasMore) && (
            <div className="pager em-pager">
              <span className="left">Page {page}</span>
              <span className="pages">
                <button type="button" className="pg" disabled={page === 1 || list.loading} onClick={() => { setPage(page - 1); setOpen(null); }}><Icon name="chevleft" size={18} /> Previous</button>
                <button type="button" className="pg" disabled={!list.data?.hasMore || list.loading} onClick={() => { setPage(page + 1); setOpen(null); }}>Next <Icon name="chevright" size={18} /></button>
              </span>
            </div>
          )}
        </section>

        <section className="card em-read" aria-label="Message">
          {!open ? (
            <div className="em-empty tall">Choose a message to read it.</div>
          ) : thread.loading ? (
            <EmailReadSkeleton />
          ) : !messages || messages.length === 0 ? (
            <div className="em-empty tall">
              {thread.error ?? "That message was not found."} {thread.error && <button type="button" className="linkbtn" onClick={thread.reload}>Try again</button>}
              <button type="button" className="btn small em-back" onClick={() => setOpen(null)}><Icon name="arrowleft" size={16} /> Back</button>
            </div>
          ) : (
            <>
              <header className="em-read-head">
                <button type="button" className="btn small em-back" onClick={() => setOpen(null)}><Icon name="arrowleft" size={16} /> Back</button>
                <h2>{latest?.subject || "(no subject)"}</h2>
                <div className="em-actions">
                  <button type="button" className="btn small" onClick={() => reply("reply")} disabled={working}>Reply</button>
                  <button type="button" className="btn small" onClick={() => reply("replyall")} disabled={working}>Reply all</button>
                  <button type="button" className="btn small" onClick={() => reply("forward")} disabled={working}>Forward</button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={working}
                    onClick={(e) => dropdown(e.currentTarget, [
                      { heading: "Move to" },
                      ...folderList.filter((f) => f.folderId !== open.folderId).map((f) => ({
                        label: f.name,
                        onSelect: () => void act(() => actions.move({ accountId: accountArg, messageIds: [open.messageId], folderId: f.folderId }), `Moved to ${f.name}.`, "The message could not be moved."),
                      })),
                    ])}
                  >
                    Move <Icon name="chevdown" size={14} />
                  </button>
                  <button type="button" className="btn small" disabled={working} onClick={() => { const id = open.messageId; void act(async () => { await actions.mark({ accountId: accountArg, messageIds: [id], read: false, changed: true, inBadge: inBadge(openFolder), folderId: open.folderId }); setUnreadNow((u) => ({ ...u, [id]: true })); }, "Marked as unread.", "The message could not be marked as unread."); }}>Mark unread</button>
                  {!isPath(openFolder, "/trash") && <button type="button" className="btn small em-del" disabled={working} onClick={() => setDeleting(open)}>Delete</button>}
                </div>
              </header>
              {thread.error && <div className="em-warn" role="status">{thread.error}</div>}
              {messages.some((m) => m.imagesHidden) && (
                <div className="em-images">
                  Images are hidden, so the sender cannot see that you opened this. <button type="button" className="linkbtn" onClick={() => setShowImages(true)}>Show images</button>
                </div>
              )}
              <LinkedClients ids={[...new Set(messages.map((m) => m.clientId).filter((x): x is NonNullable<typeof x> => x !== null))]} />
              <div className="em-thread">
                {messages.map((m) => <Message key={m.messageId} m={m} accountId={accountArg} />)}
              </div>
            </>
          )}
        </section>
      </div>

      {compose && <EmailCompose accountId={accountArg} from={alias ?? box.address} sendAs={alias ?? undefined} start={compose} onClose={() => setCompose(null)} onSent={() => list.reload()} />}
      {deleting && (
        <ConfirmDelete
          title="Delete this email?"
          note="It moves to Trash in Zoho Mail, where it can still be restored."
          doneMessage="Moved to Trash."
          failMessage="The message could not be deleted."
          action={async () => {
            await actions.remove({ accountId: accountArg, folderId: deleting.folderId, messageIds: [deleting.messageId] });
            setOpen((o) => (o?.messageId === deleting.messageId ? null : o));
            list.reload();
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function Message({ m, accountId }: { m: MailMessage; accountId: string }) {
  const { toast } = useUI();
  const { attachmentUrl } = useMailActions();
  const [fetching, setFetching] = useState<string | null>(null);
  async function download(attachmentId: string) {
    setFetching(attachmentId);
    try {
      // A one-use link that lasts 60 seconds: open it now, never keep it. The file comes as a download, so the page stays.
      const url = await attachmentUrl({ accountId, folderId: m.folderId, messageId: m.messageId, attachmentId });
      window.location.assign(url);
    } catch (e) {
      toast(failure(e, "The attachment could not be downloaded."));
    } finally {
      setFetching(null);
    }
  }
  return (
    <article className="em-msg">
      <div className="em-msg-head">
        <b>{m.fromName || m.fromAddress}</b> {m.fromName && <span className="em-addr-muted">&lt;{m.fromAddress}&gt;</span>}
        <small>{quoteDateTime(m.receivedAt)}</small>
      </div>
      <div className="em-msg-to">
        To {m.toAddresses.join(", ") || "(none)"}
        {m.ccAddresses.length > 0 && <> · Cc {m.ccAddresses.join(", ")}</>}
      </div>
      {/* Sanitized in the backend (sanitizeEmailHtml): no scripts, styles, handlers or forms; images only after Show images. */}
      <div className="em-body" dangerouslySetInnerHTML={{ __html: m.html }} />
      {m.attachments.length > 0 && (
        <div className="em-attachments">
          {m.attachments.map((a) => (
            <button key={a.attachmentId} type="button" className="em-attachment" onClick={() => void download(a.attachmentId)} disabled={fetching === a.attachmentId}>
              <Icon name="file" size={18} />
              <span>{a.name}</span>
              <small>{fetching === a.attachmentId ? "Downloading…" : fileSize(a.size)}</small>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

function LinkedClients({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  return (
    <div className="em-linked">
      {ids.map((id) => <LinkedClient key={id} id={id} />)}
    </div>
  );
}

function LinkedClient({ id }: { id: string }) {
  const client = useQuery(api.crm.clients.get, { id });
  if (client === null) return null;
  return (
    <Link className="em-linked-row" href={`/clients/${id}`}>
      Linked client: {client === undefined ? <Sk w={120} h={14} /> : <b>{client.name}</b>} <Icon name="chevright" size={16} />
    </Link>
  );
}
