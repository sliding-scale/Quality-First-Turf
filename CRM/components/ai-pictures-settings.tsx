"use client";

/* Settings → AI pictures (D-221): the model and daily limit for the AI grass pictures, the list of grasses with the look each is
   described by and its photo, and the full prompt text sent with every picture. Anyone in the business can look; the Settings permission
   changes. The starter grasses are added once, the first time someone who can change them opens this. */

import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_MODEL, MAX_DAILY_LIMIT, MAX_LOOK, MAX_NAME, MODELS, PROMPT_TEMPLATE, checkGrass, checkSettings, type AiModel } from "@/convex/crm/lib/aiPictureRules";
import { useWorkspace } from "@/lib/clients";
import { clock, failure } from "@/lib/pipeline";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { AiPicturesSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

type Row = { _id: Id<"grassPrompts">; name: string; look: string; active: boolean; photoUrl: string | null };

const MODEL_LABEL: Record<AiModel, string> = {
  "gemini-3.1-flash-image": "Fast (about 4 to 7 cents a picture)",
  "gemini-3-pro-image": "Higher quality (about 13 cents a picture)",
};

export function AiPicturesSettings() {
  const staff = useStaff();
  const ws = useWorkspace();
  const businessId = ws.state === "ready" ? ws.business._id : undefined;
  const rows = useQuery(api.crm.aiPrompts.list, businessId ? { businessId } : "skip");
  const [now] = useState(() => clock());
  const settings = useQuery(api.crm.aiPrompts.settings, businessId ? { businessId, now } : "skip");
  const seed = useMutation(api.crm.aiPrompts.ensureStarter);
  const remove = useMutation(api.crm.aiPrompts.remove);
  const canEdit = staff.can("settings", "edit");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const seeding = useRef(false);
  const [seedDone, setSeedDone] = useState(false);

  // The starter grasses are added once; the server does nothing when they were already added (even if they were all deleted since).
  useEffect(() => {
    if (!businessId || rows === undefined || rows.length > 0 || !canEdit || seeding.current) return;
    seeding.current = true;
    void seed({ businessId, now: clock() }).catch(() => { seeding.current = false; }).finally(() => setSeedDone(true));
  }, [businessId, rows, canEdit, seed]);

  if (ws.state === "loading" || !businessId || rows === undefined || settings === undefined) return <AiPicturesSkeleton />;
  const list = rows as Row[];

  return (
    <div className="fade-in spi">
      <div className="page-head">
        <h1>AI pictures</h1>
        {canEdit && <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add grass</button>}
      </div>
      <p className="muted spi-note">Staff can make a picture of a customer&apos;s yard with a grass laid on it. Each picture costs a little, so set the model and a daily limit below. Each grass is described by its look, which goes into the prompt with its photo.</p>
      {!canEdit && <p className="muted">Your role can look at these settings but not change them.</p>}

      <SettingsCard key={`${settings.model}|${settings.dailyLimit}`} businessId={businessId} model={settings.model as AiModel} dailyLimit={settings.dailyLimit} usedToday={settings.usedToday} canEdit={canEdit} />

      <h2 className="aip-h">Grass prompts</h2>
      {list.length === 0 ? (
        <div className="card spi-empty">{canEdit && !seedDone ? "Adding the starter grasses…" : "No grasses yet."}</div>
      ) : (
        <div className="table-wrap">
          <table className="table stack spi-table aip-table">
            <colgroup><col style={{ width: 64 }} /><col style={{ width: "30%" }} /><col style={{ width: "50%" }} /><col style={{ width: "10%" }} /><col style={{ width: 56 }} /></colgroup>
            <thead><tr><th>Photo</th><th>Grass</th><th>Look</th><th>Active</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r._id} className="click" onClick={() => setEditing(r)}>
                  <td className="aip-ph">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {r.photoUrl ? <img className="aip-thumb" src={r.photoUrl} alt="" /> : <span className="aip-thumb-none" />}
                  </td>
                  <td className="wide">
                    <button type="button" className="spi-name" onClick={(e) => { e.stopPropagation(); setEditing(r); }}><b>{r.name}</b></button>
                    {!r.active && <div className="muted">Inactive</div>}
                  </td>
                  <td data-label="Look">{r.look || <span className="muted">—</span>}</td>
                  <td data-label="Active">{r.active ? "Yes" : <span className="muted">No</span>}</td>
                  <td className="spi-act">
                    {canEdit && (
                      <button type="button" className="icon-btn spi-del" aria-label={`Remove ${r.name}`} title="Remove" onClick={(e) => { e.stopPropagation(); setDeleting(r); }}>
                        <Icon name="trash" size={18} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="aip-h">Prompt</h2>
      <p className="muted spi-note">This is sent with every picture. <code>{"{grass}"}</code> is the grass name and <code>{"{look}"}</code> is its look from the list above. It cannot be changed here.</p>
      <textarea className="aip-template" readOnly aria-label="Prompt template" value={PROMPT_TEMPLATE} rows={7} />

      {editing && <GrassForm businessId={businessId} row={editing === "new" ? null : editing} canEdit={canEdit} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDelete
          title="Remove this grass?"
          note={`“${deleting.name}” is removed from the list. Pictures already made stay as they are. This cannot be undone.`}
          doneMessage="Grass removed."
          action={() => remove({ id: deleting._id })}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function SettingsCard({ businessId, model, dailyLimit, usedToday, canEdit }: { businessId: Id<"businesses">; model: AiModel; dailyLimit: number; usedToday: number; canEdit: boolean }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.aiPrompts.saveSettings);
  const [m, setM] = useState<AiModel>(MODELS.includes(model) ? model : DEFAULT_MODEL);
  const [limit, setLimit] = useState(String(dailyLimit));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const limitNum = Number(limit);
  const badLimit = tried && (limit === "" || checkSettings({ model: m, dailyLimit: limitNum }) !== null);
  const changed = m !== model || limit !== String(dailyLimit);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (limit === "" || checkSettings({ model: m, dailyLimit: limitNum })) { document.getElementById("aip-limit")?.focus(); return; }
    setBusy(true);
    setError("");
    try {
      await save({ businessId, model: m, dailyLimit: limitNum });
      toast("AI picture settings saved.");
      setTried(false);
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
    }
    setBusy(false);
  }

  return (
    <form className="card aip-card" onSubmit={(e) => void submit(e)} noValidate>
      <h2>Model and limit</h2>
      <fieldset className="cat-fields" disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="aip-row">
          <div className="field">
            <label htmlFor="aip-model">Model</label>
            <select id="aip-model" value={m} onChange={(e) => setM(e.target.value as AiModel)}>
              {MODELS.map((k) => <option key={k} value={k}>{MODEL_LABEL[k]}</option>)}
            </select>
          </div>
          <div className={`field${badLimit ? " bad" : ""}`}>
            <label htmlFor="aip-limit">Daily limit</label>
            <input id="aip-limit" inputMode="numeric" aria-invalid={badLimit} aria-describedby="aip-used" value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, "").slice(0, 3))} />
            <span className="err">A whole number from 0 to {MAX_DAILY_LIMIT}.</span>
            <span id="aip-used" className="aip-used">Used today: {usedToday} of {dailyLimit}. 0 switches pictures off.</span>
          </div>
        </div>
      </fieldset>
      {error && <p className="modal-error" role="alert">{error}</p>}
      {canEdit && (
        <div className="cat-actions">
          <button type="submit" className="btn primary" disabled={busy || !changed}>{busy ? "Saving…" : "Save"}</button>
        </div>
      )}
    </form>
  );
}

function GrassForm({ businessId, row, canEdit, onClose }: { businessId: Id<"businesses">; row: Row | null; canEdit: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.aiPrompts.save);
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const registerPhoto = useMutation(api.crm.aiPrompts.registerGrassPhoto);
  const [name, setName] = useState(row?.name ?? "");
  const [look, setLook] = useState(row?.look ?? "");
  const [active, setActive] = useState(row?.active ?? true);
  const [photo, setPhoto] = useState<File | null>(null);
  const [dropPhoto, setDropPhoto] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const shownPhoto = preview ?? (dropPhoto ? null : row?.photoUrl ?? null);

  const badName = tried && !name.trim();
  const problem = checkGrass({ name, look });

  function pickPhoto(list: FileList | null) {
    const f = list?.[0];
    if (picker.current) picker.current.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) { setError("The photo must be an image."); return; }
    if (f.size > 10 * 1024 * 1024) { setError("The photo can be at most 10 MB."); return; }
    setError("");
    setPhoto(f);
    setDropPhoto(false);
  }

  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    setTried(true);
    if (problem || !name.trim()) {
      document.getElementById(!name.trim() ? "aip-name" : "aip-look")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      let photoId: Id<"_storage"> | undefined;
      if (photo) {
        const url = await makeUrl({});
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": photo.type || "application/octet-stream" }, body: photo });
        if (!res.ok) throw new Error("The photo could not be uploaded.");
        photoId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
        // Registered first: save takes only a photo this person uploaded here.
        await registerPhoto({ businessId, storageId: photoId });
      }
      await save({
        businessId, ...(row ? { id: row._id } : {}), name, look, active,
        ...(photoId ? { photoId } : {}), ...(row && dropPhoto && !photoId ? { removePhoto: true } : {}),
      });
      toast(row ? "Grass saved." : "Grass added.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <PipelineModal title={row ? (canEdit ? "Edit grass" : "Grass") : "Add grass"} onClose={onClose} busy={busy} className="au-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate>
          <fieldset className="cat-fields" style={{ marginTop: 8 }} disabled={!canEdit}>
            <div className={`field${badName ? " bad" : ""}`}>
              <label htmlFor="aip-name">Name</label>
              <input id="aip-name" aria-invalid={badName} maxLength={MAX_NAME} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <span className="err">Give the grass a name.</span>
            </div>
            <div className="field">
              <label htmlFor="aip-look">Look</label>
              <textarea id="aip-look" rows={3} maxLength={MAX_LOOK} placeholder="bright green, medium-length soft blades" value={look} onChange={(e) => setLook(e.target.value)} />
              <span className="muted">Goes into the prompt after the name. {look.length} of {MAX_LOOK}.</span>
            </div>
            <div className="field">
              <label>Photo</label>
              <div className="spi-photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {shownPhoto ? <img src={shownPhoto} alt="" /> : <span className="muted">No photo</span>}
                {canEdit && (
                  <div className="cat-actions" style={{ marginTop: 0 }}>
                    <button type="button" className="btn" disabled={busy} onClick={() => picker.current?.click()}><Icon name="upload" size={18} /> {shownPhoto ? "Replace" : "Upload"}</button>
                    {shownPhoto && <button type="button" className="btn" disabled={busy} onClick={() => { setPhoto(null); setDropPhoto(true); }}>Remove photo</button>}
                  </div>
                )}
                <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files)} />
              </div>
            </div>
            <div className="cat-switch">
              <span id="aip-active-l"><b>Active</b><br /><span className="muted">Off hides this grass from the picture maker.</span></span>
              <label className="sc-switch">
                <input type="checkbox" role="switch" aria-labelledby="aip-active-l" checked={active} onChange={(e) => setActive(e.target.checked)} />
                <span className="track" aria-hidden="true" />
              </label>
            </div>
          </fieldset>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close} disabled={busy}>{canEdit ? "Cancel" : "Close"}</button>
            {canEdit && <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>}
          </div>
        </form>
      )}
    </PipelineModal>
  );
}
