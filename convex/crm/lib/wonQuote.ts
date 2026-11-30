/* A Closed Won project's quote counts as approved (user, 2026-11-28): the sale is agreed, whether the client signed the quote in the CRM or
   the signed contract was uploaded. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { logEvent } from "../quoteDraft";

const OPEN: Doc<"quotes">["status"][] = ["Draft", "Awaiting response", "Changes requested"];

/** Approves a won project's open quote (the one given, else the newest) and says whether it did. Nothing changes when the project already has
 *  an approved quote (a later one is for the client to agree), or the quote has nothing priced on it. */
export async function approveWonQuote(ctx: MutationCtx, opportunityId: Id<"opportunities">, byName: string, now: number, only?: Id<"quotes">) {
  const quotes = await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", opportunityId)).take(50);
  if (quotes.some((q) => q.status === "Approved" || q.status === "Converted")) return false;
  const quote = quotes.filter((q) => OPEN.includes(q.status) && (only === undefined || q._id === only)).sort((a, b) => b.createdAt - a.createdAt || b.number - a.number)[0];
  if (!quote || quote.totalCents <= 0) return false;
  await ctx.db.patch(quote._id, { status: "Approved", approvedAt: now, changesRequestedAt: undefined });
  await logEvent(ctx, quote._id, "approved", byName, "Approved: the project is Closed Won", now);
  return true;
}
