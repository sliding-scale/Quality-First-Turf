"use client";

/* Asked when a stage is clicked on the project page (user, 2026-11-29): move the project there? The move itself is the board's, so every
   rule still applies, and what is refused says why. */

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PREPLANNING_STAGES } from "@/convex/crm/lib/stages";
import { clock, failure } from "@/lib/pipeline";
import { PipelineModal } from "./pipeline-dialogs";
import { useUI } from "./ui-provider";
import { VisitNeededDialog, visitBlockOf, type VisitBlock } from "./visit-needed-dialog";

export function StageMoveDialog({ id, from, to, onClose }: { id: Id<"opportunities">; from: string; to: string; onClose: () => void }) {
  const { toast } = useUI();
  const move = useMutation(api.crm.pipeline.moveStage);
  // The last Preplanning stage hands the project to Construction, so missing materials are said first (D-136).
  const intoConstruction = to === PREPLANNING_STAGES[PREPLANNING_STAGES.length - 1];
  const short = useQuery(api.crm.purchaseOrders.handoffWarning, intoConstruction ? { id } : "skip");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<VisitBlock | null>(null);
  const missing = short ? [...short.notOrdered, ...short.onTheWay, ...short.noQuantity] : [];

  if (blocked) return <VisitNeededDialog block={blocked} onClose={onClose} />;

  return (
    <PipelineModal title={`Move to ${to}?`} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <>
          <p className="muted">This project moves from {from} to {to}.{intoConstruction ? " Reaching this stage sends it on to Construction." : ""}</p>
          {missing.length > 0 && <p className="au-warn" role="status">Materials are not ready: {missing.join(", ")}.</p>}
          {error && <p className="modal-error" role="alert">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
            <button
              type="button" className="btn primary" disabled={busy || (intoConstruction && short === undefined)}
              onClick={() => {
                setBusy(true);
                setError("");
                void move({ id, to, now: clock() }).then(() => { toast(`Moved to ${to}.`); close(); }).catch((e) => { setBlocked(visitBlockOf(e)); setError(failure(e, "The project could not be moved. Try again.")); setBusy(false); });
              }}
            >
              {busy ? "Moving…" : "Move"}
            </button>
          </div>
        </>
      )}
    </PipelineModal>
  );
}
