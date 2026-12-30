"use client";

/* A line's Name box that suggests the price list as you type, as Jobber's does (Sal's feedback of 2026-12-29, D-259 item 1). Used by the
   quote builder's lines and the request and job lines. An accessible combobox (ARIA 1.2 list autocomplete): focusing it shows the first
   items, typing narrows them, the arrows, Home, End, Enter and Escape steer it, and a tap picks. What is typed stays allowed. The list sits
   under the field and is kept above a phone's keyboard (the visual viewport) as far as it can be. Styles: app/line-suggest.css.
   Product types (Sal's feedback, D-260): an empty box first lists the price list's product types; picking one lists its items (typing then
   narrows within it, "All product types" goes back), and typed matches show under their types' headings. */

import { useQuery } from "convex/react";
import { Fragment, useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { money } from "@/lib/format";
import { groupByType, moveActive, rankSuggestions, suggestionPrice, type Suggestion } from "@/lib/line-suggest";
import { Icon } from "./icon";
import "@/app/line-suggest.css";

/** How many suggestions show at once; typing narrows them. */
const SHOWN = 50;
/** The exit animation's length (D-037), kept in step with app/line-suggest.css. */
const CLOSE_MS = 140;

export type SuggestSource = { businessId: Id<"businesses">; clientId?: Id<"clients">; from: "requests" | "quotes" | "jobs" };

export function NameSuggest({ id, value, onChange, onPick, source, maxLength, invalid, disabled }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (item: Suggestion) => void;
  source: SuggestSource;
  maxLength: number;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [active, setActive] = useState(-1);
  const [maxHeight, setMaxHeight] = useState(300);
  // The product type being browsed; null: all of them.
  const [type, setType] = useState<string | null>(null);
  // A short pause in typing before the next search, so each key press does not wait on the server.
  const search = useDeferredValue(value);
  const results = useQuery(api.crm.lineService.suggest, open ? { businessId: source.businessId, ...(source.clientId ? { clientId: source.clientId } : {}), search, from: source.from, ...(type ? { productType: type } : {}) } : "skip");
  const types = useQuery(api.crm.lineService.productTypes, open ? { businessId: source.businessId, from: source.from } : "skip");
  // An empty box with no type chosen lists the types, when the business's list has them.
  const browsing = type === null && value.trim() === "" && types !== undefined && types.length > 1;
  const ranked = results === undefined ? undefined : rankSuggestions(results, value).slice(0, SHOWN);
  const items = ranked === undefined ? undefined : type ? ranked.map((item) => ({ item, heading: null })) : groupByType(ranked);
  // What the arrows move through: the types, or "All product types" (while one is chosen) and the items.
  type Entry = { kind: "type"; name: string; count: number } | { kind: "back" } | { kind: "item"; item: Suggestion; heading: string | null };
  const entries: Entry[] | undefined = browsing
    ? types!.map((t) => ({ kind: "type" as const, name: t.name, count: t.count }))
    : items === undefined ? undefined : [...(type ? [{ kind: "back" as const }] : []), ...items.map((x) => ({ kind: "item" as const, ...x }))];
  // Once the box holds exactly one item's name (just picked), the list stays shut.
  const exact = !browsing && results !== undefined && results.length > 0 && ranked !== undefined && ranked.length === 0;
  const shown = open && !disabled && !exact && (entries === undefined || entries.length > 0 || value.trim() !== "");
  const mounted = shown || closing;

  function close() {
    if (!open) return;
    setOpen(false);
    setActive(-1);
    setClosing(true);
  }

  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(() => setClosing(false), CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [closing]);

  // The list never runs under a phone's keyboard: it is as tall as the room left below the field in the visual viewport, at least 160 px,
  // and once the keyboard is up it is scrolled into view.
  useLayoutEffect(() => {
    if (!shown) return;
    const fit = () => {
      const box = input.current?.getBoundingClientRect();
      if (!box) return;
      const vv = window.visualViewport;
      const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      setMaxHeight(Math.max(160, Math.min(300, Math.floor(bottom - box.bottom - 16))));
      const l = list.current?.getBoundingClientRect();
      if (l && l.bottom > bottom) list.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    fit();
    window.visualViewport?.addEventListener("resize", fit);
    return () => window.visualViewport?.removeEventListener("resize", fit);
  }, [shown]);

  // The highlighted option stays in view while the arrows move it.
  useEffect(() => {
    if (active < 0) return;
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function pick(item: Suggestion) {
    onPick(item);
    setType(null);
    close();
  }

  /** A type, or "All product types": the list changes in place and the box keeps the focus. */
  function choose(e: Entry) {
    if (e.kind === "item") return pick(e.item);
    setType(e.kind === "type" ? e.name : null);
    setActive(-1);
    list.current?.scrollTo({ top: 0 });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const count = entries?.length ?? 0;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((a) => moveActive(a, count, e.key));
    } else if ((e.key === "Home" || e.key === "End") && open && active >= 0) {
      e.preventDefault();
      setActive((a) => moveActive(a, count, e.key));
    } else if (e.key === "Enter" && open && active >= 0 && entries?.[active]) {
      e.preventDefault();
      choose(entries[active]);
    } else if (e.key === "Escape" && shown) {
      // Only the list closes, not a dialog the form is in.
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      close();
    } else if (e.key === "Tab") {
      close();
    }
  }

  const optionId = (i: number) => `${listId}-o${i}`;
  return (
    <div className="ns">
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
        aria-invalid={invalid}
        autoComplete="off"
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(e) => { onChange(e.target.value); setActive(-1); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      {mounted && (
        <ul ref={list} id={listId} role="listbox" aria-label="Products and services" className={`ns-list${shown ? "" : " closing"}`} style={{ maxHeight }}>
          {entries === undefined ? (
            [70, 55, 62].map((w, i) => (
              <li key={i} className="ns-sk" aria-hidden="true"><span className="sk" style={{ width: `${w}%`, height: 14 }} /><span className="sk" style={{ width: 80, height: 12 }} /></li>
            ))
          ) : entries.length === 0 ? (
            <li className="menu-empty" role="presentation">{type ? `Nothing in ${type} matches.` : "No match in the price list."} What you type is kept as the name.</li>
          ) : (
            entries.map((en, i) => {
              const common = {
                id: optionId(i), "data-i": i, role: "option" as const, "aria-selected": i === active,
                // Picking happens before the field loses focus, so the list is still there to be tapped.
                onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
                onMouseMove: () => { if (active !== i) setActive(i); },
                onClick: () => choose(en),
              };
              if (en.kind === "type") return (
                <li key={`t:${en.name}`} {...common} className={`ns-opt ns-type${i === active ? " active" : ""}`}>
                  <span>{en.name}</span>
                  <small>{en.count} item{en.count === 1 ? "" : "s"}</small>
                  <Icon name="chevright" size={18} />
                </li>
              );
              if (en.kind === "back") return (
                <li key="back" {...common} className={`ns-opt ns-back${i === active ? " active" : ""}`}>
                  <span><Icon name="chevleft" size={18} />All product types</span>
                  <small>{type}</small>
                </li>
              );
              return (
                <Fragment key={en.item.name}>
                  {en.heading && <li className="ns-group" role="presentation">{en.heading}</li>}
                  <li {...common} className={`ns-opt${i === active ? " active" : ""}`}>
                    <span>{en.item.name}</span>
                    <small>{suggestionPrice(en.item, money)}</small>
                  </li>
                </Fragment>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
