"use client";

/* A project cannot move to the quote stages by hand until it has a quote (D-146). A quote no longer needs an approved visit (D-259, as in
   Jobber), so this says why and offers New Quote for the project. An older refusal ("needs_visit_approval") still offers the worksheet. */

import { ConvexError } from "convex/values";
import { useRouter } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";

export type VisitBlock = { message: string; opportunityId: Id<"opportunities">; clientId?: Id<"clients">; needsQuote: boolean };

/** The refusal of a stage move that this dialog explains, or null for any other error. */
export function visitBlockOf(e: unknown): VisitBlock | null {
  if (!(e instanceof ConvexError)) return null;
  const data = e.data as { code?: unknown; message?: unknown; opportunityId?: unknown; clientId?: unknown } | null;
  if (!data || typeof data !== "object" || (data.code !== "needs_quote" && data.code !== "needs_visit_approval")) return null;
  return {
    message: String(data.message),
    opportunityId: data.opportunityId as Id<"opportunities">,
    ...(typeof data.clientId === "string" ? { clientId: data.clientId as Id<"clients"> } : {}),
    needsQuote: data.code === "needs_quote",
  };
}

export function VisitNeededDialog({ block, onClose }: { block: VisitBlock; onClose: () => void }) {
  const router = useRouter();
  const target = block.needsQuote && block.clientId
    ? `/quotes/new?clientId=${block.clientId}&projectId=${block.opportunityId}`
    : `/opportunities/${block.opportunityId}?tab=visit`;
  return (
    <PipelineModal title="This project can't move yet" onClose={onClose} className="au-modal cat-modal">
      {(close) => (
        <>
          <p role="alert">{block.message}</p>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close}>Close</button>
            <button type="button" className="btn primary" onClick={() => { onClose(); router.push(target); }}>
              {block.needsQuote && block.clientId ? <><Icon name="quote" size={16} /> New quote</> : <><Icon name="pencil" size={16} /> Open consultation worksheet</>}
            </button>
          </div>
        </>
      )}
    </PipelineModal>
  );
}
