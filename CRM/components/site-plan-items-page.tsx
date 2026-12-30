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
import { byCategoryOrder, categoriesOrDefault, categoryIdOf, type CategoryLike } from "@/lib/site-plan-groups";
import { MAX_CATEGORY_NAME, OTHER_NAME } from "@/convex/crm/lib/sitePlanCategories";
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
  active: boolean; photoUrl: string | null; categoryId?: Id<"sitePlanCategories">;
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
  const saved = useQuery(api.crm.sitePlanCategories.list, businessId ? { businessId } : "skip");
  const ensureCategories = useMutation(api.crm.sitePlanCategories.ensure);
  const [managing, setManaging] = useState(false);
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
  // The six starting categories are saved the first time, so each item's dialog can offer them (D-262).
  const ensuring = useRef(false);
  useEffect(() => {
    if (!businessId || saved === undefined || saved.length > 0 || !canEdit || ensuring.current) return;
    ensuring.current = true;
    void ensureCategories({ businessId }).catch(() => { ensuring.current = false; });
  }, [businessId, saved, canEdit, ensureCategories]);

  if (ws.state === "loading" || !businessId || rows === undefined || saved === undefined) return <SitePlanItemsSkeleton />;
  // Sorted by category in the Plan view panel's order (D-231, D-262), then the list's own order.
  const list = byCategoryOrder(rows as Row[], saved);
  const cats = categoriesOrDefault(saved);
  const catName = (r: Row) => cats.find((c) => c._id === categoryIdOf(r, cats))?.name ?? OTHER_NAME;

  return (
    <div className="fade-in spi">
      <div className="page-head">
        <h1>Site plan items</h1>
        {canEdit && (
          <div className="spi-head-actions">
            <button type="button" className="btn" onClick={() => setManaging(true)}><Icon name="tag" size={18} /> Categories</button>
            <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add item</button>
          </div>
        )}
      </div>
      <p className="muted spi-note">The plants, lights and features that can go on a site plan. Each draws at its spread; lights and transformers draw as a small fixed symbol. An item that is switched off leaves the plan editor&apos;s panel but stays on plans that already use it.</p>
      {!canEdit && <p className="muted">Your role can look at this list but not change it.</p>}

      {list.length === 0 ? (
        <div className="card spi-empty">{canEdit && !seedDone ? "Adding the starter items…" : "No items yet."}</div>
      ) : (
        <div className="table-wrap">
          <table className="table stack spi-table">
            <colgroup><col style={{ width: 64 }} /><col style={{ width: "28%" }} /><col style={{ width: "12%" }} /><col style={{ width: "16%" }} /><col style={{ width: "13%" }} /><col style={{ width: "9%" }} /><col style={{ width: "9%" }} /><col style={{ width: 56 }} /></colgroup>
            <thead><tr><th>Symbol</th><th>Name</th><th>Size</th><th>Category</th><th>Kind</th><th>Spread</th><th>Active</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r._id} className="click" onClick={() => setEditing(r)}>
                  <td className="spi-sym"><SymbolIcon symbol={r.symbol} color={r.color} px={36} /></td>
                  <td className="wide">
                    <button type="button" className="spi-name" onClick={(e) => { e.stopPropagation(); setEditing(r); }}><b>{r.name}</b></button>
                    {r.botanical && <div className="muted">{r.botanical}</div>}
                  </td>
                  <td data-label="Size">{r.size || <span className="muted">—</span>}</td>
                  <td data-label="Category">{catName(r)}</td>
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

      {editing && <ItemForm businessId={businessId} row={editing === "new" ? null : editing} canEdit={canEdit} categories={saved} onClose={() => setEditing(null)} />}
      {managing && <CategoriesDialog businessId={businessId} categories={cats} counts={new Map(cats.map((c) => [c._id, (rows as Row[]).filter((r) => categoryIdOf(r, cats) === c._id).length]))} onClose={() => setManaging(false)} />}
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

function ItemForm({ businessId, row, canEdit, categories, onClose }: { businessId: Id<"businesses">; row: Row | null; canEdit: boolean; categories: CategoryLike[]; onClose: () => void }) {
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
  // The category follows the kind's starting one until it is picked by hand (D-262).
  const [pickedCategory, setPickedCategory] = useState<string | null>(row?.categoryId && categories.some((c) => c._id === row.categoryId) ? row.categoryId : null);
  const category = pickedCategory ?? categoryIdOf({ kind }, categories);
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
        ...(categories.some((c) => c._id === category) ? { categoryId: category as Id<"sitePlanCategories"> } : {}),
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
            {categories.length > 0 && (
              <div className="field">
                <label htmlFor="spi-cat">Category</label>
                <select id="spi-cat" value={category} onChange={(e) => setPickedCategory(e.target.value)}>
                  {!categories.some((c) => c._id === category) && <option value={category}>{OTHER_NAME}</option>}
                  {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                </select>
                <span className="hint">The heading it is listed under in the plan&apos;s Items panel. The kind decides how it draws.</span>
              </div>
            )}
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

/** Settings > Site plan items > Categories (D-262): May adds, renames, reorders and deletes the headings items are listed under. A category
 *  that lists items cannot be deleted (its items are moved first, in each item's dialog). Every change is saved at once. */
function CategoriesDialog({ businessId, categories, counts, onClose }: { businessId: Id<"businesses">; categories: CategoryLike[]; counts: Map<string, number>; onClose: () => void }) {
  const { toast } = useUI();
  const add = useMutation(api.crm.sitePlanCategories.add);
  const rename = useMutation(api.crm.sitePlanCategories.rename);
  const move = useMutation(api.crm.sitePlanCategories.move);
  const remove = useMutation(api.crm.sitePlanCategories.remove);
  const [names, setNames] = useState<Record<string, string>>({});
  const [fresh, setFresh] = useState("");
  const [freshBad, setFreshBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(job: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError("");
    try {
      await job();
      if (done) toast(done);
      return true;
    } catch (e) {
      setError(failure(e, "That could not be saved. Try again."));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveName(c: CategoryLike) {
    const typed = names[c._id];
    if (typed === undefined || typed.trim() === c.name) return setNames((n) => { const { [c._id]: _, ...rest } = n; return rest; });
    if (await run(() => rename({ businessId, id: c._id, name: typed }), "Category renamed.")) setNames((n) => { const { [c._id]: _, ...rest } = n; return rest; });
  }
  async function addOne(e: FormEvent) {
    e.preventDefault();
    if (!fresh.trim()) { setFreshBad(true); document.getElementById("spc-new")?.focus(); return; }
    if (await run(() => add({ businessId, name: fresh }), "Category added.")) setFresh("");
  }

  return (
    <PipelineModal title="Categories" onClose={onClose} busy={busy} className="au-modal">
      {(close) => (
        <>
          <p className="muted spc-note">The headings items are listed under in the plan&apos;s Items panel, in this order. An item&apos;s category is set in its own dialog.</p>
          <ul className="spc-list">
            {categories.map((c, i) => {
              const n = counts.get(c._id) ?? 0;
              return (
                <li key={c._id} className="spc-row">
                  <input
                    aria-label={`Name of ${c.name}`}
                    maxLength={MAX_CATEGORY_NAME}
                    value={names[c._id] ?? c.name}
                    disabled={busy}
                    onChange={(e) => setNames((m) => ({ ...m, [c._id]: e.target.value }))}
                    onBlur={() => void saveName(c)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                  />
                  <span className="spc-count muted">{n} item{n === 1 ? "" : "s"}</span>
                  <button type="button" className="icon-btn" aria-label={`Move ${c.name} up`} title="Move up" disabled={busy || i === 0} onClick={() => void run(() => move({ businessId, id: c._id, dir: -1 }))}><Icon name="arrowup" size={18} /></button>
                  <button type="button" className="icon-btn spc-down" aria-label={`Move ${c.name} down`} title="Move down" disabled={busy || i === categories.length - 1} onClick={() => void run(() => move({ businessId, id: c._id, dir: 1 }))}><Icon name="arrowup" size={18} /></button>
                  <button type="button" className="icon-btn spi-del" aria-label={`Delete ${c.name}`} title={n > 0 ? `Lists ${n} item${n === 1 ? "" : "s"}: move ${n === 1 ? "it" : "them"} to another category first` : categories.length === 1 ? "Keep at least one category" : "Delete"} disabled={busy || n > 0 || categories.length === 1} onClick={() => void run(() => remove({ businessId, id: c._id }), "Category deleted.")}><Icon name="trash" size={18} /></button>
                </li>
              );
            })}
          </ul>
          <form className="spc-add" onSubmit={(e) => void addOne(e)} noValidate>
            <div className={`field${freshBad ? " bad" : ""}`}>
              <label htmlFor="spc-new">New category</label>
              <input id="spc-new" maxLength={MAX_CATEGORY_NAME} placeholder="e.g. Pots and planters" aria-invalid={freshBad} value={fresh} disabled={busy} onChange={(e) => { setFresh(e.target.value); setFreshBad(false); }} />
              <span className="err">Give the category a name.</span>
            </div>
            <button type="submit" className="btn" disabled={busy}><Icon name="plus" size={18} /> Add</button>
          </form>
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn primary" onClick={close} disabled={busy}>Done</button>
          </div>
        </>
      )}
    </PipelineModal>
  );
}
