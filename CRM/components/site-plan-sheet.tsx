"use client";

/* The plan sheet (D-218, D-219): the salesperson's sketch drawn as a finished, printable site plan in the format of the client's "Orange Plant
   and Light Design" PDF. Several landscape pages: the whole property first, then one page per place named on the areas (Front Yard, Back
   Yard), each zoomed to its own areas. Only the customer's property is drawn, never the neighbourhood. Each page has the business's mark,
   the address and the page's title on the right, a groundcover schedule of its materials and measured sizes, and on the first page the
   products' pictures. The quote's schedules, which can run to many rows, are on a SCHEDULES page of their own at the end, so a printed
   page never runs past its sheet of paper (print fix of D-220). The same sheet is shown on the Site plan tab, on the customer's own site plan page
   (/plan/<token>) and in the work package. It carries no prices. Spec: CRM/docs/superpowers/specs/2026-12-09-site-plan-sheet-design.md. */

import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState } from "react";
import type { api } from "@/convex/_generated/api";
import { isLight } from "@/convex/crm/lib/sitePlanAssetStarter";
import { centroid, lotSides, worldPx, type LatLng } from "@/convex/crm/lib/sitePlanGeo";
import { quoteDate } from "@/lib/format";
import { FILLS, fillFor } from "@/lib/site-plan-fills";
import { fitBox, lightSize, pagePoints, pxPerFoot, SHEET_ASPECT, SHEET_ZOOM as Z, shownPages } from "@/lib/sheet-fit";
import { BusinessMark } from "./business-mark";
import { Icon } from "./icon";
import { FillPatterns } from "./site-plan-canvas";
import { EntranceMark, PlanSymbol, SymbolIcon } from "./site-plan-symbols";

export type SheetData = NonNullable<FunctionReturnType<typeof api.crm.clientSitePlan.get>>["sheet"];
export type DesignFile = NonNullable<FunctionReturnType<typeof api.crm.clientSitePlan.get>>["designs"][number];
type Page = SheetData["pages"][number];
type CountRow = Page["counts"]["shrubs"][number];

const sf = (n: number) => `${Math.round(n).toLocaleString("en-US")} SF`;

