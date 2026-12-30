"use client";

/* The grid editor's right-hand panel (D-220; below the canvas on a phone): what is selected (an item's name, size, place, typed position
   from the lot's reference corner and rotation, the nudge pad, Duplicate and Delete), the items to place (from Settings > Site plan items,
   active ones only) each with how many are placed beside it ("× 9", which selects them all; placed items no longer offered follow, marked
   inactive), grouped under their category (the business's own, Settings > Site plan items, D-262; each heading collapses, D-231). The list
   reaches down to the canvas's bottom edge and scrolls inside; an area's details are in its pop-up on the plan (D-232). */

import type { FunctionReturnType } from "convex/server";
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { api } from "@/convex/_generated/api";
import { itemPlace, type Ft } from "@/convex/crm/lib/sitePlanFeet";
import type { LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { itemPosition, type EditDoc } from "@/lib/site-plan-edit";
import { groupByCategory, type CategoryLike } from "@/lib/site-plan-groups";
import { planNames, type SitePlanData } from "./site-plan-shared";
import { SymbolIcon } from "./site-plan-symbols";
import { Icon } from "./icon";

export type PanelAsset = FunctionReturnType<typeof api.crm.sitePlanAssets.list>[number];

/** The collapsed groups of the Items panel, for this browser tab (D-231). */
const COLLAPSED_KEY = "sp-item-groups-collapsed";
function readCollapsed(): string[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(COLLAPSED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const STEPS = [
  { label: "1 in", ft: 1 / 12 },
  { label: "1 ft", ft: 1 },
  { label: "5 ft", ft: 5 },
];

export function GridPanel(props: {
  data: SitePlanData;
  doc: EditDoc;
  assets: PanelAsset[];
  /** The business's categories (none saved yet: the starting six). */
  categories: CategoryLike[];
  sel: string[];
  editable: boolean;
  /** The item the Item or Row tool is placing, if one of them is on. */
  picking: string | null;
  /** Items can be dragged onto the plan (a mouse). */
  draggable: boolean;
  origin: LatLng;
  corner: Ft;
  onPickAsset(id: string): void;
  onSelect(ids: string[]): void;
  onNudge(dx: number, dy: number, step: number): void;
  onPosition(id: string, rel: Ft): void;
  onRotation(ids: string[], deg: number): void;
  onPlace(id: string, place: string | null): void;
  onDuplicate(): void;
  onDelete(): void;
}) {
  const { doc, assets, sel, editable } = props;
  const byId = new Map(assets.map((a) => [a._id as string, a]));
  const active = assets.filter((a) => a.active);
  const single = sel.length === 1 ? sel[0] : null;
  const area = single ? doc.shapes.find((s) => s.id === single && s.kind === "area") ?? null : null;

  // A drag re-renders the panel on every move, with up to 2,000 items: one pass groups them, and the selection is a set.
  const selSet = useMemo(() => new Set(sel), [sel]);
  // The placed items' ids by item, in the list's order.
  const byAsset = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const i of doc.items) {
      const list = m.get(i.assetId);
      if (list) list.push(i.id);
      else m.set(i.assetId, [i.id]);
    }
    return m;
  }, [doc.items]);
  // Placed items that are not offered any more still show, with their count, so they can be found (user, 2026-12-13).
  const inactive = assets.filter((a) => !a.active && byAsset.has(a._id));
  // A person who cannot edit sees only what is placed.
  const shown = editable ? active : assets.filter((a) => a.active && byAsset.has(a._id));
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed);
  function toggleGroup(key: string) {
    const next = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key];
    setCollapsed(next);
    try { sessionStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* Private mode: kept for this page only. */ }
  }
  // Placed items no longer offered sit in their group after the offered ones.
  const groups = groupByCategory([...shown.map((a) => ({ kind: a.kind, categoryId: a.categoryId, a, off: false })), ...inactive.map((a) => ({ kind: a.kind, categoryId: a.categoryId, a, off: true }))], props.categories).map((g) => ({ key: g.id, label: g.name, items: g.items }));
  const allOn = (ids: string[]) => ids.length > 0 && ids.length === sel.length && ids.every((i) => selSet.has(i));
  const count = (a: PanelAsset) => {
    const ids = byAsset.get(a._id) ?? [];
    if (!ids.length) return null;
    const label = `Select all ${ids.length} ${a.name}${a.size ? ` ${a.size}` : ""} on the plan`;
    return (
      <button type="button" className={`spge-nbtn${allOn(ids) ? " on" : ""}`} aria-label={label} title="Select them all on the plan" onClick={() => props.onSelect(ids)}>
        × {ids.length.toLocaleString("en-US")}
      </button>
    );
  };

  /** One item of the list: for a person who can edit, a card that picks it (or drags onto the plan) with its count beside it. */
  const assetRow = (a: PanelAsset) => {
    const ids = byAsset.get(a._id) ?? [];
    if (!editable) {
      return (
        <button key={a._id} type="button" className={`spge-asset counted${allOn(ids) ? " on" : ""}`} onClick={() => props.onSelect(ids)} title="Select them all on the plan">
          <SymbolIcon symbol={a.symbol} color={a.color} px={28} />
          <span className="spge-asset-name"><b>{a.name}</b>{a.size && <small>{a.size}</small>}</span>
          <span className="spge-n">× {ids.length.toLocaleString("en-US")}</span>
        </button>
      );
    }
    return (
      <div key={a._id} className={`spge-asset-row${props.picking === a._id ? " on" : ""}`}>
        <button
          type="button"
          aria-pressed={props.picking === a._id}
          className="spge-asset"
          draggable={props.draggable}
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-sp-asset", a._id);
            e.dataTransfer.effectAllowed = "copy";
            // Only the symbol follows the pointer, not the whole card (user, 2026-12-13).
            const icon = e.currentTarget.querySelector("svg");
            if (icon) {
              const r = icon.getBoundingClientRect();
              e.dataTransfer.setDragImage(icon, r.width / 2, r.height / 2);
            }
          }}
          onClick={() => props.onPickAsset(a._id)}
          title={a.botanical ? `${a.name} (${a.botanical})` : a.name}
        >
          <SymbolIcon symbol={a.symbol} color={a.color} px={28} />
          <span className="spge-asset-name"><b>{a.name}</b>{a.size && <small>{a.size}</small>}</span>
        </button>
        {count(a)}
      </div>
    );
  };
  /** A placed item no longer offered: it only selects its copies. */
  const inactiveRow = (a: PanelAsset) => {
    const ids = byAsset.get(a._id) ?? [];
    return (
      <button key={a._id} type="button" className={`spge-asset counted inactive${allOn(ids) ? " on" : ""}`} onClick={() => props.onSelect(ids)} title="No longer offered in the list. Select them all on the plan">
        <SymbolIcon symbol={a.symbol} color={a.color} px={28} />
        <span className="spge-asset-name"><b>{a.name}</b><small>{[a.size, "inactive"].filter(Boolean).join(" · ")}</small></span>
        <span className="spge-n">× {ids.length.toLocaleString("en-US")}</span>
      </button>
    );
  };

  return (
    <div className="sp-side spge-side">
      {sel.length > 0 && !area && <Inspector {...props} byId={byId} selSet={selSet} />}
      {(editable || shown.length > 0 || inactive.length > 0) && (
        <div className="card sp-list spge-card">
          <h3>Items</h3>
          {editable && active.length === 0 && <p className="muted sp-none">No items in the list yet. Add them in Settings, Site plan items.</p>}
          {editable && active.length > 0 && <p className="muted sp-note">Pick an item, then tap the plan to place it{props.draggable ? ", or drag it onto the plan" : ""}. The count selects them all.</p>}
          {(shown.length > 0 || inactive.length > 0) && (
            <div className="spge-groups" role="group" aria-label={editable ? "Items to place" : "Placed items"}>
              {groups.map((g) => {
                const open = !collapsed.includes(g.key);
                return (
                  <section key={g.key} className={`spge-group${open ? " open" : ""}`}>
                    <h4 className="spge-group-title">
                      <button type="button" className="spge-group-head" aria-expanded={open} aria-controls={`spge-group-${g.key}`} onClick={() => toggleGroup(g.key)}>
                        <span>{g.label}</span>
                        <span className="spge-group-n">{g.items.length}<span className="sr"> item{g.items.length === 1 ? "" : "s"}</span></span>
                        <svg className="spge-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
                      </button>
                    </h4>
                    <div className="spge-group-body" id={`spge-group-${g.key}`} inert={!open}>
                      <div className="spge-group-inner">
                        <div className="spge-assets">
                          {g.items.map(({ a, off }) => (off ? inactiveRow(a) : assetRow(a)))}
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** What is selected: one item's details, or how many, with the nudge pad, Duplicate and Delete. */
function Inspector(props: Parameters<typeof GridPanel>[0] & { byId: Map<string, PanelAsset>; selSet: Set<string> }) {
  const { doc, sel, editable, byId, selSet } = props;
  const single = sel.length === 1 ? sel[0] : null;
  const item = single ? doc.items.find((i) => i.id === single) ?? null : null;
  const asset = item ? byId.get(item.assetId) : undefined;
  const itemCount = doc.items.reduce((n, i) => n + (selSet.has(i.id) ? 1 : 0), 0);
  const onlyHouse = sel.length === 1 && sel[0] === "house";
  const { labels } = planNames(props.data, doc.shapes);

  let title: ReactNode;
  if (item) title = asset ? asset.name : "Item";
  else if (single === "house") title = "House outline";
  else if (single) {
    const s = doc.shapes.find((x) => x.id === single);
    title = s?.kind === "driveway" ? "Driveway" : s?.kind === "property" ? "Property line" : (labels[single] ?? "Area");
  } else title = `${sel.length} selected`;

  return (
    <div className="card sp-list spge-card spge-inspect sp-in" aria-label="Selected">
      <div className="spge-inspect-head">
        {asset && <SymbolIcon symbol={asset.symbol} color={asset.color} px={32} />}
        <div>
          <h3>{title}</h3>
          {asset && <p className="muted">{[asset.size, asset.botanical].filter(Boolean).join(" · ")}</p>}
          {!item && sel.length > 1 && itemCount > 0 && <p className="muted">{itemCount} item{itemCount === 1 ? "" : "s"}</p>}
        </div>
      </div>
      {item && <ItemFields {...props} item={item} />}
      {editable && (
        <>
          <NudgePad onNudge={props.onNudge} />
          <div className="spge-inspect-actions">
            {!onlyHouse && <button type="button" className="btn small" onClick={props.onDuplicate}><Icon name="duplicate" size={16} /> Duplicate</button>}
            <button type="button" className="btn small plain spge-del" onClick={props.onDelete}><Icon name="trash" size={16} /> Delete</button>
          </div>
        </>
      )}
    </div>
  );
}

/** One item's place, position and rotation. */
function ItemFields({ item, doc, editable, origin, corner, onPosition, onRotation, onPlace }: Parameters<typeof GridPanel>[0] & { item: EditDoc["items"][number] }) {
  const areas = doc.shapes.filter((s) => s.kind === "area");
  const fromArea = itemPlace({ at: item.at }, areas);
  const places = [...new Set(areas.filter((s) => s.closed && s.location?.trim()).map((s) => s.location!.replace(/\s+/g, " ").trim()))];
  const pos = itemPosition(item, origin, corner);
  return (
    <div className="spge-fields">
      <div className="field">
        <label htmlFor="spge-place">Place</label>
        {fromArea ? (
          <p className="spge-static" id="spge-place">{fromArea} <span className="muted">(the area it stands in)</span></p>
        ) : places.length === 0 ? (
          <p className="spge-static muted" id="spge-place">Page 1 only. Give an area a location to offer a place.</p>
        ) : (
          <select id="spge-place" value={item.place ?? ""} disabled={!editable} onChange={(e) => onPlace(item.id, e.target.value || null)}>
            <option value="">Page 1 only</option>
            {places.map((p) => <option key={p} value={p}>{p}</option>)}
            {item.place && !places.includes(item.place) && <option value={item.place}>{item.place}</option>}
          </select>
        )}
      </div>
      <LengthField key={`x${item.id}`} id="spge-x" label="East of the corner" value={pos.x} disabled={!editable} onCommit={(x) => onPosition(item.id, { x, y: pos.y })} />
      <LengthField key={`y${item.id}`} id="spge-y" label="South of the corner" value={pos.y} disabled={!editable} onCommit={(y) => onPosition(item.id, { x: pos.x, y })} />
      <RotationField key={`r${item.id}`} value={item.rotation} disabled={!editable} onCommit={(deg) => onRotation([item.id], deg)} />
    </div>
  );
}

/** Feet and inches, as shown: a sign on the feet, inches to a tenth. */
function split(v: number) {
  const tenths = Math.round(Math.abs(v) * 120);
  const ft = Math.floor(tenths / 120);
  const inch = (tenths - ft * 120) / 10;
  return { ft: `${v < 0 && tenths > 0 ? "-" : ""}${ft}`, inch: String(inch) };
}

/** A length typed as feet and inches; applied on Enter or leaving the field. Inches of 12 or more turn it red (D-035). */
function LengthField({ id, label, value, disabled, onCommit }: { id: string; label: string; value: number; disabled: boolean; onCommit(v: number): void }) {
  const [draft, setDraft] = useState<{ ft: string; inch: string } | null>(null);
  const [bad, setBad] = useState(false);
  const shown = draft ?? split(value);
  const check = (d: { ft: string; inch: string }) => Number(d.inch || 0) < 12;
  function commit() {
    if (!draft) return;
    if (!check(draft)) return setBad(true);
    const neg = draft.ft.trim().startsWith("-");
    const f = Math.abs(Number(draft.ft.replace("-", "") || 0)) || 0;
    const i = Number(draft.inch || 0) || 0;
    setDraft(null);
    setBad(false);
    onCommit((neg ? -1 : 1) * (f + i / 12));
  }
  function set(d: { ft: string; inch: string }) {
    setDraft(d);
    if (bad && check(d)) setBad(false);
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    if (e.key === "Escape") { setDraft(null); setBad(false); e.currentTarget.blur(); }
  };
  return (
    <div className={`field${bad ? " bad" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <div className="spge-ftin" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit(); }}>
        <input id={id} inputMode="numeric" aria-label={`${label}, feet`} aria-invalid={bad} disabled={disabled} value={shown.ft} onKeyDown={keys}
          onChange={(e) => set({ ...shown, ft: e.target.value.replace(/[^\d-]/g, "").replace(/(?!^)-/g, "").slice(0, 5) })} />
        <span>ft</span>
        <input inputMode="decimal" aria-label={`${label}, inches`} aria-invalid={bad} disabled={disabled} value={shown.inch} onKeyDown={keys}
          onChange={(e) => set({ ...shown, inch: e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 4) })} />
        <span>in</span>
      </div>
      <span className="err">Inches must be under 12.</span>
    </div>
  );
}

function RotationField({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit(deg: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(Math.round(value * 10) / 10);
  function commit() {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() !== "" && Number.isFinite(Number(draft))) onCommit(Number(draft));
  }
  return (
    <div className="field">
      <label htmlFor="spge-rot">Rotation</label>
      <div className="spge-ftin">
        <input id="spge-rot" inputMode="decimal" disabled={disabled} value={shown} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } if (e.key === "Escape") { setDraft(null); e.currentTarget.blur(); } }}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 5))} />
        <span>°</span>
      </div>
    </div>
  );
}

/** Arrows that move the selection, for a phone (the arrow keys do the same with a keyboard). */
function NudgePad({ onNudge }: { onNudge(dx: number, dy: number, step: number): void }) {
  const [step, setStep] = useState(1);
  const arrow = (dx: number, dy: number, label: string, d: string) => (
    <button type="button" className="spge-nudge-btn" aria-label={`Move ${label}`} title={`Move ${label}`} onClick={() => onNudge(dx, dy, step)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>
    </button>
  );
  return (
    <div className="spge-nudge">
      <div className="spge-pad" role="group" aria-label="Move the selection">
        <span />{arrow(0, -1, "up", "M10 15V5M5 10l5-5 5 5")}<span />
        {arrow(-1, 0, "left", "M15 10H5M10 5l-5 5 5 5")}<span />{arrow(1, 0, "right", "M5 10h10M10 5l5 5-5 5")}
        <span />{arrow(0, 1, "down", "M10 5v10M5 10l5 5 5-5")}<span />
      </div>
      <div className="seg spge-seg" role="group" aria-label="Step">
        {STEPS.map((s) => (
          <button key={s.label} type="button" className={step === s.ft ? "on" : ""} aria-pressed={step === s.ft} onClick={() => setStep(s.ft)}>{s.label}</button>
        ))}
      </div>
    </div>
  );
}
