"use client";

/* The quote as the client wants it to read (their estimate design, 2026-11-29): the business and its logo, who it is billed and shipped to,
   the lines as a numbered table, the total, and who accepted it. Used by the quote's own page, the customer's link and their printouts. The
   condensed view on the project's Quotes tab is quote-content.tsx. */

import Image from "next/image";
import type { ReactNode } from "react";
import { brandLogo } from "@/lib/brand";
import { moneyCents, quoteDate } from "@/lib/format";
import { Icon } from "./icon";

type Place = { street1: string; street2: string; city: string; state: string; zip: string };
type Section = "details" | "intro" | "lines" | "message" | "contract";

export type EstimateLine = {
  id: string; kind: "item" | "text"; name: string; description: string; imageUrl: string | null; visitPhotos: { id: string; url: string }[];
  /** null: hidden from this reader (the quote's client view settings). */
  quantity: number | null; unitPriceCents: number | null; totalCents?: number | null;
  optional: boolean; selected: boolean;
};

export type EstimateData = {
  business: { name: string; slug: string; phone: string; email: string; website: string; address: string; license: string };
  number: number; title: string; createdAt: number; clientName: string; billTo: Place; shipTo: Place;
  introHeading: string; introText: string; introImageUrl: string | null;
  lines: EstimateLine[];
  totals: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number; depositCents: number; depositCollectedCents?: number; depositOutstandingCents?: number } | null;
  discountPercent?: number; taxPercent?: number; depositPercent?: number;
  depositCollectedAt?: number | null; depositProofUrl?: string | null; depositProofName?: string | null;
  attachments: { name: string; url: string | null }[];
  clientMessage: string; contract: string; disclaimers: { title: string; text: string }[];
  signedBy: string | null; signatureUrl: string | null; acceptedAt: number | null;
  /** The company's signature (D-170). */
  countersignedBy?: string | null; countersignatureUrl?: string | null; countersignedAt?: number | null;
};

