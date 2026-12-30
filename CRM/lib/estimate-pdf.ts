/* "Download PDF" for a quote (Sal's feedback of 2026-12-30, D-260). Builds the file in the browser from the same data the estimate shows
   (components/estimate-pdf.tsx, loaded only now, with the PDF library), then hands it over: on a phone or tablet through the share sheet
   (WhatsApp, Mail, Save to Files), since a downloaded file opens in the home-screen app with no way back; elsewhere as a download. */

import type { EstimateData } from "@/components/estimate-document";
import { brandLogo } from "./brand";

const ALL = { quantities: true, unitPrices: true, lineTotals: true };

/** A picture as a JPEG data address the PDF library can read (it cannot read WebP or HEIC), at most `max` pixels on its longer side, on
 *  white. Null when it cannot be read; the PDF is then made without it. */
async function readable(url: string, max: number): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

/** "Quote 1042 - Jane Smith.pdf", with characters file systems refuse taken out. */
export function estimateFileName(q: Pick<EstimateData, "number" | "clientName">): string {
  const who = q.clientName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `Quote ${q.number}${who ? ` - ${who}` : ""}.pdf`;
}

/** True on a touch screen that can share files: there the PDF goes to the share sheet. */
function shares(file: File): boolean {
  return typeof navigator !== "undefined" && typeof navigator.canShare === "function" && window.matchMedia("(pointer: coarse)").matches && navigator.canShare({ files: [file] });
}

/** Makes the PDF and saves or shares it. Resolves "shared", "saved" or "cancelled" (the share sheet was closed). */
export async function saveEstimatePdf(q: EstimateData, show = ALL): Promise<"shared" | "saved" | "cancelled"> {
  const [{ pdf }, { EstimatePdf }] = await Promise.all([import("@react-pdf/renderer"), import("@/components/estimate-pdf")]);

  const photoUrls = [q.introImageUrl, ...q.lines.flatMap((l) => (l.kind === "text" ? [] : [l.imageUrl, ...l.visitPhotos.map((p) => p.url)]))].filter((u): u is string => !!u);
  const signUrls = [q.signatureUrl, q.countersignatureUrl ?? null].filter((u): u is string => !!u);
  const brand = brandLogo(q.business.slug);
  const [logoSrc, ...rest] = await Promise.all([
    readable(brand.src, 600),
    ...photoUrls.map((u) => readable(u, u === q.introImageUrl ? 1200 : 300)),
    ...signUrls.map((u) => readable(u, 600)),
  ]);
  const pictures = new Map<string, string>();
  [...photoUrls, ...signUrls].forEach((u, i) => { if (rest[i]) pictures.set(u, rest[i]!); });
  // The logo is 60 points tall in the PDF, keeping its shape.
  const logo = logoSrc ? { src: logoSrc, width: (brand.width / brand.height) * 60, height: 60 } : null;

  const blob = await pdf(EstimatePdf({ q, show, pictures, logo })).toBlob();
  const file = new File([blob], estimateFileName(q), { type: "application/pdf" });

  if (shares(file)) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // Sharing refused for another reason: fall back to the download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "saved";
}
