"use client";

/* Settings → Site plan items (D-220): the list of plants, lights and features a business places on its site plans. The plan editor's panel
   reads it; inactive rows leave the panel but stay on the plans that use them. Anyone in the business can look at the list; the Settings
   permission changes it. The starter items (from the client's PDF) are added once, the first time someone who can change them opens this. */

import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ASSET_KINDS, ASSET_SYMBOLS, MAX_BOTANICAL, MAX_NAME, MAX_SIZE, MAX_SPREAD, MIN_SPREAD, SYMBOL_COLOR_KEYS, checkAsset, type AssetKind } from "@/convex/crm/lib/sitePlanAssetStarter";
import { useWorkspace } from "@/lib/clients";
import { clock, failure } from "@/lib/pipeline";
import { byTypeOrder } from "@/lib/site-plan-groups";
import { symbolColor } from "@/lib/site-plan-symbol-colors";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { SitePlanItemsSkeleton } from "./skeletons";
import { SymbolIcon } from "./site-plan-symbols";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

type Row = {
  _id: Id<"sitePlanAssets">; name: string; botanical?: string; size: string; kind: AssetKind; symbol: string; color: string; spread: number;
  active: boolean; photoUrl: string | null;
};

const KIND_LABEL: Record<AssetKind, string> = {
  shrub: "Shrub", tree: "Tree", palm: "Palm", groundcover: "Groundcover", "path light": "Path light", "bullet light": "Bullet light",
  "well light": "Well light", transformer: "Transformer", feature: "Feature",
};
const COLOR_LABEL: Record<string, string> = {
  green: "Green", darkGreen: "Dark green", lightGreen: "Light green", teal: "Teal", greyGreen: "Grey green", red: "Red", deepRed: "Deep red",
  redOrange: "Red orange", purple: "Purple", yellow: "Yellow", blue: "Blue", magenta: "Magenta", grey: "Grey",
};
const SYMBOL_LABEL: Record<string, string> = {
  round: "Round shrub", spiky: "Spiky", flowering: "Flowering", hedge: "Hedge", vine: "Vine", canopy: "Canopy tree", olive: "Olive tree", fanPalm: "Fan palm",
  starPalm: "Star palm", pathLight: "Path light", bulletLight: "Bullet light", wellLight: "Well light", transformer: "Transformer", fountain: "Fountain", boulder: "Boulder",
};

