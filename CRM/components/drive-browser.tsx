"use client";

/* One WorkDrive place, browsed live with the signed-in person's own Zoho login (spec 2026-12-18-zoho-mail-workdrive, section 5): breadcrumbs,
   a fixed-column table (name, modified, by, size), upload by button or drag and drop (several files, progress on each), new folder, rename,
   move to trash, download, image and PDF preview, and Open in WorkDrive. Used by the WorkDrive page (My files, Shared) and, in Task 9, for a
   project's folder: give it `root` and an optional `title` for the first crumb. Page-level tabs stay outside. */

import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import {
  DRIVE_MAX_BYTES, DRIVE_MAX_LABEL, itemIcon, previewKind, useDriveActions, useDriveListing,
  type DriveCrumb, type DriveItem, type DriveRoot,
} from "@/lib/drive";
import { fileSize, uploadWithProgress } from "@/lib/email";
import { quoteDate } from "@/lib/format";
import { failure } from "@/lib/pipeline";
import { useZohoMine } from "@/lib/zoho";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { DriveRowsSkeleton, Sk } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI, type MenuItem } from "./ui-provider";

/* ---------- Is WorkDrive on for this person? ---------- */

/** "loading", "ready", or why WorkDrive cannot show (not connected, needs reconnecting, turned off, not found). */
export function useDriveReady(): "loading" | "ready" | { why: string } {
  const mine = useZohoMine();
  if (mine === undefined) return "loading";
  const a = mine.account;
  if (!a) return { why: "Connect your Zoho account in My Zoho to browse and upload your WorkDrive files from Launchpad." };
  if (a.status !== "connected") return { why: "Zoho no longer accepts your connection. Reconnect in My Zoho to use WorkDrive here." };
  if (!a.driveEnabled) return { why: "WorkDrive is turned off in My Zoho. Turn it on to use it here." };
  if (!a.driveReady) return { why: "WorkDrive was not found for your Zoho account. Connect again in My Zoho." };
  return "ready";
}

/** The calm "Connect Zoho" state (Review Focus 5): no error, a link to My Zoho. */
export function DriveConnect({ why, heading = "Connect Zoho to see your WorkDrive here" }: { why: string; heading?: string }) {
  return (
    <div className="empty-state dr-connect">
      <h2>{heading}</h2>
      <p>{why}</p>
      <Link className="btn primary" href="/settings/calendar">Open My Zoho</Link>
    </div>
  );
}

/* ---------- The browser ---------- */

type Upload = { key: string; name: string; size: number; progress: number; state: "uploading" | "sending" | "waiting" | "done" | "error"; error?: string };
type Clash = { key: string; name: string; size: number; folderId: string; storageId: Id<"_storage"> };
type OverCap = { id: number; names: string[]; webUrl: string };

let overCapIds = 0;

const openTab = (url: string) => window.open(url, "_blank", "noopener,noreferrer");

/** Downloads through a hidden frame that is removed a minute later (the file arrives as an attachment, so the frame never shows anything). */
function startDownload(url: string) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = url;
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 60_000);
}

