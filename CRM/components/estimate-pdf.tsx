"use client";

/* The quote as a PDF file (Sal's feedback of 2026-12-30, D-260): the same estimate design as estimate-document.tsx, drawn with @react-pdf so the
   file is real text, not a picture of the page. Only lib/estimate-pdf.ts loads this file, when someone asks for the PDF, so the library stays out
   of every page's bundle. Pictures arrive already turned into data addresses (lib/estimate-pdf.ts), as the library cannot read every format. */

import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { moneyCents, quoteDate } from "@/lib/format";
import type { EstimateData, EstimateLine } from "./estimate-document";

type Place = EstimateData["billTo"];
export type PdfShow = { quantities: boolean; unitPrices: boolean; lineTotals: boolean };
/** Each picture's address as the PDF can read it; a picture missing from the map is left out. */
export type PdfPictures = Map<string, string>;

// Words are never broken with a hyphen ("Ser-vices"): a long word moves whole to the next line.
Font.registerHyphenationCallback((word) => [word]);

const GREEN = "#6fb544";
const BAND = "#f3f9f0";
const INK = "#333b37";
const LINE = "#e3e6e4";
const MUTED = "#6b746f";

const s = StyleSheet.create({
  page: { fontFamily: "Helvetica", fontSize: 9.5, color: INK, paddingTop: 32, paddingBottom: 48 },
  head: { flexDirection: "row", justifyContent: "space-between", paddingTop: 4, paddingHorizontal: 40, paddingBottom: 24 },
  h2: { fontFamily: "Helvetica-Bold", fontSize: 20, color: GREEN, marginBottom: 8 },
  cols: { flexDirection: "row", gap: 28 },
  col: { flexGrow: 1, flexBasis: 0 },
  fromLine: { marginBottom: 3 },
  bold: { fontFamily: "Helvetica-Bold" },
  logo: { objectFit: "contain" },
  band: { backgroundColor: BAND, paddingHorizontal: 40, paddingVertical: 18 },
  bandLine: { marginBottom: 2 },
  subject: { color: GREEN, fontSize: 13, marginBottom: 8 },
  h3: { fontFamily: "Helvetica-Bold", fontSize: 10, marginBottom: 4 },
  details: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#cfd8d2", borderTopStyle: "dashed" },
  body: { paddingHorizontal: 40, paddingTop: 16 },
  section: { marginVertical: 12 },
  h4: { fontFamily: "Helvetica-Bold", fontSize: 10, marginTop: 6, marginBottom: 3 },
  hero: { maxWidth: 320, maxHeight: 200, objectFit: "contain", marginBottom: 6 },
  thead: { flexDirection: "row", borderBottomWidth: 1.5, borderBottomColor: LINE, paddingVertical: 7 },
  row: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: LINE, paddingVertical: 8 },
  textRow: { paddingVertical: 8, paddingLeft: 24, fontFamily: "Helvetica-Bold", borderBottomWidth: 0.75, borderBottomColor: LINE },
  off: { opacity: 0.55 },
  cNum: { width: 22 },
  cName: { width: "28%", paddingRight: 8 },
  cDesc: { flexGrow: 1, flexBasis: 0, paddingRight: 8 },
  cQty: { width: 40, textAlign: "right" },
  cRate: { width: 70, textAlign: "right" },
  cAmt: { width: 76, textAlign: "right" },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 5 },
  photo: { width: 44, height: 44, objectFit: "cover", borderRadius: 2 },
  small: { marginTop: 4, color: MUTED, fontSize: 8.5 },
  totals: { marginTop: 10, marginLeft: "auto", width: 250, gap: 4 },
  total: { flexDirection: "row", justifyContent: "space-between" },
  grand: { fontFamily: "Helvetica-Bold", fontSize: 14 },
  para: {},
  accept: { flexDirection: "row", flexWrap: "wrap", marginTop: 26, paddingTop: 12, borderTopWidth: 1.5, borderTopColor: LINE },
  acceptCell: { width: "50%", paddingRight: 12, marginBottom: 10, flexDirection: "row", gap: 10 },
  sign: { width: 130, height: 56, objectFit: "contain" },
  footer: { position: "absolute", bottom: 20, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTED },
});