const ft = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} ft`;

export function SitePlanItemsPage() {
  const staff = useStaff();
  const ws = useWorkspace();
  const businessId = ws.state === "ready" ? ws.business._id : undefined;
  const rows = useQuery(api.crm.sitePlanAssets.list, businessId ? { businessId } : "skip");
  const seed = useMutation(api.crm.sitePlanAssets.ensureStarter);
  const remove = useMutation(api.crm.sitePlanAssets.remove);
  const canEdit = staff.can("settings", "edit");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const seeding = useRef(false);
  const [seedDone, setSeedDone] = useState(false);

  // The starter items are added once; the server does nothing when they were already added (even if they were all deleted since).
  useEffect(() => {
    if (!businessId || rows === undefined || rows.length > 0 || !canEdit || seeding.current) return;
    seeding.current = true;
    void seed({ businessId, now: clock() }).catch(() => { seeding.current = false; }).finally(() => setSeedDone(true));
  }, [businessId, rows, canEdit, seed]);

  if (ws.state === "loading" || !businessId || rows === undefined) return <SitePlanItemsSkeleton />;
  // Sorted by type in the Plan view panel's order (D-231), then the list's own order.
  const list = byTypeOrder(rows as Row[]);

  return (
    <div className="fade-in spi">
      <div className="page-head">
        <h1>Site plan items</h1>
        {canEdit && <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add item</button>}
      </div>
      <p className="muted spi-note">The plants, lights and features that can go on a site plan. Each draws at its spread; lights and transformers draw as a small fixed symbol. An item that is switched off leaves the plan editor&apos;s panel but stays on plans that already use it.</p>
      {!canEdit && <p className="muted">Your role can look at this list but not change it.</p>}

      {list.length === 0 ? (
        <div className="card spi-empty">{canEdit && !seedDone ? "Adding the starter items…" : "No items yet."}</div>
      ) : (
        <div className="table-wrap">
          <table className="table stack spi-table">
            <colgroup><col style={{ width: 64 }} /><col style={{ width: "34%" }} /><col style={{ width: "14%" }} /><col style={{ width: "16%" }} /><col style={{ width: "10%" }} /><col style={{ width: "10%" }} /><col style={{ width: 56 }} /></colgroup>
            <thead><tr><th>Symbol</th><th>Name</th><th>Size</th><th>Kind</th><th>Spread</th><th>Active</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r._id} className="click" onClick={() => setEditing(r)}>
                  <td className="spi-sym"><SymbolIcon symbol={r.symbol} color={r.color} px={36} /></td>
                  <td className="wide">
                    <button type="button" className="spi-name" onClick={(e) => { e.stopPropagation(); setEditing(r); }}><b>{r.name}</b></button>
                    {r.botanical && <div className="muted">{r.botanical}</div>}
                  </td>
                  <td data-label="Size">{r.size || <span className="muted">—</span>}</td>
                  <td data-label="Kind">{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td data-label="Spread">{ft(r.spread)}</td>
                  <td data-label="Active">{r.active ? "Yes" : <span className="muted">Inactive</span>}</td>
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

      {editing && <ItemForm businessId={businessId} row={editing === "new" ? null : editing} canEdit={canEdit} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDelete
          title="Remove this item?"
          note={`“${deleting.name}” is removed from the list. If a site plan uses it, it cannot be removed; switch it off instead. This cannot be undone.`}
          doneMessage="Item removed."
          action={() => remove({ id: deleting._id })}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function ItemForm({ businessId, row, canEdit, onClose }: { businessId: Id<"businesses">; row: Row | null; canEdit: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.sitePlanAssets.save);
  const makeUrl = useMutation(api.crm.noteFiles.generateUploadUrl);
  const [name, setName] = useState(row?.name ?? "");
  const [botanical, setBotanical] = useState(row?.botanical ?? "");
  const [size, setSize] = useState(row?.size ?? "");
  const [kind, setKind] = useState<AssetKind>(row?.kind ?? "shrub");
  const [symbol, setSymbol] = useState(row?.symbol ?? "round");
  const [color, setColor] = useState(row?.color ?? "green");
  const [spread, setSpread] = useState(row ? String(row.spread) : "3");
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

  const spreadNum = Number(spread);
  const badName = tried && !name.trim();
  const badSpread = tried && !(spread !== "" && Number.isFinite(spreadNum) && spreadNum >= MIN_SPREAD && spreadNum <= MAX_SPREAD);
  const problem = checkAsset({ name, botanical, size, color, spread: spreadNum });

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
      document.getElementById(!name.trim() ? "spi-name" : "spi-spread")?.focus();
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
      }
      await save({
        businessId, ...(row ? { id: row._id } : {}), name, botanical, size, kind, symbol: symbol as (typeof ASSET_SYMBOLS)[number], color, spread: spreadNum, active,
        ...(photoId ? { photoId } : {}), ...(row && dropPhoto && !photoId ? { removePhoto: true } : {}),
      });
      toast(row ? "Item saved." : "Item added.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <PipelineModal title={row ? (canEdit ? "Edit item" : "Item") : "Add item"} onClose={onClose} busy={busy} className="au-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate>
          <fieldset className="cat-fields" style={{ marginTop: 8 }} disabled={!canEdit}>
            <div className={`field${badName ? " bad" : ""}`}>
              <label htmlFor="spi-name">Name</label>
              <input id="spi-name" aria-invalid={badName} maxLength={MAX_NAME} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <span className="err">Give the item a name.</span>
            </div>
            <div className="field"><label htmlFor="spi-bot">Botanical name</label><input id="spi-bot" maxLength={MAX_BOTANICAL} value={botanical} onChange={(e) => setBotanical(e.target.value)} /></div>
            <div className="cat-money two">
              <div className="field"><label htmlFor="spi-size">Size</label><input id="spi-size" maxLength={MAX_SIZE} placeholder="5 gal" value={size} onChange={(e) => setSize(e.target.value)} /></div>
              <div className="field"><label htmlFor="spi-kind">Kind</label>
                <select id="spi-kind" value={kind} onChange={(e) => setKind(e.target.value as AssetKind)}>{ASSET_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
              </div>
            </div>
            <div className="field">
              <label id="spi-sym-l">Symbol</label>
              <div className="spi-picker" role="radiogroup" aria-labelledby="spi-sym-l">
                {ASSET_SYMBOLS.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={symbol === s} aria-label={SYMBOL_LABEL[s] ?? s} title={SYMBOL_LABEL[s] ?? s} className={`spi-sym-btn${symbol === s ? " on" : ""}`} onClick={() => setSymbol(s)}>
                    <SymbolIcon symbol={s} color={color} px={34} />
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label id="spi-col-l">Colour</label>
              <div className="spi-swatches" role="radiogroup" aria-labelledby="spi-col-l">
                {SYMBOL_COLOR_KEYS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={COLOR_LABEL[c] ?? c} title={COLOR_LABEL[c] ?? c} className={`spi-swatch${color === c ? " on" : ""}`} onClick={() => setColor(c)}>
                    <i style={{ background: symbolColor(c) }} />
                  </button>
                ))}
              </div>
            </div>
            <div className={`field${badSpread ? " bad" : ""}`}>
              <label htmlFor="spi-spread">Spread (ft)</label>
              <input id="spi-spread" inputMode="decimal" aria-invalid={badSpread} value={spread} onChange={(e) => setSpread(e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} />
              <span className="err">Between {MIN_SPREAD} and {MAX_SPREAD} ft.</span>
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
              <span id="spi-active-l"><b>Active</b><br /><span className="muted">Off hides this item from the plan editor&apos;s panel. Plans that use it keep it.</span></span>
              <label className="sc-switch">
                <input type="checkbox" role="switch" aria-labelledby="spi-active-l" checked={active} onChange={(e) => setActive(e.target.checked)} />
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