export function SitePlanSheet({ sheet, staffNote = false }: { sheet: SheetData; staffNote?: boolean }) {
  const areas = sheet.plan.shapes.filter((s) => s.kind === "area");
  const unmeasured = staffNote && areas.length > 0 && Object.keys(sheet.sizes).length === 0;
  const root = useRef<HTMLDivElement>(null);
  const shown = shownPages(sheet.pages, sheet.schedule.length);
  // Printing asks for a landscape letter page with no margin (so the browser prints no date, title or address in the margin) while the sheet
  // is shown on a page of its own (.sps-print); the page's padding is the sheet's own. The named @page rule did not take in Chrome. Other
  // pages that show the sheet, such as the work package, print their own way and are left alone.
  useEffect(() => {
    if (!root.current?.closest(".sps-print")) return;
    const style = document.createElement("style");
    style.textContent = "@page { size: letter landscape; margin: 0; }";
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
  return (
    <div className="sps-pages" ref={root}>
      {/* The schedules' material swatches, drawn once at a fixed scale. */}
      <svg className="sps-defs" width="0" height="0" aria-hidden="true"><FillPatterns k={1} prefix="sw-" /></svg>
      {unmeasured && <p className="sps-note no-print">Sizes appear once the areas are measured on the visit worksheet.</p>}
      {shown.map((p, i) =>
        p.kind === "plan" ? (
          <SheetPage key={p.page.title + i} sheet={sheet} page={p.page} index={i} count={shown.length} />
        ) : (
          <SchedulesPage key="schedules" sheet={sheet} title={p.title} index={i} count={shown.length} />
        ),
      )}
    </div>
  );
}

function SheetPage({ sheet, page, index, count }: { sheet: SheetData; page: Page; index: number; count: number }) {
  const first = index === 0;
  return (
    <section className="sps sps-page" aria-label={`Page ${index + 1} of ${count}: ${page.title}`}>
      <div className="sps-main">
        <SheetMap sheet={sheet} page={page} prefix={`p${index}-`} />
        {page.area?.picture && (
          <figure className="sps-areapic">
            {/* eslint-disable-next-line @next/next/no-img-element -- a stored file's signed URL */}
            <img src={page.area.picture.url} alt={`${page.title} with ${page.area.picture.grassName || "the new grass"}, an AI picture`} loading="lazy" />
            <figcaption>AI picture{page.area.picture.grassName ? ` · ${page.area.picture.grassName}` : ""} · for illustration only</figcaption>
          </figure>
        )}
        {first && sheet.photos.length > 0 && (
          <ul className="sps-photos">
            {sheet.photos.map((p) => (
              <li key={p.name}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a stored file's signed URL or a product photo path */}
                <img src={p.url} alt="" loading="lazy" />
                <span>{p.name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <aside className="sps-title">
        <TitleBlock sheet={sheet} title={page.title} />
        {page.area && <AreaDetails area={page.area} />}
        {page.groundcover.length > 0 && (
          <Schedule title="Groundcover schedule" heads={["Symbol", "Material", "Qty"]} widths={[24, 46, 30]}>
            {page.groundcover.map((g) => {
              const fill = fillFor(g.service);
              return (
                <tr key={g.service}>
                  <td className="sps-sym">{fill && <svg width="40" height="24" aria-hidden="true"><rect x="0.5" y="0.5" width="39" height="23" fill={`url(#sw-${fill})`} stroke="currentColor" /></svg>}</td>
                  <td>{g.service}</td>
                  <td className="num">
                    {g.size > 0 ? sf(g.size) : "—"}
                    {g.unmeasured > 0 && g.size > 0 && <div className="sps-small">+ {g.unmeasured} not measured</div>}
                  </td>
                </tr>
              );
            })}
          </Schedule>
        )}
        <ItemSchedule sheet={sheet} rows={page.counts.shrubs} title="Shrub schedule" />
        <ItemSchedule sheet={sheet} rows={page.counts.trees} title="Tree schedule" />
        <ItemSchedule sheet={sheet} rows={page.counts.features} title="Feature schedule" />
        <ItemSchedule sheet={sheet} rows={page.counts.lights} title="Lighting legend" />
        <Footer sheet={sheet} index={index} count={count} />
      </aside>
    </section>
  );
}

/** An area page's details (D-233): its letter, location, service and square feet, the drawn size marked as such until it is measured. */
function AreaDetails({ area }: { area: NonNullable<Page["area"]> }) {
  const fill = fillFor(area.service);
  return (
    <dl className="sps-block sps-areainfo">
      {area.letter && <div><dt>Area</dt><dd>{area.letter}</dd></div>}
      {area.location && <div><dt>Location</dt><dd>{area.location}</dd></div>}
      <div>
        <dt>Service</dt>
        <dd className="sps-areasvc">
          {fill && <svg width="28" height="16" aria-hidden="true"><rect x="0.5" y="0.5" width="27" height="15" fill={`url(#sw-${fill})`} stroke="currentColor" /></svg>}
          {area.service}
        </dd>
      </div>
      <div>
        <dt>Square feet</dt>
        <dd>{area.size > 0 ? sf(area.size) : "—"}{area.drawn && area.size > 0 && <span className="sps-small"> drawn, not yet measured</span>}</dd>
      </div>
    </dl>
  );
}

/** The quote's schedules (Turf, Pavers, Other items…), on a page of their own after the plan's pages, in columns across the drawing's side
 *  so a long list fits; only this page may run on to more sheets of paper when printed (print fix of D-220). */
function SchedulesPage({ sheet, title, index, count }: { sheet: SheetData; title: string; index: number; count: number }) {
  return (
    <section className="sps sps-page sps-more" aria-label={`Page ${index + 1} of ${count}: ${title}`}>
      <div className="sps-main sps-scheds">
        {sheet.schedule.map((g) => (
          <Schedule key={g.service} title={`${g.service} schedule`} heads={["Name", "Size", "Qty"]} widths={[40, 40, 20]}>
            {g.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.name}</td>
                <td>{l.description}</td>
                <td className="num">{l.quantity === null ? "—" : `${l.quantity.toLocaleString("en-US")}${l.unit && ` ${l.unit}`}`}</td>
              </tr>
            ))}
          </Schedule>
        ))}
      </div>
      <aside className="sps-title">
        <TitleBlock sheet={sheet} title={title} />
        <Footer sheet={sheet} index={index} count={count} />
      </aside>
    </section>
  );
}

/** The business's mark, the address and the page's title, at the top of every page's right column. */
function TitleBlock({ sheet, title }: { sheet: SheetData; title: string }) {
  return (
    <>
      <BusinessMark slug={sheet.business.slug} name={sheet.business.name} />
      <div className="sps-block sps-heading">
        {sheet.address && <div className="sps-addr">{sheet.address}</div>}
        <h3 className="sps-name">{title}</h3>
      </div>
    </>
  );
}

/** The page's footer: the client, the business's licence and contacts, the quote, north and the page number. In the column's flow, after
 *  its schedules, so it never sits on top of them. */
function Footer({ sheet, index, count }: { sheet: SheetData; index: number; count: number }) {
  return (
    <div className="sps-block sps-foot">
      <div className="sps-client">{sheet.clientName}</div>
      <div className="sps-small">
        {[sheet.business.license && `Lic #${sheet.business.license}`, sheet.business.phone, sheet.business.email].filter(Boolean).join(" · ")}
      </div>
      {sheet.quote && <div className="sps-small">Quote #{sheet.quote.number} · {quoteDate(sheet.quote.date)}</div>}
      <div className="sps-north" aria-label="North is up">
        <svg viewBox="0 0 24 32" width="18" height="24" aria-hidden="true"><path d="M12 2 L20 26 L12 20 L4 26 Z" /><text x="12" y="32" textAnchor="middle">N</text></svg>
        <span className="sps-small">Approximate layout, not a survey</span>
        <span className="sps-small sps-pageno">Page {index + 1} of {count}</span>
      </div>
    </div>
  );
}

/** A schedule as the Orange PDF draws it: a title over a ruled table. The last column is the quantity. */
function Schedule({ title, heads, widths, children }: { title: string; heads: string[]; widths: number[]; children: React.ReactNode }) {
  return (
    <div className="sps-sched-wrap">
      <div className="sps-sched-title">{title}</div>
      <table className="table sps-sched">
        <colgroup>{widths.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
        <thead><tr>{heads.map((h, i) => <th key={h} className={i === heads.length - 1 ? "num" : undefined}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** The placed items' schedule (D-220), as the PDF's Shrub schedule, Tree schedule and Lighting legend: the symbol, the name with the
 *  botanical name under it (a Pending selection in red), the size and the count. The legend leaves out the size column when no light has
 *  one, as the PDF's does. Rows whose item is missing from the list are skipped. */
function ItemSchedule({ sheet, rows, title }: { sheet: SheetData; rows: CountRow[]; title: string }) {
  const shown = rows.flatMap((r) => { const a = sheet.assets[r.assetId]; return a ? [{ ...r, a }] : []; });
  if (shown.length === 0) return null;
  const sized = shown.some((r) => r.a.size.trim() !== "");
  return (
    <Schedule
      title={title}
      heads={sized ? ["Symbol", "Botanical/common name", "Size", "Qty"] : ["Symbol", "Description", "Qty"]}
      widths={sized ? [18, 48, 20, 14] : [18, 66, 16]}
    >
      {shown.map(({ assetId, qty, a }) => (
        <tr key={assetId}>
          <td className="sps-sym"><SymbolIcon className="sps-symicon" symbol={a.symbol} color={a.color} /></td>
          <td>
            <div className={a.pending ? "sps-pending" : undefined}>{a.name}</div>
            {!a.pending && a.botanical && <div className="sps-botanical">{a.botanical}</div>}
          </td>
          {sized && <td>{a.size || "—"}</td>}
          <td className="num">{qty.toLocaleString("en-US")}</td>
        </tr>
      ))}
    </Schedule>
  );
}

/* ---- The map of one page ---- */

/** The property only (lot line with its side lengths, house, areas, driveway, property line): no neighbouring lots, buildings or streets
 *  (user, D-219). On a place's page the map is zoomed to its areas and items, and the rest of the property is faint. The placed items draw
 *  at their real spread (lights and transformers at 1 ft, never under 8 screen pixels); on the lighting page the plants are faint and the lights full (D-220). */
function SheetMap({ sheet, page, prefix }: { sheet: SheetData; page: Page; prefix: string }) {
  const { plan } = sheet;
  const focus = page.areaIds;
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The observer's own measure: some browsers give an <svg> no clientWidth (review of D-218).
    const watch = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width || 600));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const px = (p: LatLng) => worldPx(p, Z);
  const box = fitBox(pagePoints(plan, page).map(px), SHEET_ASPECT)!;
  /** One "screen pixel" of a 600 px wide map, so text and lines keep their size on every page whatever its scale; on a narrower screen
   *  (a phone) one real pixel, so the labels stay readable. */
  const k = box.w / Math.min(600, width);
  const path = (points: LatLng[], closed: boolean) =>
    points.map((p, i) => { const q = px(p); return `${i ? "L" : "M"}${(q.x - box.x).toFixed(1)} ${(q.y - box.y).toFixed(1)}`; }).join(" ") + (closed ? " Z" : "");
  const at = (p: LatLng) => { const q = px(p); return { x: q.x - box.x, y: q.y - box.y }; };
  const inside = (q: { x: number; y: number }) => q.x > 0 && q.x < box.w && q.y > 0 && q.y < box.h;
  const sides = plan.parcel ? lotSides(plan.parcel.points, true).filter((s) => s.feet >= 8) : [];
  const areas = plan.shapes.filter((s) => s.kind === "area");
  return (
    <svg ref={ref} className="sps-map" viewBox={`0 0 ${box.w.toFixed(1)} ${box.h.toFixed(1)}`} role="img" aria-label={focus ? "Map of this part of the property" : "Map of the property"}>
      <FillPatterns k={k} prefix={prefix} />
      <rect className="sp-paper" width={box.w} height={box.h} />
      {plan.parcel && <path className="sps-lot" d={path(plan.parcel.points, true)} strokeWidth={1.6 * k} />}
      {plan.house && <path className="sps-house" d={path(plan.house, true)} strokeWidth={1.4 * k} />}
      {plan.shapes.map((s) => {
        const faint = focus !== null && !focus.includes(s.id);
        const fill = s.kind === "area" ? fillFor(s.service) : null;
        const edge = fill ? FILLS.find((f) => f.id === fill)?.color : undefined;
        return (
          <path
            key={s.id}
            className={`sps-shape ${s.kind}${faint ? " faint" : ""}`}
            d={path(s.points, s.closed)}
            strokeWidth={(s.kind === "area" ? 1.4 : 1.2) * k}
            strokeDasharray={s.kind === "property" ? `${8 * k} ${6 * k}` : undefined}
            fill={s.kind === "area" && s.closed ? (fill ? `url(#${prefix}${fill})` : "none") : undefined}
            stroke={edge}
          />
        );
      })}
      <PlacedItems sheet={sheet} page={page} at={at} k={k} />
      {plan.entrance && (() => {
        // The property's entrance (D-240), so the crew knows front from back.
        const q = at(plan.entrance.at);
        return inside(q) ? <EntranceMark x={q.x} y={q.y} angle={plan.entrance.angle} k={k} /> : null;
      })()}
      <g className="sp-labels">
        {sides.map((s, i) => {
          const a = at(s.from), b = at(s.to), m = at(s.at);
          if (!inside(m)) return null;
          let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
          if (angle > 90) angle -= 180;
          if (angle < -90) angle += 180;
          return <text key={`side${i}`} className="sp-dim" x={m.x} y={m.y} fontSize={11 * k} strokeWidth={3 * k} transform={`rotate(${angle.toFixed(1)} ${m.x.toFixed(1)} ${m.y.toFixed(1)})`}>{`PL ${Math.round(s.feet)}'`}</text>;
        })}
        {areas.filter((s) => focus === null || focus.includes(s.id)).map((s) => {
          const q = at(centroid(s.points));
          const size = sheet.sizes[s.id];
          // The whole property names each area as on the worksheet; a place's page names its material, as the PDF does.
          const name = focus ? (s.service ?? "").toUpperCase() : (plan.labels[s.id] ?? "");
          return (
            <g key={s.id}>
              {name && <text className="sp-label sps-area" x={q.x} y={q.y - (size ? 8 * k : 0)} fontSize={12 * k} strokeWidth={3 * k}>{name}</text>}
              {size ? <text className="sp-label sps-area" x={q.x} y={q.y + (name ? 8 * k : 0)} fontSize={12 * k} strokeWidth={3 * k}>{`AREA = ${sf(size)}`}</text> : null}
            </g>
          );
        })}
        {plan.shapes.filter((s) => s.kind === "driveway" && (focus === null || focus.includes(s.id))).map((s) => {
          const q = at(centroid(s.points));
          return <text key={s.id} className="sp-label" x={q.x} y={q.y} fontSize={11 * k} strokeWidth={3 * k}>Driveway</text>;
        })}
      </g>
    </svg>
  );
}

/** The office's final designs (D-218), under the sheet: a picture is shown, a PDF is a link. With `onRemove` (the office's Sheet view, for
 *  people who can edit) each has a small remove button, which the caller confirms. */
export function FinalDesigns<D extends DesignFile>({ designs, onRemove }: { designs: D[]; onRemove?: (d: D) => void }) {
  if (designs.length === 0) return null;
  const link = (d: D) =>
    d.contentType.startsWith("image/") ? (
      // eslint-disable-next-line @next/next/no-img-element -- a stored file's signed URL, not a static asset
      <a key={d.id} href={d.url} target="_blank" rel="noreferrer"><img src={d.url} alt={d.name} /></a>
    ) : (
      <a key={d.id} className="sps-file" href={d.url} target="_blank" rel="noreferrer"><Icon name="file" size={20} />{d.name}</a>
    );
  return (
    <div className="sps-designs">
      <h3>Final design</h3>
      {designs.map((d) =>
        onRemove ? (
          <div key={d.id} className="sps-design sp-in">
            {link(d)}
            <button type="button" className="icon-btn sps-design-del no-print" aria-label={`Remove ${d.name}`} title="Remove" onClick={() => onRemove(d)}><Icon name="trash" size={20} /></button>
          </div>
        ) : link(d),
      )}
    </div>
  );
}

/** The page's placed items, big trees first so shrubs and lights sit on top of them. An item whose list row is missing is skipped. */
function PlacedItems({ sheet, page, at, k }: { sheet: SheetData; page: Page; at: (p: LatLng) => { x: number; y: number }; k: number }) {
  const ft = pxPerFoot(sheet.plan.center.lat);
  const mine = page.itemIds ? new Set(page.itemIds) : null;
  const drawn = sheet.plan.items
    .flatMap((it) => { const a = sheet.assets[it.assetId]; return a ? [{ it, a, light: isLight(a.kind) }] : []; })
    .sort((p, q) => Number(p.light) - Number(q.light) || q.a.spread - p.a.spread);
  if (drawn.length === 0) return null;
  return (
    <g className="sps-items">
      {drawn.map(({ it, a, light }) => {
        const q = at(it.at);
        const faint = (mine !== null && !mine.has(it.id)) || (page.kind === "lighting" && !light);
        return <PlanSymbol key={it.id} symbol={a.symbol} color={a.color} size={light ? lightSize(ft, k) : a.spread * ft} rotation={it.rotation} x={q.x} y={q.y} faint={faint} />;
      })}
    </g>
  );
}
