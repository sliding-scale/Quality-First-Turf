"use client";

/* One quote (D-056, PRD 3.6), laid out like Jobber's quote page: status and title, the client and a table of facts, then the quote as the
   customer reads it (introduction, products and services with optional extras, deposit, signature), with Notes in the
   right-hand column. D-063 made it live: the pencils open the builder, Send makes the client's secret link, Collect Signature and Record
   deposit work, and the activity list shows every step. Converting to a job and sending email or text from the CRM stay greyed (Jobs, and
   the Zoho connection). Everything on the page comes from the backend; the totals are worked out there from the lines. On a phone the
   columns stack, as Jobber's do. */

import Image from "next/image";
import Link from "next/link";
import { useAction, useMutation } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useWorkspace } from "@/lib/clients";
import { convertBlockReason } from "@/lib/convert-reason";
import { clock, failure } from "@/lib/pipeline";
import { QUOTE_DOT, QUOTE_PILL, useQuote } from "@/lib/quotes";
import { moneyCents, quoteDate, quoteDateTime } from "@/lib/format";
import { useStoredString, writeItem } from "@/lib/store";
import type { Section } from "@/lib/quote-sections";
import { DeleteQuoteDialog } from "./delete-quote-dialog";
import { Icon } from "./icon";
import { EstimateDocument } from "./estimate-document";
import { ImageViewer, type ViewerImage } from "./image-viewer";
import { SendEmailDialog } from "./client-dialogs";
import { ActivityDialog, CountersignDialog, DepositDialog, SendDialog, SignDialog, SignatureWarningDialog } from "./quote-dialogs";
import { NoteEditor, useUploadPending, type PendingFile } from "./note-editor";
import { QuoteSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useConvertToJob } from "./use-convert-to-job";
import { useUI, type MenuItem } from "./ui-provider";
import { NoteBody } from "./note-view";

export function QuotePage({ id }: { id: string }) {
  const quote = useQuote(id);
  if (quote === undefined) return <QuoteSkeleton />;
  if (quote === null) {
    return (
      <div className="empty-state">
        <h2>Quote not found</h2>
        <p>This quote does not exist, or it was removed.</p>
        <Link className="btn primary" href="/quotes">Back to quotes</Link>
      </div>
    );
  }
  return <QuoteView q={quote} />;
}

type Quote = NonNullable<ReturnType<typeof useQuote>>;

/** "1" while the Notes column is folded away. Remembered in this browser. */
const SIDE_KEY = "qft-quote-notes-closed";

/** One note in the right-hand column, with Jobber's pencil: the words turn into a box with Cancel and Save. The file on it stays. */
function QuoteNote({ n, canEdit, editingId, setEditingId }: { n: Quote["notes"][number]; canEdit: boolean; editingId: string | null; setEditingId: (id: string | null) => void }) {
  const { toast } = useUI();
  const edit = useMutation(api.crm.quoteDraft.editNote);
  const toggleLine = useMutation(api.crm.quoteDraft.toggleNoteLine);
  // Only one note is edited at a time: while one is open, the pencils on the others are off.
  const editing = editingId === n.id;
  const setEditing = (on: boolean) => setEditingId(on ? n.id : null);
  const [text, setText] = useState(n.text);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await edit({ noteId: n.id as Id<"quoteNotes">, text });
      setEditing(false);
      toast("Note saved.");
    } catch (e) {
      toast(failure(e, "The note could not be saved."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="qn-item">
      <div className="qn-who">
        <span className="qn-avatar" aria-hidden="true">{n.author.slice(0, 1).toUpperCase()}</span>
        <div>
          <b>{n.author}</b>
          <div className="muted">{quoteDateTime(n.createdAt)}</div>
        </div>
        {canEdit && !editing && <button type="button" className="icon-btn qn-pencil" aria-label="Edit note" aria-disabled={editingId !== null || undefined} onClick={() => { if (editingId !== null) { toast("Save or cancel the note you are editing first"); return; } setText(n.text); setEditing(true); }}><Icon name="pencil" size={20} /></button>}
      </div>
      {editing ? (
        <>
          <NoteEditor noFiles rows={5} value={text} onChange={setText} files={[]} onFiles={() => undefined} disabled={busy} />
          <div className="qn-bar">
            <button type="button" className="btn" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy || (!text.trim() && !n.attachmentUrl && n.files.length === 0)} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </>
      ) : (
        <NoteBody text={n.text} files={n.files} canEdit={canEdit} onToggle={(line) => void toggleLine({ noteId: n.id as Id<"quoteNotes">, line }).catch((e) => toast(failure(e, "The checkbox could not be changed.")))} />
      )}
      {n.attachmentUrl && (
        <a className="qn-file" href={n.attachmentUrl} target="_blank" rel="noreferrer" title={n.attachmentName ?? "Attachment"}>
          <Icon name="file" size={24} />
          <span>{n.attachmentName ?? "Attachment"}</span>
        </a>
      )}
    </div>
  );
}