const addressLines = (p: Place) => [p.street1, p.street2, [p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean);
const ALL = { quantities: true, unitPrices: true, lineTotals: true };

const amountOf = (l: EstimateLine) => (l.totalCents !== undefined ? l.totalCents : l.quantity === null || l.unitPriceCents === null ? null : Math.round(l.quantity * l.unitPriceCents));

export function EstimateDocument({ q, pencil = () => null, onPhoto, clientLink, show = ALL, tick }: {
  q: EstimateData;
  /** The staff page's edit button for a section, if the person may edit. */
  pencil?: (section: Section, label: string) => ReactNode;
  /** Opens a photo in the page's viewer. Left out: a photo opens by itself. */
  onPhoto?: (url: string) => void;
  /** The client's name as the staff page links it. */
  clientLink?: ReactNode;
  /** Which columns this reader sees. */
  show?: { quantities: boolean; unitPrices: boolean; lineTotals: boolean };
  /** The customer's tick box for an optional line. Left out: the line only says whether it is included. */
  tick?: (line: EstimateLine) => ReactNode;
}) {
  const b = q.business;
  const logo = brandLogo(b.slug);
  const site = addressLines(q.shipTo);
  const photo = (url: string, alt: string, className: string, width: number, height: number) => {
    // A signed storage address, so Next's image optimiser is not used.
    const picture = <Image src={url} alt="" width={width} height={height} unoptimized />;
    return onPhoto
      ? <button key={url} type="button" className={`${className} photo-btn`} aria-label={`View photo: ${alt}`} onClick={() => onPhoto(url)}>{picture}</button>
      : <a key={url} className={`${className} photo-btn`} aria-label={`View photo: ${alt}`} href={url} target="_blank" rel="noreferrer">{picture}</a>;
  };
  const numbers = [show.quantities, show.unitPrices, show.lineTotals].filter(Boolean).length;
  const t = q.totals;

  return (
    <article className="est" aria-label={`Estimate ${q.number}`}>
      <header className="est-head">
        <div className="est-from">
          <h2>ESTIMATE</h2>
          <div className="est-cols">
            <div>
              <b>{b.name}{b.license ? ` (Lic #${b.license})` : ""}</b>
              {b.address.split("\n").filter(Boolean).map((l) => <div key={l}>{l}</div>)}
            </div>
            <div>
              {b.email && <div>{b.email}</div>}
              {b.phone && <div>{b.phone}</div>}
              {b.website && <div>{b.website.replace(/^https?:\/\//i, "")}</div>}
            </div>
          </div>
        </div>
        <Image className="est-logo" src={logo.src} alt={`${b.name} logo`} width={logo.width * 3} height={logo.height * 3} priority />
      </header>

      <div className="est-band">
        <div className="est-subject">
          <p>{clientLink ?? q.clientName}: {q.title}{site.length ? ` - ${site.join(", ")}` : ""}</p>
          {pencil("details", "Edit quote details")}
        </div>
        <div className="est-cols">
          <div>
            <h3>Bill to</h3>
            <div>{q.clientName}</div>
            {addressLines(q.billTo).map((l) => <div key={l}>{l}</div>)}
          </div>
          <div>
            <h3>Ship to</h3>
            <div>{q.clientName}</div>
            {site.map((l) => <div key={l}>{l}</div>)}
          </div>
        </div>
        <div className="est-details">
          <h3>Estimate details</h3>
          <div>Estimate no.: {q.number}</div>
          <div>Estimate date: {quoteDate(q.createdAt)}</div>
        </div>
      </div>

      <div className="est-body">
        {(q.introHeading || q.introText || q.introImageUrl || pencil("intro", "Edit introduction")) && (
          <section className={`est-extra${q.introHeading || q.introText || q.introImageUrl ? "" : " blank"}`}>
            <div className="est-title"><h3>Introduction</h3>{pencil("intro", "Edit introduction")}</div>
            {q.introImageUrl && photo(q.introImageUrl, q.introHeading || "Introduction", "est-hero", 640, 360)}
            {q.introHeading && <h4>{q.introHeading}</h4>}
            {q.introText && <p>{q.introText}</p>}
          </section>
        )}

        <div className="est-linehead">{pencil("lines", "Edit products and services")}</div>
        <table className="est-table">
          <colgroup><col style={{ width: 36 }} /><col style={{ width: 80 }} /><col style={{ width: "26%" }} /><col />{show.quantities && <col style={{ width: 70 }} />}{show.unitPrices && <col style={{ width: 110 }} />}{show.lineTotals && <col style={{ width: 120 }} />}</colgroup>
          <thead><tr><th>#</th><th aria-label="Picture" /><th>Product/service</th><th>Description</th>{show.quantities && <th className="num">Qty</th>}{show.unitPrices && <th className="num">Rate</th>}{show.lineTotals && <th className="num">Amount</th>}</tr></thead>
          <tbody>
            {q.lines.map((l, i) => {
              const n = q.lines.slice(0, i + 1).filter((x) => x.kind !== "text").length;
              if (l.kind === "text") return <tr key={l.id} className="est-textrow"><td /><td /><td colSpan={2 + numbers}>{l.name}</td></tr>;
              const photos = [...(l.imageUrl ? [l.imageUrl] : []), ...l.visitPhotos.map((p) => p.url)];
              return (
                <tr key={l.id} className={l.optional && !l.selected ? "off" : undefined}>
                  <td data-label="#">{n}.</td>
                  <td className="est-pics">{photos.length > 0 && <div className="est-photos">{photos.map((u) => photo(u, l.name, "est-photo", 56, 56))}</div>}</td>
                  <td className="est-name">
                    <b>{l.name}</b>
                    {l.optional && (tick ? tick(l) : <small><span className={`qbox${l.selected ? " on" : ""}`} aria-hidden="true">{l.selected && <Icon name="check" size={14} />}</span> Optional{l.selected ? ", included" : ", not included"}</small>)}
                  </td>
                  <td className="est-desc">{l.description}</td>
                  {show.quantities && <td className="num" data-label="Qty">{l.quantity}</td>}
                  {show.unitPrices && <td className="num" data-label="Rate">{l.unitPriceCents === null ? "" : moneyCents(l.unitPriceCents)}</td>}
                  {show.lineTotals && <td className="num" data-label="Amount">{amountOf(l) === null ? "" : moneyCents(amountOf(l)!)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>

        {t && (
          <dl className="est-totals">
            {(t.discountCents > 0 || t.taxCents > 0) && <div><dt>Subtotal</dt><dd>{moneyCents(t.subtotalCents)}</dd></div>}
            {t.discountCents > 0 && <div><dt>Discount{q.discountPercent ? ` (${q.discountPercent}%)` : ""}</dt><dd>-{moneyCents(t.discountCents)}</dd></div>}
            {t.taxCents > 0 && <div><dt>Tax{q.taxPercent ? ` (${q.taxPercent}%)` : ""}</dt><dd>{moneyCents(t.taxCents)}</dd></div>}
            <div className="grand"><dt>Total</dt><dd>{moneyCents(t.totalCents)}</dd></div>
            {t.depositCents > 0 && (
              <>
                <div><dt>Required deposit{q.depositPercent ? ` (${q.depositPercent}%)` : ""}</dt><dd>{moneyCents(t.depositCents)}</dd></div>
                {!!t.depositCollectedCents && (
                  <div>
                    <dt>Deposit collected{q.depositCollectedAt ? ` · ${quoteDate(q.depositCollectedAt)}` : ""}{q.depositProofUrl && <> · <a href={q.depositProofUrl} target="_blank" rel="noreferrer">{q.depositProofName ?? "Proof"}</a></>}</dt>
                    <dd>-{moneyCents(t.depositCollectedCents)}</dd>
                  </div>
                )}
                {t.depositOutstandingCents !== undefined && <div><dt>Outstanding deposit</dt><dd>{moneyCents(t.depositOutstandingCents)}</dd></div>}
              </>
            )}
          </dl>
        )}

        {q.attachments.length > 0 && (
          <ul className="qp-files" aria-label="Attachments">
            {q.attachments.map((a) => (<li key={a.url ?? a.name}><Icon name="file" size={20} /><a href={a.url ?? undefined} target="_blank" rel="noreferrer">{a.name}</a></li>))}
          </ul>
        )}

        {(q.clientMessage || pencil("message", "Edit client message")) && (
          <section className={`est-extra${q.clientMessage ? "" : " blank"}`}>
            <div className="est-title"><h3>Client Message</h3>{pencil("message", "Edit client message")}</div>
            <p>{q.clientMessage || "No message."}</p>
          </section>
        )}
        {(q.contract || q.disclaimers.length > 0 || pencil("contract", "Edit contract / disclaimer")) && (
          <section className={`est-extra${q.contract || q.disclaimers.length > 0 ? "" : " blank"}`}>
            <div className="est-title"><h3>Contract / Disclaimer</h3>{pencil("contract", "Edit contract / disclaimer")}</div>
            {(q.contract || q.disclaimers.length === 0) && <p>{q.contract || "No contract."}</p>}
            {q.disclaimers.map((d) => <div key={d.title}><h4>{d.title}</h4><p>{d.text}</p></div>)}
          </section>
        )}

        <div className="est-accept">
          <div><b>Accepted date</b><span>{q.acceptedAt ? quoteDate(q.acceptedAt) : ""}</span></div>
          <div>
            <b>Accepted by</b>
            <span>
              {q.signatureUrl ? <Image src={q.signatureUrl} alt={q.signedBy ? `Signature of ${q.signedBy}` : "Signature"} width={180} height={90} unoptimized /> : null}
              {q.signedBy ?? ""}
            </span>
          </div>
          {(q.countersignedAt || q.signatureUrl) && (
            <>
              <div><b>Company signed date</b><span>{q.countersignedAt ? quoteDate(q.countersignedAt) : ""}</span></div>
              <div>
                <b>Signed for {q.business.name || "the company"}</b>
                <span>
                  {q.countersignatureUrl ? <Image src={q.countersignatureUrl} alt={q.countersignedBy ? `Signature of ${q.countersignedBy}` : "Company signature"} width={180} height={90} unoptimized /> : null}
                  {q.countersignedBy ?? (q.signatureUrl ? "Waiting for the company's signature" : "")}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
