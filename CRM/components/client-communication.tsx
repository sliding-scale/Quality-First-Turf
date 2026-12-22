"use client";

/* Email on the client Communication tab (D-064). The list is what the sync has already stored, so opening the page
   does not call Zoho. Opening one message loads its body once, if it is not stored yet. The Email button sends from the person's own Zoho mailbox; there is no reply here. */

import { ConvexError } from "convex/values";
import { useAction, usePaginatedQuery, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { quoteDateTime } from "@/lib/format";
import { useZohoActions, useZohoMine } from "@/lib/zoho";
import { EmailCompose } from "./email-compose";
import { Icon } from "./icon";
import { CommunicationSkeleton, Sk } from "./skeletons";
import { useStaff } from "./staff-context";

type Thread = {
  _id: Id<"clientMailThreads">;
  threadId: string;
  subject: string;
  latestAt: number;
  preview: string;
  fromName: string;
  fromAddress: string;
  toAddresses: string[];
  direction: "incoming" | "outgoing";
  count: number;
  hasAttachment: boolean;
};

const party = (name: string, address: string) => {
  if (!address) return name || "Unknown";
  if (!name || name.toLowerCase() === address) return address;
  return `${name} <${address}>`;
};

const people = (addresses: string[]) => (addresses.length ? addresses.join(", ") : "—");

export function ClientCommunication({
  clientId,
  hasEmail,
  mainEmail = "",
  lastCommunication,
  jumpToLatest = 0,
}: {
  clientId: Id<"clients">;
  hasEmail: boolean;
  /** The client's main email address: the Email button writes to it. */
  mainEmail?: string;
  lastCommunication?: { at: number; text: string };
  /** Bumped by the Last communication card: open the newest conversation and scroll to it. */
  jumpToLatest?: number;
}) {
  const { isAdmin } = useStaff();
  const status = useQuery(api.crm.clientMail.status, {});
  const threads = usePaginatedQuery(api.crm.clientMail.list, { clientId }, { initialNumItems: 20 });
  const syncNow = useAction(api.crm.zohoMailSync.syncNow);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [openMessage, setOpenMessage] = useState<Id<"clientMailMessages"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [composing, setComposing] = useState(false);
  const mine = useZohoMine();
  const mySync = useZohoActions().syncNow;
  const mailbox = mine?.account && mine.account.status === "connected" && mine.account.mailEnabled
    ? (mine.account.mailAddresses.find((m) => m.primary) ?? mine.account.mailAddresses[0])
    : undefined;

  const loading = threads.status === "LoadingFirstPage" && threads.results.length === 0;
  const newest = threads.results[0]?.threadId;
  // A new jump opens the newest conversation (state adjusted while rendering, as React suggests for a changed prop), then the effect scrolls to it.
  const [seenJump, setSeenJump] = useState(0);
  if (jumpToLatest && jumpToLatest !== seenJump && newest) {
    setSeenJump(jumpToLatest);
    setOpenMessage(null);
    setOpenThread(newest);
  }
  useEffect(() => {
    if (!seenJump || !newest) return;
    const el = document.querySelector(`[data-thread="${CSS.escape(newest)}"]`);
    if (!el) return;
    const go = () => el.scrollIntoView({ behavior: "smooth", block: "start" });
    // The email's body loads a moment later and makes the page taller, so it scrolls again as it grows, for two seconds.
    const timer = setTimeout(go, 300);
    const grow = new ResizeObserver(go);
    grow.observe(el);
    const stop = setTimeout(() => grow.disconnect(), 2000);
    return () => { clearTimeout(timer); clearTimeout(stop); grow.disconnect(); };
    // Only when a jump is handled, not when the list changes later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seenJump]);
  if (loading) return <CommunicationSkeleton />;
  const line = statusLine(status);

  async function onSync() {
    setBusy(true);
    setSyncError("");
    try {
      // office@ (Admins only) and the person's own mailbox, so mail that reached either one turns up here.
      await Promise.all([isAdmin ? syncNow({}) : null, mailbox ? mySync({}) : null]);
    } catch (err) {
      setSyncError(err instanceof ConvexError && typeof err.data === "string" ? err.data : "Could not sync. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cj-card">
      <div className="cj-card-head">
        <div>
          <h3>Email</h3>
          {line && <div className="cj-mail-sync">{line}</div>}
        </div>
        {mainEmail && mine !== undefined && (mailbox ? (
          <button type="button" className="btn" onClick={() => setComposing(true)}>Email</button>
        ) : (
          <Link className="btn" href="/settings/zoho" title="Connect your Zoho Mail in My Zoho to email from here">Email</Link>
        ))}
        {(isAdmin || mailbox) && (
          <button type="button" className="cj-link" onClick={() => void onSync()} disabled={busy || status?.running}>
            {busy || status?.running ? "Syncing…" : "Sync now"}
          </button>
        )}
      </div>
      {(hasEmail || threads.results.length > 0) && <p className="cj-mail-note">{mailbox ? "Emails you send from here appear in this list after the next mailbox check. Replying stays in Zoho Mail." : "Connect your Zoho Mail in My Zoho to email this client from here. Replying stays in Zoho Mail."}</p>}
      {composing && mailbox && (
        <EmailCompose
          accountId={mailbox.accountId}
          from={mailbox.address}
          start={{ to: [mainEmail] }}
          onClose={() => setComposing(false)}
          onSent={() => void mySync({}).catch(() => undefined)}
        />
      )}
      {isAdmin && status?.lastError ? <p className="cj-mail-error">{status.lastError}</p> : null}
      {syncError ? <p className="cj-mail-error">{syncError}</p> : null}

      {threads.results.length === 0 ? (
        <div className="cj-empty">
          {lastCommunication && (
            <div className="cj-msg">
              <div className="when">{quoteDateTime(lastCommunication.at)}</div>
              <p>{lastCommunication.text}</p>
            </div>
          )}
          <b>{hasEmail ? "No emails yet" : "No email address on this client"}</b>
          <span>{emptyCopy(hasEmail, status)}</span>
        </div>
      ) : (
        <>
          {threads.results.map((thread) => (
            <ThreadRow
              key={thread._id}
              clientId={clientId}
              thread={thread}
              open={openThread === thread.threadId}
              openMessage={openMessage}
              onToggle={() => {
                setOpenMessage(null);
                setOpenThread((current) => (current === thread.threadId ? null : thread.threadId));
              }}
              onOpenMessage={setOpenMessage}
            />
          ))}
          {(threads.status === "CanLoadMore" || threads.status === "LoadingMore") && (
            <div className="cj-mail-more">
              <button type="button" className="btn" onClick={() => threads.loadMore(20)} disabled={threads.status === "LoadingMore"}>
                {threads.status === "LoadingMore" ? "Loading…" : "Show more"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ThreadRow({
  clientId,
  thread,
  open,
  openMessage,
  onToggle,
  onOpenMessage,
}: {
  clientId: Id<"clients">;
  thread: Thread;
  open: boolean;
  openMessage: Id<"clientMailMessages"> | null;
  onToggle: () => void;
  onOpenMessage: (id: Id<"clientMailMessages"> | null) => void;
}) {
  const messages = useQuery(api.crm.clientMail.threadMessages, open ? { clientId, threadId: thread.threadId } : "skip");
  return (
    <div className={`cj-thread${open ? " open" : ""}`} data-thread={thread.threadId} style={{ scrollMarginTop: 72 }}>
      <button type="button" className="cj-mail" aria-expanded={open} onClick={onToggle}>
        <div className="cj-mail-top">
          <b><span className="cj-chev"><Icon name="chevright" size={16} /></span>{thread.subject}</b>
          <span className="when">{quoteDateTime(thread.latestAt)}</span>
        </div>
        <div className="cj-mail-meta">
          <span className={`cj-dir${thread.direction === "outgoing" ? " out" : ""}`}><i />{thread.direction === "outgoing" ? "Outgoing" : "Incoming"}</span>
          <span>{party(thread.fromName, thread.fromAddress)} → {people(thread.toAddresses)}</span>
          {thread.hasAttachment && <span>Has an attachment</span>}
        </div>
        {thread.preview && !(open && thread.count === 1) && <p className="cj-mail-preview">{thread.preview}</p>}
        {thread.count > 1 && <div className="cj-mail-count">{thread.count} messages in this conversation</div>}
      </button>
      {open && (
        <div className="cj-thread-body fade-in">
          {messages === undefined ? (
            <div className="cj-mail"><Sk w="70%" h={16} /><Sk w="40%" h={14} style={{ marginTop: 8 }} /></div>
          ) : messages.length === 1 ? (
            // One email in the conversation: its header is the row above, so only the message itself opens (user, 2026-12-08).
            <MessageBody id={messages[0]._id} />
          ) : messages.map((message) => (
            <div key={message._id}>
              <button
                type="button"
                className={`cj-mail-line${openMessage === message._id ? " open" : ""}`}
                aria-expanded={openMessage === message._id}
                onClick={() => onOpenMessage(openMessage === message._id ? null : message._id)}
              >
                <div className="cj-mail-top">
                  <b>{message.subject}</b>
                  <span className="when">{quoteDateTime(message.receivedAt)}</span>
                </div>
                <div className="cj-mail-meta">
                  <span className={`cj-dir${message.direction === "outgoing" ? " out" : ""}`}><i />{message.direction === "outgoing" ? "Outgoing" : "Incoming"}</span>
                  <span>{party(message.fromName, message.fromAddress)} → {people(message.toAddresses)}</span>
                  {message.mailboxUserName && <span>via {message.mailboxUserName}</span>}
                </div>
                {openMessage !== message._id && message.preview && <p className="cj-mail-preview">{message.preview}</p>}
              </button>
              {openMessage === message._id && <MessageBody id={message._id} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageBody({ id }: { id: Id<"clientMailMessages"> }) {
  const detail = useQuery(api.crm.clientMail.detail, { messageId: id });
  const load = useAction(api.crm.zohoMailSync.loadContent);
  const [failed, setFailed] = useState("");
  const status = detail?.contentStatus;

  useEffect(() => {
    if (status !== "pending") return;
    let cancelled = false;
    load({ messageId: id }).catch((err: unknown) => {
      if (!cancelled) setFailed(err instanceof ConvexError && typeof err.data === "string" ? err.data : "The message could not be loaded.");
    });
    return () => {
      cancelled = true;
    };
  }, [status, id, load]);

  if (detail === undefined) {
    return <div className="cj-mail-body"><Sk w="100%" h={14} /><Sk w="80%" h={14} style={{ marginTop: 8 }} /></div>;
  }
  if (detail === null) return <div className="cj-mail-body">This email is no longer available.</div>;
  if (detail.contentStatus === "pending" && !failed) {
    return <div className="cj-mail-body" aria-busy="true"><Sk w="100%" h={14} /><Sk w="92%" h={14} style={{ marginTop: 8 }} /><Sk w="70%" h={14} style={{ marginTop: 8 }} /></div>;
  }
  const via = detail.mailboxUserName ? <p>via {detail.mailboxUserName}</p> : null;
  if (detail.contentStatus !== "stored") {
    return (
      <div className="cj-mail-body">
        {via}
        {detail.ccAddresses.length > 0 && <p>Cc: {people(detail.ccAddresses)}</p>}
        <p>{failed || detail.preview || "The full message could not be loaded from Zoho Mail."}</p>
      </div>
    );
  }
  return (
    <div className="cj-mail-body">
      {via}
      {detail.ccAddresses.length > 0 && <p>Cc: {people(detail.ccAddresses)}</p>}
      {detail.hasAttachment && <p>This message has an attachment. Open it in Zoho Mail to download it.</p>}
      {detail.imagesHidden && <p className="cj-mail-images">Images are left out so opening this here does not notify the sender.</p>}
      {detail.html ? <div dangerouslySetInnerHTML={{ __html: detail.html }} /> : <p>{detail.preview || "This message has no body."}</p>}
    </div>
  );
}

function statusLine(status: { configured: boolean; running: boolean; historyComplete: boolean; lastSuccessAt: number | null; lastError: string } | undefined): string {
  if (!status) return "";
  if (!status.configured) return "Zoho Mail isn't connected yet.";
  if (status.running) return "Syncing…";
  if (status.lastError) return "The last sync did not finish. It will try again.";
  if (!status.historyComplete) return "Loading earlier emails…";
  if (status.lastSuccessAt) return `Updated ${quoteDateTime(status.lastSuccessAt)}`;
  return "";
}

function emptyCopy(hasEmail: boolean, status: { configured: boolean; historyComplete: boolean } | undefined): string {
  if (!hasEmail) return "Add an email address and messages with the office mailbox will show up here. Texts and chats are not connected.";
  if (status && !status.configured) return "Messages will appear here once Zoho Mail is connected. Texts and chats are not connected.";
  if (status && !status.historyComplete) return "Looking through the mailbox. Emails will show up here as they are found.";
  return "Emails with the office mailbox will appear here. Texts and chats are not connected.";
}
