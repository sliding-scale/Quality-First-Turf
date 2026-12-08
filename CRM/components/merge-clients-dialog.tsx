"use client";

/* The confirm pop-up for merging clients (D-198): the ticked records are the same person, so they become one. It lists each record and
   says which one stays (the oldest); everything of the others is added to it. The server does the merge (convex/crm/clientMerge.ts). */

import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Icon } from "./icon";
import { Sk } from "./skeletons";
import { useDialogFocus } from "./use-dialog-focus";

const EXIT_MS = 160; // keep in step with modal-out in globals.css
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function MergeClientsDialog({ ids, onClose, onMerged }: { ids: Id<"clients">[]; onClose: () => void; onMerged: (r: { keptId: Id<"clients">; keptName: string }) => void }) {
  const preview = useQuery(api.crm.clientMerge.preview, { ids });
  const merge = useMutation(api.crm.clientMerge.merge);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const close = () => setLeaving(true);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onClose, EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setLeaving(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy]);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      onMerged(await merge({ ids }));
      setLeaving(true);
    } catch (e) {
      setError(e instanceof ConvexError && typeof e.data === "string" ? e.data : "Could not merge. Try again.");
      setBusy(false);
    }
  }

  const box = useDialogFocus();
  const clients = preview?.clients ?? [];
  const blocked = preview !== undefined && (clients.length < 2 || !preview.sameBusiness);
  return (
    <div className={`modal-back${leaving ? " leaving" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Merge clients" aria-busy={preview === undefined} tabIndex={-1} ref={box}>
        <div className="modal-head">
          <h2>Merge {preview ? plural(clients.length, "client") : "clients"}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close} disabled={busy}><Icon name="x" size={22} /></button>
        </div>

        {preview === undefined ? (
          <div style={{ marginTop: 22 }}>
            <Sk w="70%" h={16} />
            <Sk w="100%" h={64} style={{ marginTop: 18 }} />
            <Sk w="100%" h={64} style={{ marginTop: 12 }} />
          </div>
        ) : (
          <>
            <p className="modal-lead">These records are the same person and become one client. Every phone, email, address, note, project, quote, invoice and message is kept.</p>
            <div className="mg-list">
              {clients.map((c, i) => (
                <div key={c.id} className={`mg-row${i === 0 ? " keep" : ""}`}>
                  <div className="mg-top">
                    <b>{c.name}</b>
                    {i === 0 && <span className="mg-badge">Stays</span>}
                  </div>
                  <div className="mg-meta">{[c.email, c.phone, c.address].filter(Boolean).join(" · ") || "No contact details"}</div>
                  <div className="mg-meta">{plural(c.projects, "project")} · {plural(c.quotes, "quote")}</div>
                </div>
              ))}
            </div>
            <p className="modal-note">
              {!preview.sameBusiness
                ? "These clients are in different businesses and cannot be merged."
                : clients.length < 2
                  ? "Choose at least two clients to merge."
                  : "The oldest record stays and the others are added to it, then removed. This cannot be undone."}
            </p>
            {error && <p className="modal-error" role="alert">{error}</p>}
            <div className="modal-foot">
              <button type="button" className="btn plain" onClick={close} disabled={busy}>Cancel</button>
              <button type="button" className="btn primary" disabled={blocked || busy} onClick={() => void submit()}>
                {busy ? "Merging…" : "Merge"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
