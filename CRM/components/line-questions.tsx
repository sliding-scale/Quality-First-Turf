"use client";

/* After a product or service is picked in a line's Name box, the questions of the customer-form service it is (D-259 item 1). With a project
   (the request page, a quote of a project) the answers are saved onto its visit at once (crm/lineService.saveAnswers). Before the request
   exists (New Request) they are kept by the form and saved right after it, through `onPending`. No service, a service already on the visit,
   or a locked visit: no questions (the last says why). */

import { useConvex, useMutation } from "convex/react";
import { type ReactNode, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { serviceForLine } from "@/convex/crm/lib/lineService";
import type { SiteAnswer } from "@/convex/crm/lib/siteServices";
import { serviceLabel } from "@/convex/shared/discovery";
import { clock, failure } from "@/lib/pipeline";
import type { AddedServices, RequestForm } from "./intake/add-service-flow";
import { LineQuestionsFlow } from "./intake/line-questions-flow";
import { useUI } from "./ui-provider";

export type LineFrom = "requests" | "quotes" | "jobs";
/** One service's answers waiting for the request to be saved. */
export type PendingAnswers = { service: string; added: AddedServices };

type Asking = { service: string; itemName: string; onVisit: string[]; request: RequestForm | null; siteAnswers: SiteAnswer[] };

export function useLineQuestions({ projectId, from, onPending, pending }: {
  projectId?: Id<"opportunities">;
  from: LineFrom;
  /** For a request not saved yet: takes the answers to save with it. Without this or a project, nothing is asked. */
  onPending?: (p: PendingAnswers) => void;
  /** The services already answered for the unsaved request, which are not asked again. */
  pending?: readonly string[];
}): { ask: (itemName: string) => void; dialog: ReactNode } {
  const convex = useConvex();
  const { toast } = useUI();
  const saveAnswers = useMutation(api.crm.lineService.saveAnswers);
  const [asking, setAsking] = useState<Asking | null>(null);

  async function ask(itemName: string) {
    const service = serviceForLine(itemName);
    if (service === null || asking !== null) return;
    if (projectId) {
      let ctx;
      try {
        ctx = await convex.query(api.crm.lineService.context, { opportunityId: projectId, from });
      } catch {
        return; // Someone who cannot see the project's visit is simply not asked.
      }
      if (ctx === null || ctx.onVisit.includes(service)) return;
      if (ctx.locked) return toast(ctx.locked);
      setAsking({ service, itemName, onVisit: ctx.onVisit, request: ctx.request, siteAnswers: ctx.siteAnswers });
    } else if (onPending) {
      if (pending?.includes(service)) return;
      setAsking({ service, itemName, onVisit: [...(pending ?? [])], request: null, siteAnswers: [] });
    }
  }

  async function done(added: AddedServices): Promise<string | null> {
    const label = serviceLabel(asking?.service ?? "");
    if (projectId) {
      try {
        await saveAnswers({ opportunityId: projectId, from, added, now: clock() });
      } catch (e) {
        return failure(e, "The answers could not be saved. Try again.");
      }
      toast(`${label} answers saved to the project's visit.`);
    } else {
      onPending?.({ service: asking!.service, added });
      toast(`${label} answers will be saved with the ${from === "quotes" ? "quote's new project" : "request"}.`);
    }
    setAsking(null);
    return null;
  }

  const dialog = asking && (
    <LineQuestionsFlow
      service={asking.service}
      itemName={asking.itemName}
      onVisit={asking.onVisit}
      request={asking.request}
      siteAnswers={asking.siteAnswers}
      onDone={done}
      onSkip={() => setAsking(null)}
    />
  );
  return { ask: (name) => void ask(name), dialog };
}
