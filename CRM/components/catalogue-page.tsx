"use client";

/* Settings → Products & Services (design 2026-11-19-jobs): Jobber's page. The business's own list of what it sells, with its cost, markup and
   unit price, which the quote builder's price list reads. Search, Add Item, an edit dialog (Update, Cancel, Delete), and More Actions with Import CSV,
   the sample file and Export CSV (user, 2026-12-08). Costs are always on; the switch was removed (user, 2026-12-08).
   An import reads the file here, checks it with a dry run, then sends it in batches, and reports every row it could not use (CRM rule 6). */

import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CSV_COLUMNS, DESCRIPTION_MAX, NAME_MAX, PRODUCT_TYPE_MAX, centsFromText, productTypeOf, markupFromPrice, parseCsv, priceFromMarkup, rowsFromCsv, toCsv, type ImportProblem, type ImportRow } from "@/convex/crm/lib/catalogue";
import { useKept, useWorkspace } from "@/lib/clients";
import { failure } from "@/lib/pipeline";
import { uploadFile } from "@/lib/quotes";
import { FilterMenu } from "./filter-menus";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { CatalogueSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

const dollars = (cents: number | null | undefined) => (cents === null || cents === undefined ? "" : (cents / 100).toFixed(2));
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 480];
const BATCH = 100;
/** One example row, so a file can be made in the right shape. */
const SAMPLE_CSV = toCsv([{ name: "Turf install - Olive Natural [under 300 SF]", description: "Install approx. sq. ft.", kind: "service", costCents: 380, markupPercent: 110.52632, unitPriceCents: 800, taxExempt: false, available: true, durationMinutes: 60, customersSelectQuantity: false }]);

/** Saves a text file the person asked for (an export, a sample, the rows that failed). */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ALL_TYPES = "All";

