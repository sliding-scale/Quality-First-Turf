"use client";

/* A project cannot move to the quote stages until a visit is approved (D-165): this says why and offers the consultation worksheet. */

import { ConvexError } from "convex/values";
import { useRouter } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";

export type VisitBlock = { message: string; opportunityId: Id<"opportunities"> };

/** The refusal of a stage move that this dialog explains, or null for any other error. */
export function visitBlockOf(e: unknown): VisitBlock | null {
  if (!(e instanceof ConvexError)) return null;
  const data = e.data as { code?: unknown; message?: unknown; opportunityId?: unknown } | null;
  if (!data || typeof data !== "object" || data.code !== "needs_visit_approval") return null;
  return { message: String(data.message), opportunityId: data.opportunityId as Id<"opportunities"> };
}

export function VisitNeededDialog({ block, onClose }: { block: VisitBlock; onClose: () => void }) {
  const router = useRouter();
  return (
    <PipelineModal title="This project can't move yet" onClose={onClose} className="au-modal cat-modal">
      {(close) => (
        <>
          <p role="alert">{block.message}</p>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={close}>Close</button>
            <button type="button" className="btn primary" onClick={() => { onClose(); router.push(`/opportunities/${block.opportunityId}?tab=visit`); }}>
              <Icon name="pencil" size={16} /> Open consultation worksheet
            </button>
          </div>
        </>
      )}
    </PipelineModal>
  );
}
