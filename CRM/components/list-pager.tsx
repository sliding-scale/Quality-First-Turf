"use client";

/* The pager under a list (rows per page, "1–10 of 42", page numbers), the same as on Clients, Quotes and the other lists.
   For a list that is already loaded in full and is cut into pages in the browser (the Tasks page, user 2026-12-08). */

import { Icon } from "./icon";

export const PAGE_SIZES = [10, 25, 50, 100] as const;

/** The page a list shows, kept inside its range when the list gets shorter. */
export function pageOf<T>(rows: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page), pages);
  return { pages, current, shown: rows.slice((current - 1) * size, current * size) };
}

export function ListPager({ id, total, page, pages, size, onPage, onSize }: {
  id: string;
  total: number;
  page: number;
  pages: number;
  size: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}) {
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const numbers = [...new Set([1, pages, page, page - 1, page + 1])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return (
    <div className="pager">
      <div className="left">
        <label htmlFor={id}>Rows per page</label>
        <select id={id} aria-label="Rows per page" value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span>{from}–{to} of {total}</span>
      </div>
      <div className="right pages">
        <button type="button" className="pg" disabled={page === 1} aria-label="Previous page" onClick={() => onPage(page - 1)}><Icon name="chevleft" size={20} /></button>
        {numbers.map((n, i) => (
          <span key={n} style={{ display: "contents" }}>
            {i > 0 && n - numbers[i - 1] > 1 && <span className="gap">…</span>}
            <button type="button" className={`pg${n === page ? " current" : ""}`} aria-current={n === page ? "page" : undefined} onClick={() => onPage(n)}>{n}</button>
          </span>
        ))}
        <button type="button" className="pg" disabled={page === pages} aria-label="Next page" onClick={() => onPage(page + 1)}><Icon name="chevright" size={20} /></button>
      </div>
    </div>
  );
}