export function CataloguePage() {
  const staff = useStaff();
  const ws = useWorkspace();
  const businessId = ws.state === "ready" ? ws.business._id : undefined;
  const canView = staff.can("templates");
  const canEdit = staff.can("templates", "edit");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [sort, setSort] = useState<{ key: "name" | "type"; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const [editing, setEditing] = useState<Id<"catalogueItems"> | "new" | null>(null);
  // Sal's feedback (D-260): the list can be narrowed to one product type. null: all of them.
  const [productType, setProductType] = useState<string | null>(null);
  const list = useKept(useQuery(api.crm.catalogue.list, businessId && canView ? { businessId, search, page, size, sortKey: sort.key, dir: sort.dir, ...(productType ? { productType } : {}) } : "skip"));
  const { dropdown, popover, toast } = useUI();
  const convex = useConvex();
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(q); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  if (!canView) {
    return (
      <div className="empty-state">
        <h2>You do not have access to this</h2>
        <p>Products and services are managed by Admins and the Office team.</p>
        <Link className="btn primary" href="/home">Back to home</Link>
      </div>
    );
  }
  if (ws.state === "loading" || !businessId || list === undefined) return <CatalogueSkeleton />;

  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const current = Math.min(page, pages);
  const from = list.total ? (current - 1) * list.pageSize + 1 : 0;
  const to = Math.min(current * list.pageSize, list.total);
  const toggleSort = (key: "name" | "type") => { setSort((c) => ({ key, dir: c.key === key && c.dir === "asc" ? "desc" : "asc" })); setPage(1); };
  const sortHead = (key: "name" | "type", label: string) => (
    <button type="button" className="cat-sort" onClick={() => toggleSort(key)} style={{ opacity: sort.key === key ? 1 : 0.85 }}>
      {label} <span className="s"><Icon name="sort" size={16} /></span>
    </button>
  );

  return (
    <div className="fade-in cat">
      <div className="page-head">
        <h1>Products &amp; services</h1>
        <div className="actions">
          {canEdit && <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add Item</button>}
          <button
            type="button"
            className="btn"
            aria-haspopup="menu"
            onClick={(e) =>
              dropdown(
                e.currentTarget,
                [
                  ...(canEdit
                    ? [
                        { label: "Import CSV", icon: "import", onSelect: () => importInput.current?.click() },
                        { label: "Download sample file", icon: "file", onSelect: () => download("products-sample.csv", SAMPLE_CSV) },
                      ]
                    : []),
                  {
                    label: "Export CSV",
                    icon: "export",
                    onSelect: () =>
                      void convex.query(api.crm.catalogue.all, { businessId }).then((items) => download("products-and-services.csv", toCsv(items))).catch((err) => toast(failure(err, "The export could not be made."))),
                  },
                ],
                { alignRight: true, variant: "actions" },
              )
            }
          >
            <Icon name="more" size={20} /> More Actions
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="chips">
          <button
            className="chip"
            type="button"
            onClick={(e) =>
              popover(
                e.currentTarget,
                (close) => (
                  <FilterMenu
                    placeholder="Search product types"
                    options={[{ label: ALL_TYPES }, ...list.productTypes.map((t) => ({ label: t.name, count: t.count }))]}
                    selected={productType ?? ALL_TYPES}
                    onSelect={(o) => { setProductType(o === ALL_TYPES ? null : o); setPage(1); }}
                    close={close}
                  />
                ),
                { className: "filter" },
              )
            }
          >
            Product type<span className="sep" /><b>{productType ?? ALL_TYPES}</b>
          </button>
        </div>
        <div className="searchbox">
          <span><Icon name="search" size={20} /></span>
          <input type="search" placeholder="Search" aria-label="Search products and services" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQ("")}><Icon name="x" size={18} /></button>}
        </div>
      </div>

      <div className="table-wrap cat-scroll">
        <table className="table cat-table stack">
          <colgroup><col style={{ width: "34%" }} /><col style={{ width: "18%" }} /><col /><col style={{ width: 120 }} /></colgroup>
          <thead>
            <tr>
              <th aria-sort={sort.key === "name" ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>{sortHead("name", "Name")}</th>
              <th>Product type</th>
              <th>Description</th>
              <th aria-sort={sort.key === "type" ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>{sortHead("type", "Type")}</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.length ? list.rows.map((r) => (
              <tr key={r.id} className="click" onClick={() => setEditing(r.id)}>
                <td><b>{r.name}</b>{!r.available && <span className="pill draft cat-off"><span className="dot" />Hidden</span>}</td>
                <td data-label="Product type">{r.productType}</td>
                <td className="muted wide"><span className="cat-desc">{r.description}</span></td>
                <td data-label="Type">{r.kind === "product" ? "Product" : "Service"}</td>
              </tr>
            )) : (
              <tr><td colSpan={4}><div className="empty" style={{ margin: "20px 0" }}>{list.total === 0 && !search && !productType ? "No products or services yet. Add an item, or import a file from More Actions." : "Nothing matches that search."}</div></td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <div className="left"><span>Showing {from}–{to} of {list.total} items</span></div>
        <div className="right pages">
          <select aria-label="Items per page" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>
            {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span className="gap">per page</span>
          <button type="button" className="pg" disabled={current === 1} aria-label="Previous page" onClick={() => setPage(current - 1)}><Icon name="chevleft" size={20} /></button>
          <button type="button" className="pg" disabled={current === pages} aria-label="Next page" onClick={() => setPage(current + 1)}><Icon name="chevright" size={20} /></button>
        </div>
      </div>

      {canEdit && <ImportCard businessId={businessId} input={importInput} />}

      {editing && <ItemDialog businessId={businessId} types={list.productTypes.map((t) => t.name)} id={editing === "new" ? null : editing} newCosts={staff.can("prices")} canEdit={canEdit} canDelete={staff.can("templates", "full")} onClose={() => setEditing(null)} />}
    </div>
  );
}

/* ---- Add or edit one item ---- */

function ItemDialog({ businessId, types, id, newCosts, canEdit, canDelete, onClose }: { businessId: Id<"businesses">; types: string[]; id: Id<"catalogueItems"> | null; newCosts: boolean; canEdit: boolean; canDelete: boolean; onClose: () => void }) {
  const doc = useQuery(api.crm.catalogue.get, id ? { id } : "skip");
  if (id && doc === undefined) return <PipelineModal title="Edit item" onClose={onClose}>{() => <div className="sk" style={{ height: 260 }} />}</PipelineModal>;
  return <ItemForm businessId={businessId} types={types} doc={doc ?? null} newCosts={newCosts} canEdit={canEdit} canDelete={canDelete} onClose={onClose} />;
}

type Doc = NonNullable<FunctionReturnType<typeof api.crm.catalogue.get>>;

function ItemForm({ businessId, types, doc, newCosts, canEdit, canDelete, onClose }: { businessId: Id<"businesses">; types: string[]; doc: Doc | null; newCosts: boolean; canEdit: boolean; canDelete: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.catalogue.save);
  const remove = useMutation(api.crm.catalogue.remove);
  const uploadUrl = useMutation(api.crm.catalogue.uploadUrl);
  const costsShown = doc ? doc.canSeeCosts : newCosts;
  const [kind, setKind] = useState<"service" | "product">(doc?.kind ?? "service");
  const [name, setName] = useState(doc?.name ?? "");
  const [description, setDescription] = useState(doc?.description ?? "");
  // Empty: the type is read from the name (D-260).
  const [productType, setProductType] = useState(doc?.productType ?? "");
  const [cost, setCost] = useState(dollars(doc?.costCents));
  const [markup, setMarkup] = useState(doc?.markupPercent == null ? "" : String(doc.markupPercent));
  const [price, setPrice] = useState(doc ? dollars(doc.unitPriceCents) : "");
  const [taxExempt, setTaxExempt] = useState(doc?.taxExempt ?? false);
  const [available, setAvailable] = useState(doc?.available ?? true);
  const [duration, setDuration] = useState(doc?.durationMinutes == null ? "" : String(doc.durationMinutes));
  const [selectQty, setSelectQty] = useState(doc?.customersSelectQuantity ?? false);
  // Default kits (client feedback, 2026-12-29): a job's takeoff gets them by itself for each approved-quote line of this item.
  const kitOptions = useQuery(api.crm.catalogue.kitOptions, { businessId });
  const [kitIds, setKitIds] = useState<Id<"materialKits">[]>(doc?.defaultKitIds ?? []);
  const [image, setImage] = useState<{ id: Id<"_storage"> | null; url: string | null } | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const priceCents = centsFromText(price);
  const costCents = cost.trim() ? centsFromText(cost) : undefined;
  const badName = tried && (!name.trim() || name.length > NAME_MAX);
  const badPrice = tried && priceCents === null;
  const badCost = tried && costCents === null;
  const imageUrl = image ? image.url : doc?.imageUrl ?? null;

  // Cost, markup and price move together, as in Jobber: cost or markup sets the price; the price sets the markup.
  function onCost(v: string) {
    setCost(v);
    const c = v.trim() ? centsFromText(v) : null;
    const m = Number(markup);
    if (c !== null && markup.trim() && Number.isFinite(m)) setPrice(dollars(priceFromMarkup(c, m)));
    else if (c !== null && priceCents !== null) { const mk = markupFromPrice(c, priceCents); setMarkup(mk === undefined ? "" : String(mk)); }
  }
  function onMarkup(v: string) {
    setMarkup(v);
    const m = Number(v);
    if (costCents !== undefined && costCents !== null && v.trim() && Number.isFinite(m)) setPrice(dollars(priceFromMarkup(costCents, m)));
  }
  function onPrice(v: string) {
    setPrice(v);
    const p = centsFromText(v);
    if (p !== null && costCents !== undefined && costCents !== null) { const mk = markupFromPrice(costCents, p); setMarkup(mk === undefined ? "" : String(mk)); }
  }

  async function pickImage(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("The picture has to be an image.");
    try {
      const sid = await uploadFile(await uploadUrl({ businessId }), file);
      setImage({ id: sid, url: URL.createObjectURL(file) });
    } catch (e) {
      toast(failure(e, "The picture could not be uploaded."));
    }
  }

  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    setTried(true);
    if (!name.trim() || name.length > NAME_MAX || priceCents === null || costCents === null) {
      document.getElementById(!name.trim() ? "ci-name" : priceCents === null ? "ci-price" : "ci-cost")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await save({
        businessId, ...(doc ? { id: doc.id } : {}), kind, name, description, productType, unitPriceCents: priceCents, taxExempt, available, customersSelectQuantity: selectQty,
        ...(costCents !== undefined && costsShown ? { costCents } : {}), ...(markup.trim() && costsShown && Number.isFinite(Number(markup)) ? { markupPercent: Number(markup) } : {}),
        ...(duration ? { durationMinutes: Number(duration) } : {}), ...(image ? { imageId: image.id } : {}),
        ...(kitOptions !== undefined ? { defaultKitIds: kitIds.filter((k) => kitOptions.some((o) => o.id === k)) } : {}),
      });
      toast(doc ? "Item updated." : "Item added.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <PipelineModal title={doc ? `Edit ${doc.name}` : "New item"} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate>
          <p className="muted">Changes apply to new quotes, jobs and invoices. Ones already made keep what they have.</p>
          <fieldset disabled={!canEdit} className="cat-fields">
            <div className="field">
              <label htmlFor="ci-kind">Item type</label>
              <select id="ci-kind" value={kind} onChange={(e) => setKind(e.target.value as "service" | "product")}><option value="service">Service</option><option value="product">Product</option></select>
            </div>
            <div className={`field${badName ? " bad" : ""}`}>
              <label htmlFor="ci-name">Name</label>
              <input id="ci-name" aria-invalid={badName} maxLength={NAME_MAX + 20} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <span className="err">Give the item a name of up to {NAME_MAX} characters.</span>
            </div>
            <div className="field">
              <label htmlFor="ci-ptype">Product type</label>
              <input id="ci-ptype" list="ci-ptypes" maxLength={PRODUCT_TYPE_MAX} placeholder={productTypeOf(name)} value={productType} onChange={(e) => setProductType(e.target.value)} />
              <datalist id="ci-ptypes">{types.map((t) => <option key={t} value={t} />)}</datalist>
              <span className="hint">The group it is listed under in the Name box and here. Left empty, it is read from the name: {productTypeOf(name)}.</span>
            </div>
            <div className="field">
              <label htmlFor="ci-desc">Description</label>
              <textarea id="ci-desc" rows={5} maxLength={DESCRIPTION_MAX} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="cat-money">
              {costsShown && (
                <>
                  <div className={`field${badCost ? " bad" : ""}`}><label htmlFor="ci-cost">Cost ($)</label><input id="ci-cost" inputMode="decimal" aria-invalid={badCost} value={cost} onChange={(e) => onCost(e.target.value)} /><span className="err">Enter dollars and cents.</span></div>
                  <div className="field"><label htmlFor="ci-markup">Markup (%)</label><input id="ci-markup" inputMode="decimal" value={markup} onChange={(e) => onMarkup(e.target.value)} /></div>
                </>
              )}
              <div className={`field${badPrice ? " bad" : ""}`}><label htmlFor="ci-price">Unit Price ($)</label><input id="ci-price" inputMode="decimal" aria-invalid={badPrice} value={price} onChange={(e) => onPrice(e.target.value)} /><span className="err">Enter dollars and cents.</span></div>
            </div>
            <div className="cat-image">
              {imageUrl ? <img src={imageUrl} alt="" /> : <span className="muted">No picture</span>}
              <div className="cat-image-actions">
                <button type="button" className="btn" onClick={() => fileInput.current?.click()}>{imageUrl ? "Change Image" : "Upload Image"}</button>
                {imageUrl && <button type="button" className="btn plain" onClick={() => setImage({ id: null, url: null })}>Remove</button>}
                <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
            </div>
            <label className="cat-check"><input type="checkbox" checked={taxExempt} onChange={(e) => setTaxExempt(e.target.checked)} /> Exempt from Tax</label>
            <label className="cat-check"><input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} /> Available on quotes, quote templates, jobs, invoices &amp; online booking</label>
            <div className="field">
              <label htmlFor="ci-duration">Service Duration</label>
              <select id="ci-duration" value={duration} onChange={(e) => setDuration(e.target.value)}>
                <option value="">Not set</option>
                {DURATIONS.map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${m} minutes`}</option>)}
                {duration && !DURATIONS.includes(Number(duration)) && <option value={duration}>{duration} minutes</option>}
              </select>
            </div>
            <label className="cat-check"><input type="checkbox" checked={selectQty} onChange={(e) => setSelectQty(e.target.checked)} /> Allow customers to select quantity</label>
            <div className="field">
              <label id="ci-kits">Default kits ({kitIds.length} chosen)</label>
              <p className="muted" style={{ margin: 0 }}>When this item is on a job&apos;s approved quote, its Takeoff tab adds these kits for that line. A kit that needs numbers the quote does not give is suggested instead.</p>
              <div className="mk-pick" role="group" aria-labelledby="ci-kits">
                {kitOptions === undefined ? <div className="sk" style={{ height: 96 }} /> : kitOptions.length === 0 ? <p className="muted">There are no kits yet. Add them on the Kits page first.</p> : kitOptions.map((k) => (
                  <label key={k.id} className="mk-opt">
                    <input type="checkbox" checked={kitIds.includes(k.id)} onChange={() => setKitIds((c) => (c.includes(k.id) ? c.filter((x) => x !== k.id) : [...c, k.id]))} />
                    <span>{k.name}{k.group && <span className="muted"> ({k.group})</span>}</span>
                  </label>
                ))}
              </div>
            </div>
          </fieldset>
          {error && <p className="modal-error" role="alert">{error}</p>}
          {confirming ? (
            <div className="modal-foot">
              <span className="muted" style={{ marginRight: "auto" }}>Delete this item? Quotes and invoices keep their copy.</span>
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => { setBusy(true); remove({ id: doc!.id }).then(() => { toast("Item deleted."); close(); }).catch((err) => { toast(failure(err, "That could not be deleted.")); setBusy(false); }); }}>Yes, delete</button>
            </div>
          ) : (
            <div className="modal-foot">
              {doc && canDelete && <button type="button" className="btn danger" style={{ marginRight: "auto" }} disabled={busy} onClick={() => setConfirming(true)}>Delete</button>}
              <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
              {canEdit && <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : doc ? "Update" : "Add"}</button>}
            </div>
          )}
        </form>
      )}
    </PipelineModal>
  );
}

/* ---- Import a file ---- */

type Report = { created: number; updated: number; skipped: { line: number; name: string; message: string }[]; errors: { line: number; name: string; message: string }[] };

/** The import's file box (opened from More Actions) and, once a file is chosen, its check and report. */
function ImportCard({ businessId, input }: { businessId: Id<"businesses">; input: React.RefObject<HTMLInputElement | null> }) {
  const { toast } = useUI();
  const send = useMutation(api.crm.catalogue.importRows);
  const [read, setRead] = useState<{ file: string; header: string[]; raw: string[][]; rows: ImportRow[]; problems: ImportProblem[]; headerProblem: string | null } | null>(null);
  const [update, setUpdate] = useState(false);
  const [phase, setPhase] = useState<"idle" | "checking" | "ready" | "importing" | "done">("idle");
  const [report, setReport] = useState<Report | null>(null);

  const clean = (r: ImportRow) => {
    const { line, name, description, kind, costCents, markupPercent, unitPriceCents, taxExempt, available, durationMinutes, customersSelectQuantity } = r;
    return { line, name, description, kind, unitPriceCents, taxExempt, available, customersSelectQuantity, ...(costCents !== undefined ? { costCents } : {}), ...(markupPercent !== undefined ? { markupPercent } : {}), ...(durationMinutes !== undefined ? { durationMinutes } : {}) };
  };

  async function run(rows: ImportRow[], dryRun: boolean): Promise<Report> {
    const total: Report = { created: 0, updated: 0, skipped: [], errors: [] };
    for (let i = 0; i < rows.length; i += BATCH) {
      const r = await send({ businessId, rows: rows.slice(i, i + BATCH).map(clean), dryRun, update });
      total.created += r.created;
      total.updated += r.updated;
      total.skipped.push(...r.skipped);
      total.errors.push(...r.errors);
    }
    return total;
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    setReport(null);
    const text = await file.text();
    const parsed = rowsFromCsv(text);
    const raw = parseCsv(text);
    setRead({ file: file.name, header: raw[0] ?? [], raw, ...parsed });
    setPhase("idle");
    if (parsed.headerProblem || parsed.rows.length === 0) return;
    setPhase("checking");
    try {
      setReport(await run(parsed.rows, true));
      setPhase("ready");
    } catch (e) {
      toast(failure(e, "The file could not be checked."));
      setPhase("idle");
    }
  }

  async function doImport() {
    if (!read) return;
    setPhase("importing");
    try {
      setReport(await run(read.rows, false));
      setPhase("done");
      toast("Import finished.");
    } catch (e) {
      toast(failure(e, "The import stopped. What was already added stays; run it again to finish."));
      setPhase("ready");
    }
  }

  // The rows that could not be used, as a file with the reason added, so they can be fixed and imported again.
  function downloadProblems() {
    if (!read) return;
    const lines = [...read.problems.map((p) => ({ line: p.line, why: p.message, cells: p.raw })), ...(report?.errors ?? []).map((e) => ({ line: e.line, why: e.message, cells: read.raw[e.line - 1] ?? [] }))];
    const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    download("products-not-imported.csv", [[...read.header, "Why it was not imported"].map(esc).join(","), ...lines.map((l) => [...l.cells, l.why].map(esc).join(","))].join("\r\n") + "\r\n");
  }

  const problems = (read?.problems.length ?? 0) + (report?.errors.length ?? 0);

  const box = <input ref={input} type="file" accept=".csv,text/csv" hidden disabled={phase === "checking" || phase === "importing"} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />;
  if (!read) return box;
  return (
    <section className="card cat-card">
      <h2>Import products &amp; services</h2>
      <p className="muted">The first row of the file names the columns: {CSV_COLUMNS.slice(0, 6).join(", ")}, and more. Name and Unit Price are needed.</p>
      {box}
      {read && (
        <div className="cat-report" role="status">
          <b>{read.file}</b>
          {read.headerProblem ? <p className="cat-bad">{read.headerProblem}</p> : (
            <>
              <p>{read.rows.length + read.problems.length} rows read. {read.rows.length} can be used{read.problems.length ? `, ${read.problems.length} cannot` : ""}.</p>
              {phase === "checking" && <p className="muted">Checking against your list…</p>}
              {report && (
                <p>{phase === "done" ? "Imported" : "Would import"}: {report.created} new, {report.updated} updated, {report.skipped.length} already in the list{report.errors.length ? `, ${report.errors.length} refused` : ""}.</p>
              )}
              {(phase === "ready" || phase === "done") && report && report.skipped.length > 0 && phase !== "done" && (
                <label className="cat-check"><input type="checkbox" checked={update} onChange={async (e) => { setUpdate(e.target.checked); setPhase("checking"); setReport(null); try { setReport(await run(read.rows, true)); } finally { setPhase("ready"); } }} /> Update the {report.skipped.length} items already in the list with this file&apos;s details</label>
              )}
              {problems > 0 && (
                <>
                  <ul className="cat-problems">
                    {read.problems.slice(0, 8).map((p) => <li key={`p${p.line}`}>Line {p.line}{p.name ? ` (${p.name})` : ""}: {p.message}</li>)}
                    {(report?.errors ?? []).slice(0, 8).map((p) => <li key={`e${p.line}`}>Line {p.line}{p.name ? ` (${p.name})` : ""}: {p.message}</li>)}
                    {problems > 8 && <li className="muted">…and more. Download them all below.</li>}
                  </ul>
                  <button type="button" className="btn plain" onClick={downloadProblems}>Download the rows that cannot be imported</button>
                </>
              )}
              {phase === "ready" && report && report.created + report.updated > 0 && (
                <div className="cat-actions"><button type="button" className="btn primary" onClick={() => void doImport()}>Import {report.created + report.updated} {report.created + report.updated === 1 ? "item" : "items"}</button></div>
              )}
              {phase === "importing" && <p className="muted">Importing…</p>}
            </>
          )}
        </div>
      )}
    </section>
  );
}
