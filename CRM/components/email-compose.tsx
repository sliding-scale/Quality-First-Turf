"use client";

/* The compose panel (spec 2026-12-18-zoho-mail-workdrive, section 2): To, Cc and Bcc as address chips with client suggestions, Subject, a small
   rich-text body and attachments with progress. Sends from the person's own mailbox through api.crm.mailbox.send, which sanitizes the body again
   before it goes to Zoho. Used by the Email tab (new, reply, reply all, forward) and by a client's Communication tab (prefilled To, onSent). */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { addressesOnClient } from "@/convex/crm/lib/zohoMail";
import { useWorkspace } from "@/lib/clients";
import { fileSize, isEmailAddress, uploadWithProgress, useMailActions, type ReplyAction } from "@/lib/email";
import { failure } from "@/lib/pipeline";
import { useClientSearch } from "@/lib/quotes";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

export type ComposeStart = {
  to?: string[];
  cc?: string[];
  subject?: string;
  /** Already sanitized HTML (a quoted message), placed under an empty first line. */
  html?: string;
  replyTo?: { messageId: string; folderId: string; action: ReplyAction };
};

const MAX_FILES = 10;
const MAX_FILE_BYTES = 20 * 1024 * 1024; // Zoho Mail's attachment limit for a normal send
const TITLE: Record<ReplyAction | "new", string> = { new: "New email", reply: "Reply", replyall: "Reply all", forward: "Forward" };

type Upload = { key: string; name: string; size: number; progress: number; storageId?: Id<"_storage">; error?: string };
type Which = "to" | "cc" | "bcc";

const splitAddresses = (raw: string) => raw.split(/[\s,;]+/).map((x) => x.trim().replace(/^<|>$/g, "")).filter(Boolean);

