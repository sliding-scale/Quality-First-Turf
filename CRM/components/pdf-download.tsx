"use client";

/* The quote's "Download PDF" (D-260), shared by the quote page, the project's Quotes tab and the client's link. The work is in
   lib/estimate-pdf.ts; this only keeps the button busy while the file is made and reports a failure the caller's way. */

import { useState } from "react";
import type { EstimateData } from "./estimate-document";

type Show = { quantities: boolean; unitPrices: boolean; lineTotals: boolean };

export function usePdfDownload(onError: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  async function download(q: EstimateData, show?: Show) {
    if (busy) return;
    setBusy(true);
    try {
      const { saveEstimatePdf } = await import("@/lib/estimate-pdf");
      await saveEstimatePdf(q, show);
    } catch {
      onError("The PDF could not be made. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, download };
}