export function DriveBrowser({ root, title }: { root: DriveRoot; title?: string }) {
  const { toast, dropdown } = useUI();
  const canEdit = useStaff().can("drive", "edit");
  const actions = useDriveActions();
  const [folderId, setFolderId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const list = useDriveListing(root, folderId, page);
  const data = list.data;
  const target = data?.folderId;
  const canAdd = canEdit && !!target;

  const [uploads, setUploads] = useState<Upload[]>([]);
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [overCap, setOverCap] = useState<OverCap[]>([]);
  const [naming, setNaming] = useState<{ mode: "new" } | { mode: "rename"; item: DriveItem } | null>(null);
  const [trashing, setTrashing] = useState<DriveItem | null>(null);
  const [preview, setPreview] = useState<DriveItem | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const reloadRef = useRef(list.reload);
  useEffect(() => {
    reloadRef.current = list.reload;
  });

  const rootLabel = title ?? (root.kind === "shared" ? "Shared" : root.kind === "my" ? "My files" : "Folder");
  const crumbs: DriveCrumb[] = (() => {
    const all = data?.breadcrumbs ?? [];
    if (root.kind !== "folder") return all;
    const at = all.findIndex((c) => c.id === root.folderId);
    return at >= 0 ? all.slice(at + 1) : all.filter((c) => c.id !== root.folderId);
  })();

  const go = (id: string | null) => {
    setFolderId(id);
    setPage(1);
  };
  const patch = (key: string, p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));

  /** The last step of an upload: the file, already in Convex and claimed, goes on to WorkDrive. */
  async function send(key: string, f: { name: string; size: number; folderId: string; storageId: Id<"_storage"> }, mode: "keepBoth" | "cancel") {
    patch(key, { state: "sending", progress: 1 });
    try {
      const r = await actions.upload({ folderId: f.folderId, storageId: f.storageId, name: f.name, size: f.size, mode });
      if (r.ok) {
        patch(key, { state: "done" });
        reloadRef.current();
      } else if (r.reason === "tooLarge") {
        patch(key, { state: "error", error: `Over ${DRIVE_MAX_LABEL}: not uploaded.` });
        const id = ++overCapIds;
        setOverCap((o) => [...o, { id, names: [f.name], webUrl: r.webUrl }]);
      } else {
        patch(key, { state: "waiting" });
        setClashes((c) => [...c, { key, ...f }]);
      }
    } catch (e) {
      patch(key, { state: "error", error: failure(e, "Not uploaded. Try again.") });
    }
  }

  async function uploadOne(file: File, into: string) {
    const key = `${file.name}-${file.size}-${Math.random()}`;
    setUploads((u) => [...u, { key, name: file.name, size: file.size, progress: 0, state: "uploading" }]);
    try {
      const url = await actions.uploadUrl({});
      const storageId = await uploadWithProgress(url, file, (progress) => patch(key, { progress }));
      // Claimed at once: a claim only works within minutes of the upload.
      await actions.registerUpload({ storageId });
      await send(key, { name: file.name, size: file.size, folderId: into, storageId }, "cancel");
    } catch (e) {
      patch(key, { state: "error", error: failure(e, "Not uploaded. Try again.") });
    }
  }

  function addFiles(files: File[]) {
    if (!target || !data || files.length === 0) return;
    // Checked here first so a large file never starts uploading; the server checks again.
    const big = files.filter((f) => f.size > DRIVE_MAX_BYTES);
    if (big.length) {
      const id = ++overCapIds;
      setOverCap((o) => [...o, { id, names: big.map((f) => f.name), webUrl: data.webUrl }]);
    }
    for (const f of files) if (f.size <= DRIVE_MAX_BYTES) void uploadOne(f, target);
  }

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!canAdd || !hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!canAdd || !hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    // A dropped folder arrives as an empty "file": skip those (the file items line up with `files`).
    const entries = Array.from(e.dataTransfer.items).filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.() ?? null);
    const files = Array.from(e.dataTransfer.files);
    const plain = files.filter((_, i) => !entries[i]?.isDirectory);
    if (plain.length < files.length) toast("Folders cannot be dropped here. Make the folder with New folder, or upload it in WorkDrive.");
    addFiles(plain);
  };

  async function download(item: DriveItem) {
    try {
      // A one-use link that lasts 60 seconds: open it now, never keep it. It loads in a hidden frame, so the file downloads and an error reply
      // (an expired link, Zoho refusing) never replaces the page.
      startDownload(await actions.fileLink({ fileId: item.id, inline: false }));
    } catch (e) {
      toast(failure(e, "The file could not be downloaded."));
    }
  }

  const webUrlOf = (item: DriveItem) => item.webUrl || data?.webUrl || "";

  function openItem(item: DriveItem) {
    if (item.kind === "folder") return go(item.id);
    if (previewKind(item)) return setPreview(item);
    const url = webUrlOf(item);
    if (url) openTab(url);
    else void download(item);
  }

  const menu = (item: DriveItem): MenuItem[] => {
    const out: MenuItem[] = [];
    if (item.kind === "folder") out.push({ label: "Open", icon: "arrowupright", onSelect: () => go(item.id) });
    if (previewKind(item)) out.push({ label: "Preview", icon: "eye", onSelect: () => setPreview(item) });
    if (item.kind === "file") out.push({ label: "Download", icon: "export", onSelect: () => void download(item) });
    if (webUrlOf(item)) out.push({ label: "Open in WorkDrive", icon: "newtab", onSelect: () => openTab(webUrlOf(item)) });
    // Rename and trash only inside a folder (not on the Shared list of team folders, which WorkDrive manages).
    if (canAdd) {
      out.push({ divider: true });
      out.push({ label: "Rename", icon: "pencil", onSelect: () => setNaming({ mode: "rename", item }) });
      out.push({ label: "Move to trash", icon: "trash", danger: true, onSelect: () => setTrashing(item) });
    }
    return out;
  };

  const loadingRows = data === undefined && list.loading;

  return (
    <div className={`dr${dragging ? " dragging" : ""}`} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="dr-bar">
        <nav className="dr-crumbs" aria-label="Folder path">
          <ol>
            <li>{folderId === null && root.kind !== "folder" ? <span aria-current="page">{rootLabel}</span> : <button type="button" className="dr-crumb" onClick={() => go(null)}>{rootLabel}</button>}</li>
            {folderId !== null && crumbs.map((c, i) => (
              <li key={c.id}>
                <Icon name="chevright" size={16} />
                {i === crumbs.length - 1 ? <span aria-current="page" title={c.name}>{c.name}</span> : <button type="button" className="dr-crumb" title={c.name} onClick={() => go(c.id)}>{c.name}</button>}
              </li>
            ))}
          </ol>
        </nav>
        <div className="dr-actions">
          {canAdd && <button type="button" className="btn" onClick={() => setNaming({ mode: "new" })}><Icon name="plus" size={18} /> New folder</button>}
          {canAdd && <button type="button" className="btn primary" onClick={() => fileInput.current?.click()}><Icon name="upload" size={18} /> Upload</button>}
          {data?.webUrl && <button type="button" className="btn" onClick={() => openTab(data.webUrl)}><Icon name="newtab" size={18} /> Open in WorkDrive</button>}
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </div>
      </div>

      {uploads.length > 0 && (
        <div className="dr-uploads" aria-live="polite">
          {uploads.map((u) => (
            <div key={u.key} className={`dr-upload${u.state === "error" ? " bad" : ""}`}>
              <Icon name={u.state === "done" ? "checkcircle" : "file"} size={18} />
              <span className="dr-upload-name" title={u.name}>{u.name}</span>
              <small>
                {u.state === "error" ? u.error
                  : u.state === "done" ? `Uploaded, ${fileSize(u.size)}`
                  : u.state === "waiting" ? "Name already taken"
                  : u.state === "sending" ? "Sending to WorkDrive…"
                  : `${Math.round(u.progress * 100)}%`}
              </small>
              {(u.state === "uploading" || u.state === "sending") && <span className="dr-progress" aria-hidden="true"><span className={u.state === "sending" ? "busy" : undefined} style={{ transform: `scaleX(${u.progress})` }} /></span>}
              {(u.state === "done" || u.state === "error") && (
                <button type="button" className="icon-btn" aria-label={`Clear ${u.name}`} onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}><Icon name="x" size={16} /></button>
              )}
            </div>
          ))}
        </div>
      )}

      {list.error && (
        <p className="dr-warn" role="alert">
          {list.error} <button type="button" className="linkbtn" onClick={list.reload}>Try again</button>
        </p>
      )}

      {loadingRows ? (
        <DriveRowsSkeleton />
      ) : data ? (
        <div className="table-wrap dr-wrap">
          <table className="table single dr-table">
            <DriveCols />
            <thead><tr><th>Name</th><th>Modified</th><th>By</th><th className="num">Size</th></tr></thead>
            <tbody>
              {data.items.length ? data.items.map((item) => (
                <tr key={item.id} className="click" onClick={() => openItem(item)}>
                  <td>
                    <div className="dr-name">
                      <span className={`dr-icon${item.kind === "folder" ? " folder" : ""}`}><Icon name={itemIcon(item)} size={20} /></span>
                      <button type="button" className="dr-name-btn" title={item.name}>{item.name}</button>
                      <button
                        type="button"
                        className="btn icon dr-more"
                        aria-label={`Actions for ${item.name}`}
                        aria-haspopup="menu"
                        onClick={(e) => { e.stopPropagation(); dropdown(e.currentTarget, menu(item), { alignRight: true }); }}
                      >
                        <Icon name="more" size={18} />
                      </button>
                    </div>
                  </td>
                  <td data-label="Modified">{item.modifiedAt ? quoteDate(item.modifiedAt) : ""}</td>
                  <td data-label="By" title={item.modifiedBy}>{item.modifiedBy}</td>
                  <td className="num" data-label="Size">{item.kind === "folder" ? "" : fileSize(item.size)}</td>
                </tr>
              )) : (
                <tr><td colSpan={4}><div className="empty" style={{ margin: "20px 0" }}>{canAdd ? "This folder is empty. Drop files here or use Upload." : root.kind === "shared" && folderId === null ? "You are not in any team folders yet." : "This folder is empty."}</div></td></tr>
              )}
            </tbody>
          </table>
          {canAdd && <div className="dr-drop" aria-hidden="true"><Icon name="upload" size={28} /><span>Drop files to upload them here</span></div>}
        </div>
      ) : null}

      {data && (page > 1 || data.hasMore) && (
        <div className="pager dr-pager">
          <span className="left">Page {page}</span>
          <span className="pages">
            <button type="button" className="pg" disabled={page === 1 || list.loading} onClick={() => setPage(page - 1)}><Icon name="chevleft" size={18} /> Previous</button>
            <button type="button" className="pg" disabled={!data.hasMore || list.loading} onClick={() => setPage(page + 1)}>Next <Icon name="chevright" size={18} /></button>
          </span>
        </div>
      )}

      {overCap[0] && <OverCapDialog key={overCap[0].id} entry={overCap[0]} onClose={() => setOverCap((o) => o.slice(1))} />}
      {!overCap[0] && clashes[0] && (
        <ClashDialog
          key={clashes[0].key}
          name={clashes[0].name}
          onKeepBoth={() => { const c = clashes[0]; void send(c.key, c, "keepBoth"); }}
          onCancel={() => { const k = clashes[0].key; setUploads((x) => x.filter((y) => y.key !== k)); }}
          onClose={() => setClashes((c) => c.slice(1))}
        />
      )}
      {naming && target && (
        <NameDialog
          title={naming.mode === "new" ? "New folder" : "Rename"}
          label={naming.mode === "new" ? "Folder name" : "Name"}
          initial={naming.mode === "rename" ? naming.item.name : ""}
          submit={naming.mode === "new" ? "Create folder" : "Save"}
          onSave={async (name) => {
            if (naming.mode === "new") {
              await actions.newFolder({ folderId: target, name });
              toast(`Folder ${name} created.`);
            } else {
              await actions.rename({ id: naming.item.id, name });
              toast(`Renamed to ${name}.`);
            }
            list.reload();
          }}
          onClose={() => setNaming(null)}
        />
      )}
      {trashing && (
        <ConfirmDelete
          title="Move to trash"
          note={`${trashing.name} moves to WorkDrive's Trash, where it can be restored.`}
          confirmLabel="Move to trash"
          doneMessage={`${trashing.name} moved to WorkDrive's Trash.`}
          failMessage="That could not be moved to the trash."
          action={async () => {
            await actions.trash({ ids: [trashing.id] });
            list.reload();
          }}
          onClose={() => setTrashing(null)}
        />
      )}
      {preview && (
        <PreviewDialog
          item={preview}
          webUrl={webUrlOf(preview)}
          link={() => actions.fileLink({ fileId: preview.id, inline: true })}
          onDownload={() => void download(preview)}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

/** Name 50%, modified 18%, by 18%, size 14%: the same in the skeleton. */
export function DriveCols() {
  return <colgroup><col style={{ width: "50%" }} /><col style={{ width: "18%" }} /><col style={{ width: "18%" }} /><col style={{ width: "14%" }} /></colgroup>;
}

/* ---------- Dialogs ---------- */

function OverCapDialog({ entry, onClose }: { entry: OverCap; onClose: () => void }) {
  return (
    <PipelineModal title="Too large to upload here" onClose={onClose}>
      {(close) => (
        <div>
          <p className="modal-lead">
            {entry.names.length === 1
              ? `This file is larger than ${DRIVE_MAX_LABEL}. Upload it in WorkDrive instead.`
              : `These files are larger than ${DRIVE_MAX_LABEL}. Upload them in WorkDrive instead.`}
          </p>
          <ul className="dr-names">{entry.names.map((n, i) => <li key={`${n}-${i}`} title={n}>{n}</li>)}</ul>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button type="button" className="btn primary" onClick={() => { openTab(entry.webUrl); close(); }}><Icon name="newtab" size={18} /> Upload in WorkDrive</button>
          </div>
        </div>
      )}
    </PipelineModal>
  );
}

function ClashDialog({ name, onKeepBoth, onCancel, onClose }: { name: string; onKeepBoth: () => void; onCancel: () => void; onClose: () => void }) {
  // Closing any way but Keep both cancels this upload.
  const chose = useRef(false);
  return (
    <PipelineModal title="A file with this name is already here" onClose={() => { if (!chose.current) onCancel(); onClose(); }}>
      {(close) => (
        <div>
          <p className="modal-lead">{`"${name}" is already in this folder. Keep both files (the new one gets a number after its name), or cancel this upload.`}</p>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button type="button" className="btn primary" onClick={() => { chose.current = true; onKeepBoth(); close(); }}>Keep both</button>
          </div>
        </div>
      )}
    </PipelineModal>
  );
}

function NameDialog({ title, label, initial, submit, onSave, onClose }: {
  title: string; label: string; initial: string; submit: string; onSave: (name: string) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    // Select the name without its extension, as file managers do.
    const dot = initial.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  return (
    <PipelineModal title={title} onClose={onClose} busy={busy}>
      {(close) => (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const clean = name.trim();
            if (!clean) {
              setBad(true);
              input.current?.focus();
              return;
            }
            if (clean === initial) return close();
            setBusy(true);
            setError("");
            try {
              await onSave(clean);
              close();
            } catch (err) {
              setError(failure(err, "That could not be saved. Try again."));
              setBusy(false);
            }
          }}
        >
          <div className={`field dr-field${bad ? " bad" : ""}`}>
            <label htmlFor="dr-name">{label}</label>
            <input id="dr-name" ref={input} maxLength={200} aria-invalid={bad} value={name} onChange={(e) => { setName(e.target.value); setBad(false); }} />
            <span className="err">Enter a name.</span>
          </div>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn plain" onClick={close} disabled={busy}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : submit}</button>
          </div>
        </form>
      )}
    </PipelineModal>
  );
}

function PreviewDialog({ item, webUrl, link, onDownload, onClose }: {
  item: DriveItem; webUrl: string; link: () => Promise<string>; onDownload: () => void; onClose: () => void;
}) {
  const kind = previewKind(item);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(false);
  const linkRef = useRef(link);
  useEffect(() => {
    let live = true;
    // One link per opening: it is good for one use within 60 seconds.
    linkRef.current().then((u) => { if (live) setUrl(u); }, (e: unknown) => { if (live) setError(failure(e, "The preview could not be loaded.")); });
    return () => {
      live = false;
    };
  }, []);
  return (
    <PipelineModal title={item.name} onClose={onClose}>
      {(close) => (
        <div className="dr-preview">
          <div className={`dr-preview-body${kind === "pdf" ? " pdf" : ""}`}>
            {error ? (
              <p className="dr-warn" role="alert">{error}</p>
            ) : (
              <>
                {!shown && <Sk w="100%" h="100%" r={8} style={{ position: "absolute", inset: 0 }} />}
                {url && kind === "image" && (
                  // eslint-disable-next-line @next/next/no-img-element -- a one-use link from Convex, not an optimisable asset
                  <img src={url} alt={item.name} className={shown ? "on" : undefined} onLoad={() => setShown(true)} onError={() => setError("The preview could not be loaded.")} />
                )}
                {url && kind === "pdf" && <iframe src={url} title={item.name} className={shown ? "on" : undefined} onLoad={() => setShown(true)} />}
              </>
            )}
          </div>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close}>Close</button>
            <button type="button" className="btn" onClick={onDownload}><Icon name="export" size={18} /> Download</button>
            {webUrl && <button type="button" className="btn primary" onClick={() => openTab(webUrl)}><Icon name="newtab" size={18} /> Open in WorkDrive</button>}
          </div>
        </div>
      )}
    </PipelineModal>
  );
}