/** `sendAs`: one of the mailbox's aliases to send from (an alias tab on Messages > Email); `from` is then that address too. */
export function EmailCompose({ accountId, from, sendAs, start = {}, onClose, onSent }: { accountId?: string; from?: string; sendAs?: string; start?: ComposeStart; onClose: () => void; onSent?: () => void }) {
  const { toast } = useUI();
  const actions = useMailActions();
  const [lists, setLists] = useState<Record<Which, string[]>>({ to: start.to ?? [], cc: start.cc ?? [], bcc: [] });
  const [texts, setTexts] = useState<Record<Which, string>>({ to: "", cc: "", bcc: "" });
  const [showCc, setShowCc] = useState((start.cc?.length ?? 0) > 0);
  const [subject, setSubject] = useState(start.subject ?? "");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const initialHtml = start.html;

  useEffect(() => {
    if (editor.current) editor.current.innerHTML = initialHtml ? `<p><br></p>${initialHtml}` : "";
  }, [initialHtml]);

  const all = (w: Which) => [...lists[w], ...splitAddresses(texts[w])];
  const problems = (): Partial<Record<Which, string>> => {
    const out: Partial<Record<Which, string>> = {};
    for (const w of ["to", "cc", "bcc"] as const) {
      const bad = all(w).find((x) => !isEmailAddress(x));
      if (bad) out[w] = `"${bad}" is not an email address.`;
    }
    if (!out.to && all("to").length === 0) out.to = "Add at least one recipient.";
    return out;
  };
  const errs = tried ? problems() : {};

  async function addFiles(files: FileList | null) {
    if (!files) return;
    const picked = [...files];
    if (uploads.length + picked.length > MAX_FILES) {
      toast(`Attach at most ${MAX_FILES} files.`);
      return;
    }
    for (const file of picked) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      if (file.size > MAX_FILE_BYTES) {
        setUploads((u) => [...u, { key, name: file.name, size: file.size, progress: 0, error: "Over 20 MB: too large to attach." }]);
        continue;
      }
      setUploads((u) => [...u, { key, name: file.name, size: file.size, progress: 0 }]);
      const patch = (p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));
      void (async () => {
        try {
          const url = await actions.uploadUrl({});
          const storageId = await uploadWithProgress(url, file, (progress) => patch({ progress }));
          await actions.registerUpload({ storageId });
          patch({ storageId, progress: 1 });
        } catch (e) {
          patch({ error: failure(e, "Not uploaded. Remove it and try again.") });
        }
      })();
    }
  }

  async function submit(close: () => void) {
    setTried(true);
    const found = problems();
    const first = (["to", "cc", "bcc"] as const).find((w) => found[w]);
    if (first) {
      if (first !== "to") setShowCc(true);
      setTimeout(() => document.getElementById(`em-${first}`)?.focus(), 0);
      return;
    }
    if (uploads.some((u) => !u.storageId && !u.error)) return setError("Wait for the files to finish uploading.");
    if (uploads.some((u) => u.error)) return setError("Remove the files that could not be attached.");
    setError("");
    setBusy(true);
    try {
      await actions.send({
        ...(accountId ? { accountId } : {}),
        to: all("to"),
        cc: all("cc"),
        bcc: all("bcc"),
        subject: subject.trim(),
        html: editor.current?.innerHTML ?? "",
        attachmentStorageIds: uploads.map((u) => u.storageId!),
        attachmentNames: uploads.map((u) => u.name),
        ...(start.replyTo ? { replyTo: start.replyTo } : {}),
        ...(sendAs ? { fromAddress: sendAs } : {}),
      });
      toast("Email sent.");
      onSent?.();
      close();
    } catch (e) {
      setError(failure(e, "The email could not be sent. Try again."));
      setBusy(false);
    }
  }

  const format = (command: string) => {
    document.execCommand(command);
    editor.current?.focus();
  };

  // The Link tool: an inline field in the panel. The selection is kept while the person types the address, and put back to make the link.
  const [link, setLink] = useState<{ url: string; tried: boolean } | null>(null);
  const savedRange = useRef<Range | null>(null);
  const linkBad = link?.tried && !/^(https?:\/\/\S+\.\S+|mailto:\S+@\S+)$/i.test(link.url.trim());
  const openLink = () => {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    savedRange.current = range && editor.current?.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
    setLink({ url: "https://", tried: false });
    setTimeout(() => document.getElementById("em-link")?.focus(), 0);
  };
  const addLink = () => {
    if (!link) return;
    const url = link.url.trim();
    if (!/^(https?:\/\/\S+\.\S+|mailto:\S+@\S+)$/i.test(url)) {
      setLink({ url: link.url, tried: true });
      document.getElementById("em-link")?.focus();
      return;
    }
    const box = editor.current;
    if (!box) return;
    box.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      if (savedRange.current) sel.addRange(savedRange.current);
      else {
        const end = document.createRange();
        end.selectNodeContents(box);
        end.collapse(false);
        sel.addRange(end);
      }
    }
    if (savedRange.current && !savedRange.current.collapsed) document.execCommand("createLink", false, url);
    else {
      const safe = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      document.execCommand("insertHTML", false, `<a href="${safe}">${safe}</a>`);
    }
    setLink(null);
  };

  const field = (w: Which, label: string, autoFocus?: boolean) => (
    <AddressField
      key={w}
      id={`em-${w}`}
      label={label}
      values={lists[w]}
      text={texts[w]}
      error={errs[w]}
      autoFocus={autoFocus}
      onValues={(v) => setLists((l) => ({ ...l, [w]: v }))}
      onText={(t) => setTexts((x) => ({ ...x, [w]: t }))}
    />
  );

  return (
    <PipelineModal title={TITLE[start.replyTo?.action ?? "new"]} onClose={onClose} busy={busy}>
      {(close) => (
        <form className="em-compose" noValidate onSubmit={(e) => { e.preventDefault(); void submit(close); }}>
          {from && <p className="em-from">From {from}</p>}
          {field("to", "To", (start.to?.length ?? 0) === 0)}
          {showCc ? (
            <>
              {field("cc", "Cc")}
              {field("bcc", "Bcc")}
            </>
          ) : (
            <button type="button" className="linkbtn em-cc-toggle" onClick={() => setShowCc(true)}>Add Cc or Bcc</button>
          )}
          <div className="field">
            <label htmlFor="em-subject">Subject</label>
            <input id="em-subject" value={subject} maxLength={500} onChange={(e) => setSubject(e.target.value)} autoFocus={(start.to?.length ?? 0) > 0 && !start.replyTo} />
          </div>
          <div className="field">
            <span className="em-label" id="em-body-label">Message</span>
            <div className="em-editor-box">
              <div className="em-tools" role="toolbar" aria-label="Formatting">
                <button type="button" className="em-tool" aria-label="Bold" title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => format("bold")}><b>B</b></button>
                <button type="button" className="em-tool" aria-label="Italic" title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => format("italic")}><i>I</i></button>
                <button type="button" className="em-tool" aria-label="Bulleted list" title="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => format("insertUnorderedList")}>• List</button>
                <button type="button" className={`em-tool${link ? " on" : ""}`} aria-label="Link" title="Link" aria-expanded={link !== null} onMouseDown={(e) => e.preventDefault()} onClick={() => (link ? setLink(null) : openLink())}>Link</button>
              </div>
              {link && (
                <div className={`field em-link${linkBad ? " bad" : ""}`}>
                  <label htmlFor="em-link">Link address</label>
                  <div className="em-link-row">
                    <input
                      id="em-link"
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      value={link.url}
                      aria-invalid={linkBad ? true : undefined}
                      aria-describedby={linkBad ? "em-link-err" : undefined}
                      onChange={(e) => setLink({ ...link, url: e.target.value.replace(/\s/g, "") })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); addLink(); }
                        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setLink(null); }
                      }}
                    />
                    <button type="button" className="btn small primary" onClick={addLink}>Add</button>
                    <button type="button" className="btn small" onClick={() => setLink(null)}>Cancel</button>
                  </div>
                  <span className="err" id="em-link-err">Use an address that starts with https://, http:// or mailto:.</span>
                </div>
              )}
              <div ref={editor} className="em-editor em-body" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="em-body-label" tabIndex={0} />
            </div>
          </div>
          <div className="em-files">
            {uploads.map((u) => (
              <div key={u.key} className={`em-file${u.error ? " bad" : ""}`}>
                <Icon name="file" size={18} />
                <span className="em-file-name" title={u.name}>{u.name}</span>
                <small>{u.error ?? (u.storageId ? fileSize(u.size) : `${Math.round(u.progress * 100)}%`)}</small>
                {!u.storageId && !u.error && <span className="em-progress" aria-hidden="true"><span style={{ transform: `scaleX(${u.progress})` }} /></span>}
                <button type="button" className="icon-btn" aria-label={`Remove ${u.name}`} onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}><Icon name="x" size={16} /></button>
              </div>
            ))}
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
            <button type="button" className="btn small" onClick={() => fileInput.current?.click()} disabled={busy}><Icon name="upload" size={16} /> Attach files</button>
          </div>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
          </div>
        </form>
      )}
    </PipelineModal>
  );
}

