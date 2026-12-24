"use client";

/* The Email tab's door to the live mailbox (api.crm.mailbox.*, the signed-in person's own Zoho mail). Reads are actions, so these hooks keep
   their own loading and error state; nothing here is stored. The open list refreshes every 60 seconds while the tab is visible. */

import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { failure } from "./pipeline";

export type MailFolder = FunctionReturnType<typeof api.crm.mailbox.folders>[number];
export type MailPage = FunctionReturnType<typeof api.crm.mailbox.list>;
export type MailListed = MailPage["messages"][number];
export type MailMessage = FunctionReturnType<typeof api.crm.mailbox.thread>["messages"][number];
export type ReplyAction = "reply" | "replyall" | "forward";

export const MAIL_PAGE = 25;
const REFRESH_MS = 60_000;
const FAILED = "Zoho Mail could not be reached. Try again.";

type Loaded<T> = { key: string; data?: T; error?: string };

/** Runs `run` whenever `key` changes (null: not yet), and again on reload or every `refreshMs` while the page is visible. While a new key
 *  loads, `data` is undefined (a skeleton shows); a refresh of the same key keeps the old data on screen. */
function useLoaded<T>(key: string | null, run: () => Promise<T>, refreshMs?: number) {
  const [state, setState] = useState<Loaded<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    if (key === null) return;
    let live = true;
    runRef.current().then(
      (data) => { if (live) setState({ key, data }); },
      (e: unknown) => { if (live) setState((s) => ({ key, data: s?.key === key ? s.data : undefined, error: failure(e, FAILED) })); },
    );
    return () => {
      live = false;
    };
  }, [key, nonce]);
  useEffect(() => {
    if (!refreshMs || key === null) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") setNonce((n) => n + 1);
    }, refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs, key]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const mine = state && state.key === key ? state : null;
  return { data: mine?.data, error: mine?.error, loading: key !== null && (!mine || (mine.data === undefined && !mine.error)), reload };
}

export function useMailFolders(accountId: string | undefined) {
  const folders = useAction(api.crm.mailbox.folders);
  return useLoaded(`folders:${accountId ?? ""}`, () => folders({ accountId }));
}

export type MailView = "unread" | "all" | "flagged";

/** The mailbox's own addresses, the primary first and then its aliases (one tab each, user 2026-12-23). */
export function useMailAddresses(accountId: string | undefined) {
  const addresses = useAction(api.crm.mailbox.addresses);
  return useLoaded(`addresses:${accountId ?? ""}`, () => addresses({ accountId }));
}

/** One page of a folder, of one of Zoho's views (`view`, D-252), or of Zoho's search when `query` is set. With `alias`, only the mail sent
 *  to that address (an alias tab), searched within when `query` is set. */
export function useMailList(accountId: string | undefined, folderId: string | null, page: number, query: string, view: MailView | null = null, alias: string | null = null) {
  const list = useAction(api.crm.mailbox.list);
  const search = useAction(api.crm.mailbox.search);
  const key = alias
    ? JSON.stringify(["alias", accountId ?? "", alias, query, page])
    : query ? JSON.stringify(["search", accountId ?? "", query, page]) : view ? JSON.stringify(["view", accountId ?? "", view, page]) : folderId ? JSON.stringify(["list", accountId ?? "", folderId, page]) : null;
  return useLoaded<MailPage>(key, () => (alias
    ? (query ? search({ accountId, query, page, alias }) : list({ accountId, folderId: "", page, alias }))
    : query ? search({ accountId, query, page }) : view ? list({ accountId, folderId: "", page, view }) : list({ accountId, folderId: folderId ?? "", page })), REFRESH_MS);
}

export function useMailThread(accountId: string | undefined, open: { folderId: string; messageId: string } | null, showImages: boolean) {
  const thread = useAction(api.crm.mailbox.thread);
  const key = open ? JSON.stringify([accountId ?? "", open.folderId, open.messageId, showImages]) : null;
  return useLoaded(key, () => thread({ accountId, folderId: open?.folderId ?? "", messageId: open?.messageId ?? "", showImages }));
}

export function useMailActions() {
  return {
    send: useAction(api.crm.mailbox.send),
    mark: useAction(api.crm.mailbox.mark),
    move: useAction(api.crm.mailbox.move),
    remove: useAction(api.crm.mailbox.remove),
    attachmentUrl: useAction(api.crm.mailbox.attachmentUrl),
    uploadUrl: useMutation(api.crm.mailbox.uploadUrl),
    registerUpload: useMutation(api.crm.mailbox.registerUpload),
  };
}

/** Uploads one file to a Convex storage address, reporting progress (0 to 1). */
export function uploadWithProgress(url: string, file: File, onProgress: (done: number) => void): Promise<Id<"_storage">> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      try {
        if (xhr.status < 200 || xhr.status >= 300) throw new Error("upload");
        resolve((JSON.parse(xhr.responseText) as { storageId: Id<"_storage"> }).storageId);
      } catch {
        reject(new Error("The file could not be uploaded."));
      }
    };
    xhr.onerror = () => reject(new Error("The file could not be uploaded."));
    xhr.send(file);
  });
}

const ADDRESS = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[a-z]{2,}$/i;
export const isEmailAddress = (s: string) => ADDRESS.test(s.trim());

/** "Re: " or "Fwd: " in front, once. */
export function replySubject(subject: string, action: ReplyAction): string {
  const prefix = action === "forward" ? "Fwd: " : "Re: ";
  const bare = subject.trim();
  return new RegExp(`^${prefix.trim()}\\s`, "i").test(bare) ? bare : `${prefix}${bare}`;
}

/** Who a reply goes to: the sender (or, on your own sent mail, its recipients); reply all adds everyone else but you. */
export function replyRecipients(m: MailMessage, action: ReplyAction, me: string[]): { to: string[]; cc: string[] } {
  if (action === "forward") return { to: [], cc: [] };
  const mine = new Set(me.map((x) => x.toLowerCase()));
  const fromMe = mine.has(m.fromAddress.toLowerCase());
  const to = fromMe ? m.toAddresses : [m.fromAddress];
  if (action === "reply") return { to: to.filter(Boolean), cc: [] };
  const seen = new Set(to.map((x) => x.toLowerCase()));
  const cc = [...m.toAddresses, ...m.ccAddresses].filter((x) => {
    const k = x.toLowerCase();
    if (!k || mine.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { to: to.filter(Boolean), cc };
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