const addressLines = (p: Place) => [p.street1, p.street2, [p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean);
const amountOf = (l: EstimateLine) => (l.totalCents !== undefined ? l.totalCents : l.quantity === null || l.unitPriceCents === null ? null : Math.round(l.quantity * l.unitPriceCents));

export function EstimatePdf({ q, show, pictures, logo }: { q: EstimateData; show: PdfShow; pictures: PdfPictures; logo: { src: string; width: number; height: number } | null }) {
  const b = q.business;
  const site = addressLines(q.shipTo);
  const t = q.totals;
  const pic = (url: string | null) => (url ? pictures.get(url) ?? null : null);

  return (
    <Document title={`Estimate ${q.number} - ${q.clientName}`} author={b.name} creator="Launchpad" producer="Launchpad">
      <Page size="LETTER" style={s.page}>
        <View style={s.head}>
          <View style={{ flexShrink: 1 }}>
            <Text style={s.h2}>ESTIMATE</Text>
            <View style={s.cols}>
              <View>
                <Text style={[s.fromLine, s.bold]}>{b.name}{b.license ? ` (Lic #${b.license})` : ""}</Text>
                {b.address.split("\n").filter(Boolean).map((l) => <Text key={l} style={s.fromLine}>{l}</Text>)}
              </View>
              <View>
                {b.email ? <Text style={s.fromLine}>{b.email}</Text> : null}
                {b.phone ? <Text style={s.fromLine}>{b.phone}</Text> : null}
                {b.website ? <Text style={s.fromLine}>{b.website.replace(/^https?:\/\//i, "")}</Text> : null}
              </View>
            </View>
          </View>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not an HTML img */}
          {logo && <Image style={[s.logo, { width: logo.width, height: logo.height }]} src={logo.src} />}
        </View>

        <View style={s.band}>
          <Text style={s.subject}>{q.clientName}: {q.title}{site.length ? ` - ${site.join(", ")}` : ""}</Text>
          <View style={s.cols}>
            <View style={s.col}>
              <Text style={s.h3}>Bill to</Text>
              <Text style={s.bandLine}>{q.clientName}</Text>
              {addressLines(q.billTo).map((l) => <Text key={l} style={s.bandLine}>{l}</Text>)}
            </View>
            <View style={s.col}>
              <Text style={s.h3}>Ship to</Text>
              <Text style={s.bandLine}>{q.clientName}</Text>
              {site.map((l) => <Text key={l} style={s.bandLine}>{l}</Text>)}
            </View>
          </View>
          <View style={s.details}>
            <Text style={s.h3}>Estimate details</Text>
            <Text style={s.bandLine}>Estimate no.: {q.number}</Text>
            <Text>Estimate date: {quoteDate(q.createdAt)}</Text>
          </View>
        </View>

        <View style={s.body}>
          {(q.introHeading || q.introText || pic(q.introImageUrl)) && (
            <View style={s.section}>
              <Text style={s.h3}>Introduction</Text>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not an HTML img */}
              {pic(q.introImageUrl) && <Image style={s.hero} src={pic(q.introImageUrl)!} />}
              {q.introHeading ? <Text style={s.h4}>{q.introHeading}</Text> : null}
              {q.introText ? <Text style={s.para}>{q.introText}</Text> : null}
            </View>
          )}

          <View style={s.thead} wrap={false}>
            <Text style={s.cNum}>#</Text>
            <Text style={s.cName}>Product/service</Text>
            <Text style={s.cDesc}>Description</Text>
            {show.quantities && <Text style={s.cQty}>Qty</Text>}
            {show.unitPrices && <Text style={s.cRate}>Rate</Text>}
            {show.lineTotals && <Text style={s.cAmt}>Amount</Text>}
          </View>
          {q.lines.map((l, i) => {
            if (l.kind === "text") return <Text key={l.id} style={s.textRow}>{l.name}</Text>;
            const n = q.lines.slice(0, i + 1).filter((x) => x.kind !== "text").length;
            const photos = [...(l.imageUrl ? [l.imageUrl] : []), ...l.visitPhotos.map((p) => p.url)].map(pic).filter((u): u is string => !!u);
            const amount = amountOf(l);
            return (
              <View key={l.id} style={l.optional && !l.selected ? [s.row, s.off] : s.row} minPresenceAhead={40}>
                <Text style={s.cNum}>{n}.</Text>
                <View style={s.cName}>
                  <Text style={s.bold}>{l.name}</Text>
                  {l.optional && <Text style={s.small}>Optional{l.selected ? ", included" : ", not included"}</Text>}
                  {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF pictures, not HTML imgs */}
                  {photos.length > 0 && <View style={s.photos}>{photos.map((u, i) => <Image key={i} style={s.photo} src={u} />)}</View>}
                </View>
                <Text style={[s.cDesc, s.para]}>{l.description}</Text>
                {show.quantities && <Text style={s.cQty}>{l.quantity ?? ""}</Text>}
                {show.unitPrices && <Text style={s.cRate}>{l.unitPriceCents === null ? "" : moneyCents(l.unitPriceCents)}</Text>}
                {show.lineTotals && <Text style={s.cAmt}>{amount === null ? "" : moneyCents(amount)}</Text>}
              </View>
            );
          })}

          {t && (
            <View style={s.totals} wrap={false}>
              {(t.discountCents > 0 || t.taxCents > 0) && <View style={s.total}><Text>Subtotal</Text><Text>{moneyCents(t.subtotalCents)}</Text></View>}
              {t.discountCents > 0 && <View style={s.total}><Text>Discount{q.discountPercent ? ` (${q.discountPercent}%)` : ""}</Text><Text>-{moneyCents(t.discountCents)}</Text></View>}
              {t.taxCents > 0 && <View style={s.total}><Text>Tax{q.taxPercent ? ` (${q.taxPercent}%)` : ""}</Text><Text>{moneyCents(t.taxCents)}</Text></View>}
              <View style={[s.total, { marginTop: 2 }]}><Text style={s.bold}>Total</Text><Text style={s.grand}>{moneyCents(t.totalCents)}</Text></View>
              {t.depositCents > 0 && <View style={s.total}><Text>Required deposit{q.depositPercent ? ` (${q.depositPercent}%)` : ""}</Text><Text>{moneyCents(t.depositCents)}</Text></View>}
              {t.depositCents > 0 && !!t.depositCollectedCents && <View style={s.total}><Text>Deposit collected{q.depositCollectedAt ? ` · ${quoteDate(q.depositCollectedAt)}` : ""}</Text><Text>-{moneyCents(t.depositCollectedCents)}</Text></View>}
              {t.depositCents > 0 && t.depositOutstandingCents !== undefined && <View style={s.total}><Text>Outstanding deposit</Text><Text>{moneyCents(t.depositOutstandingCents)}</Text></View>}
            </View>
          )}

          {q.attachments.length > 0 && (
            <View style={s.section}>
              <Text style={s.h3}>Attachments</Text>
              {q.attachments.map((a) => <Text key={a.url ?? a.name}>{a.name}</Text>)}
            </View>
          )}
          {q.clientMessage ? (
            <View style={s.section}>
              <Text style={s.h3}>Client Message</Text>
              <Text style={s.para}>{q.clientMessage}</Text>
            </View>
          ) : null}
          {(q.contract || q.disclaimers.length > 0) && (
            <View style={s.section}>
              <Text style={s.h3}>Contract / Disclaimer</Text>
              {q.contract ? <Text style={s.para}>{q.contract}</Text> : null}
              {q.disclaimers.map((d) => (
                <View key={d.title}>
                  <Text style={s.h4}>{d.title}</Text>
                  <Text style={s.para}>{d.text}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={s.accept} wrap={false}>
            <View style={s.acceptCell}><Text style={s.bold}>Accepted date</Text><Text>{q.acceptedAt ? quoteDate(q.acceptedAt) : ""}</Text></View>
            <View style={s.acceptCell}>
              <Text style={s.bold}>Accepted by</Text>
              <View>
                {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not an HTML img */}
                {pic(q.signatureUrl) && <Image style={s.sign} src={pic(q.signatureUrl)!} />}
                <Text>{q.signedBy ?? ""}</Text>
              </View>
            </View>
            {(q.countersignedAt || q.signatureUrl) && (
              <>
                <View style={s.acceptCell}><Text style={s.bold}>Company signed date</Text><Text>{q.countersignedAt ? quoteDate(q.countersignedAt) : ""}</Text></View>
                <View style={s.acceptCell}>
                  <Text style={s.bold}>Signed for {b.name || "the company"}</Text>
                  <View>
                    {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not an HTML img */}
                    {pic(q.countersignatureUrl ?? null) && <Image style={s.sign} src={pic(q.countersignatureUrl ?? null)!} />}
                    <Text>{q.countersignedBy ?? ""}</Text>
                  </View>
                </View>
              </>
            )}
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text>{b.name} · Estimate {q.number}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
