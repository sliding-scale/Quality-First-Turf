/* Approve and draft quote (user, 2026-11-28): the Draft quote is made at once, with the lines the approved visit works out. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { isProductPhotoPath } from "../../shared/productPhotos";
import { logEvent, newQuote } from "../quoteDraft";
import { quoteTotals } from "./quoteMath";
import { quoteMoneyOptions } from "./quoteOptions";
import { fillTakeoff } from "./takeoffFill";
import { visitLines } from "./visitQuote";
import { approveWonQuote } from "./wonQuote";

/** A project that already has a Draft keeps it (`existing`): it may have been edited by hand, so nothing on it is replaced. A price the list
 *  does not have is 0, to be typed in. `missing` says why no lines could be worked out. On a project already won, a fully priced quote is
 *  approved at once when the project has no approved one yet (`approved`). */
export async function draftFromVisit(ctx: MutationCtx, p: Doc<"opportunities">, staff: { name: string; userId: Id<"users"> }, now: number) {
  /** Approves it when the sale is already agreed and every line has a price, and fills the takeoff from it. */
  const settle = async (quoteId: Id<"quotes">) => {
    if (p.outcome !== "won") return false;
    const lines = await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quoteId)).take(500);
    if (lines.some((l) => l.kind !== "text" && l.unitPriceCents <= 0)) return false;
    if (!(await approveWonQuote(ctx, p._id, staff.name, now, quoteId))) return false;
    await fillTakeoff(ctx, p, staff.name, now);
    return true;
  };
  const quotes = await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", p._id)).take(50);
  const draft = quotes.filter((q) => q.status === "Draft").sort((a, b) => b.createdAt - a.createdAt || b.number - a.number)[0];
  if (draft) return { quoteId: draft._id, number: draft.number, existing: true, approved: await settle(draft._id), missing: null };
  const { lines, missing } = await visitLines(ctx, p);
  const quoteId = await newQuote(ctx, staff, { businessId: p.businessId, clientId: p.clientId, opportunityId: p._id, title: p.title.slice(0, 200), now });
  const rows = lines.map((l, position) => ({
    quoteId, position, kind: "item" as const, name: l.name, description: "", quantity: l.quantity, unitPriceCents: l.priceCents ?? 0, optional: false, selected: true, catalogueName: l.name,
    ...(l.imagePath && isProductPhotoPath(l.imagePath) ? { imagePath: l.imagePath } : {}), ...(l.photoIds.length ? { visitPhotoIds: l.photoIds.slice(0, 12) } : {}),
  }));
  for (const row of rows) await ctx.db.insert("quoteLineItems", row);
  await ctx.db.patch(quoteId, { totalCents: quoteTotals(rows, quoteMoneyOptions({}), 0).totalCents });
  if (rows.length > 0) await logEvent(ctx, quoteId, "edited", staff.name, "Lines filled from the site visit", now);
  const made = (await ctx.db.get(quoteId))!;
  return { quoteId, number: made.number, existing: false, approved: await settle(quoteId), missing: rows.length === 0 ? (missing ?? "The visit has nothing to price.") : null };
}
