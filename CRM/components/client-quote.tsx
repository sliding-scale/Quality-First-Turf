"use client";

/* The client's quote page (D-063), at /q/<secret link>. No sign-in: the link is the key. Mobile first. The client reads the quote, ticks
   or unticks optional lines (the total follows), and then approves with a signature, asks for changes, or declines. The first time it is
   opened it records "viewed". With ?preview=1 (staff: Preview as Client) it records nothing and the answers are switched off. */

import { ConvexProvider, ConvexReactClient, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { moneyCents, quoteDate } from "@/lib/format";
import { uploadFile } from "@/lib/quotes";
import { EstimateDocument, type EstimateData } from "./estimate-document";
import { usePdfDownload } from "./pdf-download";
import { SignaturePad } from "./signature-pad";
import { ClientQuoteSkeleton } from "./skeletons";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
const convex = url ? new ConvexReactClient(url) : null;

/** No Clerk and no shell here: a visitor who is not signed in anywhere can use it. */
export function ClientQuoteApp({ token, preview }: { token: string; preview: boolean }) {
  if (!convex) return <main className="cq"><p>This page is not set up.</p></main>;
  return (
    <ConvexProvider client={convex}>
      <ClientQuote token={token} preview={preview} />
    </ConvexProvider>
  );
}

const message = (e: unknown, fallback: string) => (e instanceof ConvexError && typeof e.data === "string" ? e.data : fallback);

function ClientQuote({ token, preview }: { token: string; preview: boolean }) {
  const view = useQuery(api.crm.clientQuote.get, { token });
  const markViewed = useMutation(api.crm.clientQuote.markViewed);
  const uploadUrl = useMutation(api.crm.clientQuote.uploadUrl);
  const approve = useMutation(api.crm.clientQuote.approve);
  const requestChanges = useMutation(api.crm.clientQuote.requestChanges);
  const decline = useMutation(api.crm.clientQuote.decline);

  const [ticked, setTicked] = useState<Set<string> | null>(null);
  const [mode, setMode] = useState<null | "approve" | "changes" | "decline">(null);
  const [name, setName] = useState("");
  const [png, setPng] = useState<Blob | null>(null);
  const [agree, setAgree] = useState(false);
  const [text, setText] = useState("");
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<null | "approved" | "changes" | "declined">(null);
  const [pdfError, setPdfError] = useState("");
  const pdf = usePdfDownload(setPdfError);

  useEffect(() => {
    if (!preview) void markViewed({ token }).catch(() => undefined);
  }, [token, preview, markViewed]);

  const optionalIds = useMemo(() => (view ? view.lines.filter((l) => l.optional).map((l) => l.id) : []), [view]);
  const chosen = ticked ?? new Set(view ? view.lines.filter((l) => l.optional && l.selected).map((l) => l.id as string) : []);
  const live = useQuery(api.crm.clientQuote.totalsFor, view?.canAnswer && view.clientView.totals ? { token, selectedLineIds: optionalIds.filter((id) => chosen.has(id)) } : "skip");

  if (view === undefined) return <ClientQuoteSkeleton />;
  if (view === null) {
    return (
      <main className="cq">
        <div className="cq-card cq-center">
          <h1>This link is not valid</h1>
          <p>The quote may have been replaced or withdrawn. Please ask the person who sent it for a new link.</p>
        </div>
      </main>
    );
  }

  const canAnswer = view.canAnswer && !preview;
  // The contract text and any saved disclaimers are one thing to read and agree to.
  const hasTerms = !!view.contract || view.disclaimers.length > 0;
  const totals = live ?? view.totals;
  const doc: EstimateData = {
    ...view, totals, acceptedAt: view.signedAt ?? view.approvedAt,
    lines: view.lines.map((l) => ({ ...l, selected: l.optional ? chosen.has(l.id) : l.selected })),
  };
  const reset = () => { setMode(null); setError(""); setBad({}); setBusy(false); };

  async function submitApprove() {
    const next = { name: !name.trim(), sig: !png, agree: hasTerms && !agree };
    setBad(next);
    if (next.name || next.sig || next.agree) return;
    setBusy(true);
    setError("");
    try {
      const id = await uploadFile(await uploadUrl({ token }), new File([png!], "signature.png", { type: "image/png" }));
      await approve({ token, signedBy: name, signatureStorageId: id as Id<"_storage">, selectedLineIds: optionalIds.filter((x) => chosen.has(x)) as Id<"quoteLineItems">[] });
      setDone("approved");
      reset();
    } catch (e) {
      setError(message(e, "We could not save your signature. Please try again."));
      setBusy(false);
    }
  }
  async function submitText(kind: "changes" | "decline") {
    if (!text.trim()) return setBad({ text: true });
    setBusy(true);
    setError("");
    try {
      if (kind === "changes") await requestChanges({ token, message: text });
      else await decline({ token, reason: text });
      setDone(kind === "changes" ? "changes" : "declined");
      reset();
    } catch (e) {
      setError(message(e, "We could not send that. Please try again."));
      setBusy(false);
    }
  }

  const status = view.status;
  return (
    <main className="cq">
      {preview && <div className="cq-preview" role="status">Preview: this is what your client sees. Nothing you do here is saved.</div>}
      {done === "approved" || status === "Approved" || status === "Converted" ? (
        <div className="cq-banner good" role="status"><b>Approved and signed</b><span>{view.signedBy ? `Thank you, ${view.signedBy}.` : "Thank you."}{view.signedAt ? ` Signed ${quoteDate(view.signedAt)}.` : ""} {view.countersignedAt ? "Quality First Turf has signed too: the contract is complete." : "Quality First Turf will sign next."}</span></div>
      ) : done === "changes" || status === "Changes requested" ? (
        <div className="cq-banner warn" role="status"><b>You asked for changes</b>{view.changesMessage && <p>{view.changesMessage}</p>}<span>We will send you an updated quote.</span></div>
      ) : done === "declined" || status === "Rejected" ? (
        <div className="cq-banner bad" role="status"><b>You declined this quote</b>{view.rejectedReason && <p>{view.rejectedReason}</p>}<span>Thank you for letting us know.</span></div>
      ) : null}

      {/* The same estimate design as the quote's own page (2026-11-29). Optional lines are ticked here, and the total follows. */}
      <div className="cq-tools">
        <button type="button" className="cq-btn" disabled={pdf.busy} onClick={() => { setPdfError(""); void pdf.download(doc, view.clientView); }}>{pdf.busy ? "Making the PDF…" : "Download PDF"}</button>
        {pdfError && <p className="cq-error" role="alert">{pdfError}</p>}
      </div>
      <EstimateDocument
        q={doc}
        show={view.clientView}
        tick={(l) => (
          <label className="cq-tick est-tick">
            <input type="checkbox" checked={l.selected} disabled={!canAnswer} onChange={() => setTicked((cur) => { const n = new Set(cur ?? chosen); if (!n.delete(l.id)) n.add(l.id); return n; })} aria-label={`Include ${l.name}`} />
            <span>Optional{l.selected ? ", included" : ", not included"}</span>
          </label>
        )}
      />

      {canAnswer && !mode && (
        <div className="cq-actions" role="group" aria-label="Your answer">
          <button type="button" className="cq-btn primary" onClick={() => setMode("approve")}>Approve and sign</button>
          <button type="button" className="cq-btn" onClick={() => { setText(""); setMode("changes"); }}>Request changes</button>
          <button type="button" className="cq-btn plain" onClick={() => { setText(""); setMode("decline"); }}>Decline</button>
        </div>
      )}

      {canAnswer && mode === "approve" && (
        <form className="cq-card cq-form" noValidate onSubmit={(e) => { e.preventDefault(); void submitApprove(); }}>
          <h2>Approve and sign</h2>
          {totals && <p>You are approving a total of <b>{moneyCents(totals.totalCents)}</b>.</p>}
          <div className={`cq-field${bad.name ? " bad" : ""}`}>
            <label htmlFor="cq-name">Type your full name</label>
            <input id="cq-name" autoComplete="name" aria-invalid={!!bad.name} value={name} maxLength={100} onChange={(e) => { setName(e.target.value); setBad((b) => ({ ...b, name: false })); }} />
            <span className="cq-err">Please type your name.</span>
          </div>
          <div className={`cq-field${bad.sig ? " bad" : ""}`}>
            <label>Sign with your finger or mouse</label>
            <SignaturePad onChange={(b) => { setPng(b); setBad((x) => ({ ...x, sig: false })); }} />
            <span className="cq-err">Please sign in the box.</span>
          </div>
          {hasTerms && (
            <label className={`cq-agree${bad.agree ? " bad" : ""}`}>
              <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setBad((b) => ({ ...b, agree: false })); }} /> I have read and agree to the contract and disclaimers above.
            </label>
          )}
          {error && <p className="cq-error" role="alert">{error}</p>}
          <div className="cq-formbtns">
            <button type="button" className="cq-btn plain" onClick={reset} disabled={busy}>Cancel</button>
            <button type="submit" className="cq-btn primary" disabled={busy}>{busy ? "Saving…" : "Approve"}</button>
          </div>
        </form>
      )}

      {canAnswer && (mode === "changes" || mode === "decline") && (
        <form className="cq-card cq-form" noValidate onSubmit={(e) => { e.preventDefault(); void submitText(mode); }}>
          <h2>{mode === "changes" ? "Request changes" : "Decline this quote"}</h2>
          <div className={`cq-field${bad.text ? " bad" : ""}`}>
            <label htmlFor="cq-text">{mode === "changes" ? "What would you like changed?" : "Can you tell us why?"}</label>
            <textarea id="cq-text" aria-invalid={!!bad.text} value={text} maxLength={2000} onChange={(e) => { setText(e.target.value); setBad({}); }} />
            <span className="cq-err">{mode === "changes" ? "Please say what you would like changed." : "Please give a reason."}</span>
          </div>
          {error && <p className="cq-error" role="alert">{error}</p>}
          <div className="cq-formbtns">
            <button type="button" className="cq-btn plain" onClick={reset} disabled={busy}>Cancel</button>
            <button type="submit" className={`cq-btn ${mode === "decline" ? "danger" : "primary"}`} disabled={busy}>{busy ? "Sending…" : mode === "changes" ? "Send request" : "Decline"}</button>
          </div>
        </form>
      )}
      <footer className="cq-foot">{view.businessName}</footer>
    </main>
  );
}