function QuoteView({ q }: { q: Quote }) {
  const router = useRouter();
  const convertToJob = useConvertToJob();
  const { dropdown, toast } = useUI();
  const { canEdit, roles, name: staffName } = useStaff();
  // Office and Admin sign for the company (D-170); the server checks the same rule.
  const mayCountersign = canEdit && (roles.includes("admin") || roles.includes("office"));
  const workspace = useWorkspace();
  const businessName = workspace.state === "ready" ? (workspace.businesses.find((b) => b._id === q.businessId)?.name ?? workspace.business.name) : "";
  const addNote = useMutation(api.crm.quoteDraft.addNote);
  const uploadPending = useUploadPending();
  const [note, setNote] = useState("");
  const [noteFiles, setNoteFiles] = useState<PendingFile[]>([]);
  const [savingNote, setSavingNote] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const params = useSearchParams();
  const [dialog, setDialog] = useState<null | "send" | "email" | "sign" | "countersign" | "deposit" | "activity" | "note">(() => (params.get("link") === "1" && q.shareToken ? "send" : null));
  const send = useMutation(api.crm.quoteFlow.send);
  // An action: it copies the quote's pictures and files too, which takes a moment.
  const duplicate = useAction(api.crm.quoteDraft.duplicate);
  const [copying, setCopying] = useState(false);
  function createSimilar() {
    setCopying(true);
    duplicate({ id: q.id as Id<"quotes"> })
      .then((id) => router.push(`/quotes/${id}/edit`))
      .catch((e) => { toast(failure(e, "The quote could not be copied.")); setCopying(false); });
  }
  const archive = useMutation(api.crm.quoteDraft.archive);
  // Every section has its pencil, as in Jobber. A quote that was approved asks first (its signature is removed to edit it); a declined or
  // archived one cannot be edited.
  const needsReopen = q.status === "Approved" || q.status === "Converted";
  const pencils = canEdit && q.status !== "Rejected" && q.status !== "Archived";
  const [editFor, setEditFor] = useState<null | Section>(null);
  const [noteEditing, setNoteEditing] = useState<string | null>(null);
  const openEdit = (section: Section) => (needsReopen ? setEditFor(section) : router.push(`/quotes/${q.id}/edit?section=${section}`));
  const pencil = (section: Section, label: string) =>
    pencils ? (
      <button type="button" className="icon-btn" aria-label={label} title={needsReopen ? `${label} (removes the signature)` : label} onClick={() => openEdit(section)}><Icon name="pencil" size={24} /></button>
    ) : canEdit ? (
      <button type="button" className="icon-btn" aria-label={label} title="A declined or archived quote cannot be edited" disabled><Icon name="pencil" size={24} /></button>
    ) : null;
  const fail = (e: unknown, fallback: string) => toast(failure(e, fallback));
  async function sendNow(then: "send" | "email" = "send") {
    try {
      await send({ id: q.id, now: clock() });
      setDialog(then);
    } catch (e) {
      fail(e, "The quote could not be sent.");
    }
  }
  // The quote's photos, in the order they appear on the page; clicking one opens the viewer on it.
  const photos: ViewerImage[] = [
    ...(q.introImageUrl ? [{ url: q.introImageUrl, caption: q.introHeading || "Introduction" }] : []),
    ...q.lines.flatMap((l) => (l.imageUrl ? [{ url: l.imageUrl, caption: l.name }] : [])),
    ...q.lines.flatMap((l) => l.visitPhotos.map((p) => ({ url: p.url, caption: l.name }))),
  ];
  const [viewing, setViewing] = useState<number | null>(null);
  const photoIndex = (url: string | null) => (url ? photos.findIndex((p) => p.url === url) : -1);
  const sideOpen = useStoredString(SIDE_KEY, "0") !== "1";
  const c = q.client;

  useEffect(() => {
    document.title = `Quote #${q.number} · Quality First Turf CRM`;
  }, [q.number]);

  const facts: [string, React.ReactNode][] = [
    ["Quote #", q.number],
    ["Salesperson", q.salesperson || "—"],
    ["Created", quoteDate(q.createdAt)],
    ...(q.approvedAt ? ([["Approved", quoteDate(q.approvedAt)]] as [string, React.ReactNode][]) : []),
    ...(q.convertedAt ? ([["Converted", quoteDate(q.convertedAt)]] as [string, React.ReactNode][]) : []),
    ...(q.sentAt ? ([["Sent", quoteDate(q.sentAt)]] as [string, React.ReactNode][]) : []),
    ...(q.viewedAt ? ([["Viewed", quoteDate(q.viewedAt)]] as [string, React.ReactNode][]) : []),
    ...(q.totals.depositCents > 0 ? ([["Required Deposit", moneyCents(q.totals.depositCents)]] as [string, React.ReactNode][]) : []),
    ...(q.revision > 0 ? ([["Revision", q.revision]] as [string, React.ReactNode][]) : []),
    ...(q.request ? ([["From Request", <Link key="r" href={`/clients/${q.request.clientId}`}>{quoteDate(q.request.requestedAt)}</Link>]] as [string, React.ReactNode][]) : []),
  ];

  // Jobber's More menu. Sending email or text from the CRM stays greyed (the Zoho connection). A role that can
  // only look gets only the items that do not change anything.
  const later = (label: string, icon: string, extra: object = {}): MenuItem => ({ label, icon, disabled: true, ...extra });
  const rule: MenuItem = { divider: true };
  const canCountersignNow = q.countersignedAt === null && (q.status === "Awaiting response" || q.status === "Approved" || q.status === "Converted");
  const canSign = canEdit && (q.status === "Draft" || q.status === "Awaiting response" || q.status === "Changes requested");
  const moreItems: MenuItem[] = [
    { label: "View activity", icon: "history", onSelect: () => setDialog("activity") },
    ...(canEdit
      ? [
          { label: "Convert to Job", icon: "hammer", iconColor: "var(--green)", onSelect: () => { const why = convertBlockReason(q.status, !!q.request); if (why) toast(why); else void convertToJob(q.request?.id as Id<"opportunities"> | undefined); } } as MenuItem,
          // The only way to the attachments now that the "Add section" strip is gone (D-134).
          { label: "Attachments", icon: "file", reason: !pencils ? "A declined or archived quote cannot be edited." : undefined, onSelect: () => openEdit("attachments") } as MenuItem,
          rule,
          { heading: "Send as..." } as MenuItem,
          { label: q.shareToken ? "Client link" : "Create the client link", icon: "newtab", onSelect: () => (q.shareToken ? setDialog("send") : void sendNow()), reason: !(q.shareToken || q.status === "Draft") ? "This quote has no client link: it was never sent from here." : undefined } as MenuItem,
          { label: "Email", icon: "mail", reason: !q.client.email ? "The client has no email address. Add one on the client first." : !(q.shareToken || q.status === "Draft") ? "This quote has no client link to email: it was never sent from here." : undefined, onSelect: () => (q.shareToken ? setDialog("email") : void sendNow("email")) } as MenuItem,
          later("Send Text", "sms"),
          rule,
        ]
      : []),
    q.shareToken && q.status !== "Archived"
      ? ({ label: "Preview as Client", icon: "eye", onSelect: () => window.open(`/q/${q.shareToken}?preview=1`, "_blank", "noopener") } as MenuItem)
      : later("Preview as Client", "eye"),
    ...(canEdit ? [{ label: "Collect Signature", icon: "signature", reason: !canSign ? "A signature is collected once the quote has been sent and is waiting for an answer." : undefined, onSelect: () => setDialog("sign") } as MenuItem] : []),
    ...(mayCountersign ? [{ label: "Sign for the company", icon: "signature", reason: q.countersignedAt ? "The company has already signed this quote." : !canCountersignNow ? "The company signs once the quote has been sent to the client." : undefined, onSelect: () => setDialog("countersign") } as MenuItem] : []),
    ...(canEdit && q.status === "Approved" && q.totals.depositOutstandingCents > 0 ? [{ label: "Record deposit", icon: "dollar", onSelect: () => setDialog("deposit") } as MenuItem] : []),
    { label: "Print or Save PDF", icon: "pdf", onSelect: () => window.print() },
    ...(canEdit && q.status !== "Archived" && q.status !== "Converted" ? [{ label: "Archive", icon: "stage", onSelect: () => void archive({ id: q.id }).then(() => toast("The quote is archived.")).catch((e) => fail(e, "The quote could not be archived.")) } as MenuItem] : []),
    ...(canEdit ? [{ label: "Delete", icon: "trash", danger: true, onSelect: () => setDeleting(true) } as MenuItem] : []),
  ];
  const clientItems: MenuItem[] = [
    { label: "View client", onSelect: () => router.push(`/clients/${c.id}`) },
    ...(canEdit ? [{ label: "Edit client", onSelect: () => router.push(`/clients/${c.id}/edit`) } as MenuItem] : []),
  ];

  return (
    <div className="quote-shell fade-in">
      {/* The quote's colour runs across the very top, as in Jobber. The left side scrolls; Notes stay put on the right and can be folded away. */}
      <div className={`quote-scroll${sideOpen ? "" : " wide"}`}>
        <div className="quote-head">
          <div className="qh-row">
            <div className="who">
              <span className="quote-mark" aria-hidden="true"><Icon name="quote" size={22} /></span>
              <span className={`pill tag ${QUOTE_PILL[q.status]}`}><span className="dot" style={{ background: QUOTE_DOT[q.status] }} />{q.status}</span>
              <Link href="/quotes" className="btn link plain" style={{ marginLeft: 8 }}>
                <Icon name="chevleft" size={18} /> All quotes
              </Link>
            </div>
            <div className="qh-actions">
              {/* View opportunity in place of the history icon, which looked like a retry button (user, 2026-11-26, D-130); history is under More. */}
              {q.request && <Link className="btn" href={`/opportunities/${q.request.id}`}><Icon name="inbox" size={22} />View opportunity</Link>}
              {canEdit && q.status === "Draft" && <button className="btn primary" type="button" onClick={() => void sendNow()}><Icon name="newtab" size={22} />Send</button>}
              {canEdit && q.status === "Changes requested" && <Link className="btn primary" href={`/quotes/${q.id}/edit`}><Icon name="pencil" size={22} />Edit and resubmit</Link>}
              {canEdit && q.status === "Approved" && q.totals.depositOutstandingCents > 0 && <button className="btn primary" type="button" onClick={() => setDialog("deposit")}><Icon name="dollar" size={22} />Record deposit</button>}
              <button className="btn more-btn" type="button" aria-label="More" aria-haspopup="menu" onClick={(e) => dropdown(e.currentTarget, moreItems, { alignRight: true, variant: "actions" })}>
                <Icon name="more" size={24} /><span className="lbl">More</span>
              </button>
              {canEdit && (
                <button className="btn" type="button" disabled={copying} onClick={createSimilar}>
                  <Icon name="duplicate" size={24} />{copying ? "Copying…" : "Create Similar Quote"}
                </button>
              )}
            </div>
          </div>
          <div className="quote-title-row">
            <h1>{q.title}</h1>
            {pencil("details", "Edit quote details")}
          </div>
          {q.status === "Changes requested" && (
            <div className="qp-banner warn" role="status"><b>The client asked for changes</b>{q.changesMessage && <p>{q.changesMessage}</p>}<span>Edit the quote, then resubmit it. The client sees the newest version.</span></div>
          )}
          {q.status === "Rejected" && <div className="qp-banner bad" role="status"><b>The client declined this quote</b>{q.rejectedReason && <p>{q.rejectedReason}</p>}</div>}
          {q.status === "Awaiting response" && q.viewedAt && <div className="qp-banner" role="status"><b>The client opened the quote</b><span>{quoteDateTime(q.viewedAt)}</span></div>}
          {q.signedAt !== null && q.countersignedAt === null && (
            <div className="qp-banner warn" role="status">
              <b>Waiting for the company&apos;s signature</b>
              <span>The client signed {quoteDate(q.signedAt)}. The contract is complete once Quality First Turf signs too.</span>
              {mayCountersign ? <button className="btn primary" type="button" onClick={() => setDialog("countersign")}><Icon name="signature" size={20} />Sign for the company</button> : <span>An Office or Admin login signs for the company.</span>}
            </div>
          )}
          {q.countersignedAt !== null && q.signedAt === null && q.status !== "Archived" && q.status !== "Rejected" && (
            <div className="qp-banner" role="status"><b>The company has signed</b><span>Waiting for the client&apos;s signature. The contract is complete once they sign.</span></div>
          )}
          {q.countersignedAt !== null && q.signedAt !== null && (
            <div className="qp-banner good" role="status"><b>Contract complete</b><span>The client signed {quoteDate(q.signedAt)} and the company signed {quoteDate(q.countersignedAt)}.</span></div>
          )}
        </div>

        <div className="main-col">
          {/* The quote in the client's estimate design (2026-11-29). */}
          <EstimateDocument
            q={{
              ...q, clientName: c.name, billTo: c, acceptedAt: q.signedAt ?? q.approvedAt,
              ...(q.discountKind === "percent" ? { discountPercent: q.discountValue } : {}), ...(q.depositKind === "percent" ? { depositPercent: q.depositValue } : { depositPercent: 0 }),
            }}
            pencil={pencil} onPhoto={(url) => setViewing(photoIndex(url))} clientLink={<Link href={`/clients/${c.id}`}>{c.name}</Link>}
          />
        </div>
      </div>

      <button
        type="button"
        className="quote-toggle"
        aria-label={sideOpen ? "Hide notes" : "Show notes"}
        aria-expanded={sideOpen}
        title={sideOpen ? "Hide notes" : "Show notes"}
        onClick={() => writeItem(SIDE_KEY, sideOpen ? "1" : "0")}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M15 4v16" />
          <path d={sideOpen ? "M8 9.5 10.5 12 8 14.5" : "M10.5 9.5 8 12l2.5 2.5"} />
        </svg>
      </button>

      <aside className={`quote-side${sideOpen ? "" : " closed"}`} aria-label="Notes" inert={!sideOpen}>
        <div className="quote-side-inner">
          <section className="card quote-notes">
            <div className="qn-head">
              <h3>Quote details</h3>
              <button type="button" className="icon-btn" aria-label="More options for the client" aria-haspopup="menu" onClick={(e) => dropdown(e.currentTarget, clientItems, { alignRight: true })}><Icon name="more" size={20} /></button>
            </div>
            <dl className="quote-facts">
              {facts.map(([label, value]) => (<div className="f" key={label}><dt>{label}</dt><dd>{value}</dd></div>))}
            </dl>
            {(c.phone || c.email) && (
              <div className="qc-contact">
                {c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>}
                {c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
              </div>
            )}
          </section>

          <section className="card quote-notes">
            <div className="qn-head">
              <h3>Notes</h3>
            </div>
            {canEdit && (
              <form
                className="pl-noteform"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!note.trim() && noteFiles.length === 0) return;
                  setSavingNote(true);
                  uploadPending(noteFiles)
                    .then((files) => addNote({ quoteId: q.id as Id<"quotes">, text: note, files }))
                    .then(() => { noteFiles.forEach((f) => URL.revokeObjectURL(f.url)); setNote(""); setNoteFiles([]); })
                    .catch((err) => toast(failure(err, "The note could not be saved.")))
                    .finally(() => setSavingNote(false));
                }}
              >
                <NoteEditor value={note} onChange={setNote} files={noteFiles} onFiles={setNoteFiles} disabled={savingNote} rows={5} placeholder="Leave an internal note for yourself or a team member" />
                <button type="submit" className="btn primary" disabled={savingNote || (!note.trim() && noteFiles.length === 0)}>{savingNote ? "Saving…" : "Save note"}</button>
              </form>
            )}
            {q.notes.length ? (
              q.notes.map((n) => <QuoteNote key={n.id} n={n} canEdit={canEdit} editingId={noteEditing} setEditingId={setNoteEditing} />)
            ) : (
              !canEdit && <p className="muted">No notes yet.</p>
            )}
          </section>
        </div>
      </aside>

      {viewing !== null && viewing >= 0 && <ImageViewer images={photos} start={viewing} onClose={() => setViewing(null)} />}

      {dialog === "send" && q.shareToken && <SendDialog token={q.shareToken} revision={q.revision} clientName={q.client.name} clientEmail={q.client.email} title={q.title} onEmail={q.client.email ? () => setDialog("email") : undefined} onClose={() => { setDialog(null); if (params.get("link")) router.replace(`/quotes/${q.id}`); }} />}
      {dialog === "email" && q.shareToken && (
        <SendEmailDialog
          client={{ id: q.client.id as Id<"clients">, name: q.client.name, email: q.client.email }}
          preset={{
            subject: `Your quote from ${businessName}: ${q.title}`,
            body: `Hi ${q.client.name.split(" ")[0]},

Here is your quote. You can read it, ask for changes or approve it with your signature here:
${typeof window === "undefined" ? "" : window.location.origin}/q/${q.shareToken}

Thank you.
${businessName}`,
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "countersign" && <CountersignDialog quoteId={q.id as Id<"quotes">} businessId={q.businessId} defaultName={staffName} clientSigned={q.signedAt !== null} onClose={() => setDialog(null)} />}
      {dialog === "sign" && <SignDialog quoteId={q.id as Id<"quotes">} businessId={q.businessId} defaultName={q.client.name} onClose={() => setDialog(null)} />}
      {dialog === "deposit" && <DepositDialog quoteId={q.id as Id<"quotes">} businessId={q.businessId} outstandingCents={q.totals.depositOutstandingCents} onClose={() => setDialog(null)} />}
      {dialog === "activity" && <ActivityDialog quoteId={q.id} onClose={() => setDialog(null)} />}
      {editFor && <SignatureWarningDialog quoteId={q.id as Id<"quotes">} onClose={() => setEditFor(null)} onReopened={() => router.push(`/quotes/${q.id}/edit?section=${editFor}`)} />}

      {deleting && (
        <DeleteQuoteDialog
          id={q.id}
          number={q.number}
          title={q.title}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            toast(`Quote #${q.number} was deleted.`);
            router.push("/quotes");
          }}
        />
      )}
    </div>
  );
}
