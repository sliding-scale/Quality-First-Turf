"use client";

/* Content for the filter popovers (D-041): a searchable list, and a date range picker.
   Open them with useUI().popover(anchor, (close) => <FilterMenu ... close={close} />, { className: "filter" }). */

import { useEffect, useRef, useState } from "react";
import { RANGE_OPTIONS, type DateRange, type RangeKey } from "@/lib/dates";
import { Icon } from "./icon";
import { useUI } from "./ui-provider";

export type FilterOption = { label: string; dot?: string; count?: number; /** Not available yet: shown greyed and cannot be chosen. */ disabled?: boolean };

/** A search box above a scrolling list. The selected option gets a tick; options may have a coloured dot and a count. */
export function FilterMenu({ placeholder, options, selected, onSelect, close }: {
  placeholder: string;
  options: FilterOption[];
  selected: string;
  onSelect: (label: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  return (
    <>
      <input ref={input} className="menu-search" type="search" placeholder={placeholder} aria-label={placeholder} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="menu-list" role="listbox" aria-label={placeholder}>
        {shown.length ? (
          shown.map((o) => (
            <button
              key={o.label}
              type="button"
              role="option"
              aria-selected={o.label === selected}
              className="opt"
              disabled={o.disabled}
              onClick={() => {
                close();
                onSelect(o.label);
              }}
            >
              {o.dot && <span className="dot" style={{ background: o.dot }} />}
              <span>{o.label}{o.count !== undefined && ` (${o.count})`}</span>
              {o.label === selected && <Icon name="check" size={22} className="tick" />}
            </button>
          ))
        ) : (
          <div className="menu-empty">No matches</div>
        )}
      </div>
    </>
  );
}

/** The list of date ranges, in the same look as the Status filter (user, 2026-12-08). Custom range opens a pop-up with two dates. */
export function DateRangeMenu({ value, onChange, close }: { value: DateRange; onChange: (r: DateRange) => void; close: () => void }) {
  const { dialog } = useUI();

  function pick(k: RangeKey) {
    close();
    if (k === "custom") {
      dialog("Custom range", (done) => <CustomRange value={value} onApply={(r) => { done(); onChange(r); }} />);
      return;
    }
    onChange({ key: k });
  }

  return (
    <div className="menu-list" role="listbox" aria-label="Date range">
      {RANGE_OPTIONS.map((o) => (
        <button key={o.key} type="button" role="option" aria-selected={o.key === value.key} className="opt" onClick={() => pick(o.key)}>
          <span>{o.label}{o.key === "custom" && value.key === "custom" ? `: ${rangeText(value)}` : ""}</span>
          {o.key === value.key && <Icon name="check" size={22} className="tick" />}
        </button>
      ))}
    </div>
  );
}

const rangeText = (r: DateRange) => (r.from && r.to ? `${r.from} to ${r.to}` : r.from ? `from ${r.from}` : r.to ? `until ${r.to}` : "");

/** The Custom range pop-up: From and To, then Apply. Red only after Apply is pressed (D-035). */
function CustomRange({ value, onApply }: { value: DateRange; onApply: (r: DateRange) => void }) {
  const [from, setFrom] = useState(value.key === "custom" ? (value.from ?? "") : "");
  const [to, setTo] = useState(value.key === "custom" ? (value.to ?? "") : "");
  const [tried, setTried] = useState(false);
  const problem = !from && !to ? "Choose a start date, an end date, or both." : from && to && from > to ? "The start date must be on or before the end date." : "";
  const bad = tried && !!problem;

  function apply() {
    setTried(true);
    if (problem) return;
    onApply({ key: "custom", from, to });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); apply(); }} noValidate>
      <div className="frow" style={{ ["--n" as string]: 2, marginTop: 16 }}>
        <div className={`field${bad ? " bad" : ""}`}>
          <label htmlFor="dr-from">From</label>
          <input id="dr-from" type="date" value={from} max={to || undefined} aria-invalid={bad} autoFocus onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className={`field${bad ? " bad" : ""}`}>
          <label htmlFor="dr-to">To</label>
          <input id="dr-to" type="date" value={to} min={from || undefined} aria-invalid={bad} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="dr-err" role={bad ? "alert" : undefined}>{bad ? problem : ""}</div>
      <div className="modal-foot">
        <button type="submit" className="btn primary">Apply</button>
      </div>
    </form>
  );
}