/** Address chips: Enter, comma, semicolon, space or leaving the box turns the typed text into a chip. Clients and their contacts are
 *  suggested by name for people who can see clients. */
function AddressField({ id, label, values, text, error, autoFocus, onValues, onText }: {
  id: string; label: string; values: string[]; text: string; error?: string; autoFocus?: boolean; onValues: (v: string[]) => void; onText: (t: string) => void;
}) {
  const staff = useStaff();
  const workspace = useWorkspace();
  const [focused, setFocused] = useState(false);
  const q = text.trim();
  const found = useClientSearch(workspace.state === "ready" ? workspace.business._id : null, q, staff.can("clients") && q.length >= 2);
  const suggestions = useMemo(() => {
    const have = new Set(values.map((x) => x.toLowerCase()));
    return (found?.rows ?? []).flatMap((c) => addressesOnClient(c).filter((a) => !have.has(a)).map((address) => ({ name: c.name, address }))).slice(0, 8);
  }, [found, values]);

  const commit = (raw: string) => {
    const add = splitAddresses(raw).filter((x) => !values.some((v) => v.toLowerCase() === x.toLowerCase()));
    if (add.length) onValues([...values, ...add]);
    onText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "Enter" || e.key === "," || e.key === ";") && text.trim()) {
      e.preventDefault();
      commit(text);
    } else if (e.key === "Backspace" && !text && values.length) {
      onValues(values.slice(0, -1));
    }
  };

  return (
    <div className={`field em-addr${error ? " bad" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <div className="em-chips" onClick={() => document.getElementById(id)?.focus()}>
        {values.map((v) => (
          <span key={v} className={`em-chip${isEmailAddress(v) ? "" : " bad"}`}>
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={(e) => { e.stopPropagation(); onValues(values.filter((x) => x !== v)); }}><Icon name="x" size={14} /></button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          inputMode="email"
          autoComplete="off"
          value={text}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => {
            const v = e.target.value.replace(/^\s+/, "");
            if (/[\s,;]$/.test(v) && v.trim()) commit(v);
            else onText(v);
          }}
          onKeyDown={onKey}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (text.trim()) commit(text);
          }}
        />
      </div>
      {focused && suggestions.length > 0 && (
        <div className="sc-results em-suggest" role="listbox" aria-label="Suggested addresses">
          {suggestions.map((s) => (
            <button
              key={s.address}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => {
                e.preventDefault();
                onValues([...values, s.address]);
                onText("");
              }}
            >
              <b>{s.name}</b> <span>{s.address}</span>
            </button>
          ))}
        </div>
      )}
      <span className="err" id={`${id}-err`}>{error}</span>
    </div>
  );
}
