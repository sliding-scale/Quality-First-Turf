/* Approve and draft quote (user, 2026-11-28): the Draft quote is made at once, with the lines the approved visit works out. Each visit
   gets a quote of its own (D-166). */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { isProductPhotoPath } from "../../shared/productPhotos";
import { logEvent, newQuote } from "../quoteDraft";
import { quoteTotals } from "./quoteMath";
import { quoteMoneyOptions } from "./quoteOptions";
import type { SiteAnswer } from "./siteServices";
import type { AddOn } from "./visitAddOns";
import type { VisitAreaInput } from "./visitData";
import { visitLines } from "./visitQuote";
import { approveWonQuote } from "./wonQuote";

type Visit = { event: Doc<"calendarEvents">; areas: VisitAreaInput[]; addOns: AddOn[]; siteAnswers?: SiteAnswer[] };
type Line = Awaited<ReturnType<typeof visitLines>>["lines"][number];

/** A visit line as a new quote line. A price the list does not have is 0, to be typed in. */
const row = (quoteId: Id<"quotes">, l: Line, position: number) => ({
  quoteId, position, kind: "item" as const, name: l.name, description: "", quantity: l.quantity, unitPriceCents: l.priceCents ?? 0, optional: false, selected: true, catalogueName: l.name,
  ...(l.imagePath && isProductPhotoPath(l.imagePath) ? { imagePath: l.imagePath } : {}), ...(l.photoIds.length ? { visitPhotoIds: l.photoIds.slice(0, 12) } : {}),
});

/** Brings a Draft made before each visit had its own quote up to date: matching lines take the visit's quantity and photos and keep their
 *  price and wording, new lines are added, and nothing is removed. */
async function updateFromVisit(ctx: MutationCtx, quote: Doc<"quotes">, lines: Line[], byName: string, now: number) {
  const read = () => ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quote._id)).take(500);
  const have = await read();
  const matched = new Set<Id<"quoteLineItems">>();
  let position = have.reduce((max, l) => Math.max(max, l.position + 1), 0);
  for (const l of lines) {
    const old = have.find((h) => h.kind !== "text" && h.catalogueName === l.name && !matched.has(h._id));
    if (!old) {
      await ctx.db.insert("quoteLineItems", row(quote._id, l, position++));
      continue;
    }
    matched.add(old._id);
    await ctx.db.patch(old._id, { quantity: l.quantity, ...(l.photoIds.length ? { visitPhotoIds: l.photoIds.slice(0, 12) } : {}) });
  }
  const totals = quoteTotals(await read(), quoteMoneyOptions(quote), quote.depositCollectedCents ?? 0);
  await ctx.db.patch(quote._id, { totalCents: totals.totalCents });
  await logEvent(ctx, quote._id, "edited", byName, "Updated from the site visit", now);
}

/** The visit's quote. A consultation takes over a Draft made before visits had quotes of their own (`existing`); every other approval makes
 *  a new one. `missing` says why no lines could be worked out. On a project already won, a fully priced quote is approved at once when the
 *  project has no approved one yet (`approved`). */
export async function draftFromVisit(ctx: MutationCtx, p: Doc<"opportunities">, staff: { name: string; userId: Id<"users"> }, now: number, visit: Visit) {
  /** Approves it when the sale is already agreed and every line has a price. */
  const settle = async (quoteId: Id<"quotes">) => {
    if (p.outcome !== "won") return false;
    const lines = await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quoteId)).take(500);
    if (lines.some((l) => l.kind !== "text" && l.unitPriceCents <= 0)) return false;
    return approveWonQuote(ctx, p._id, staff.name, now, quoteId);
  };
  const quotes = await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", p._id)).take(50);
  const older = visit.event.type === "consultation" && !quotes.some((q) => q.visitEventId !== undefined)
    ? quotes.filter((q) => q.status === "Draft").sort((a, b) => b.createdAt - a.createdAt || b.number - a.number)[0]
    : undefined;
  const { lines, missing } = await visitLines(ctx, p, visit);
  const nothing = lines.length === 0 ? (missing ?? "The visit has nothing to price.") : null;
  if (older) {
    await ctx.db.patch(older._id, { visitEventId: visit.event._id });
    await updateFromVisit(ctx, older, lines, staff.name, now);
    return { quoteId: older._id, number: older.number, existing: true, approved: await settle(older._id), missing: nothing };
  }
  // The quote belongs to the project's salesperson (else whoever the visit was assigned to), not to whoever approved it.
  const sellerId = p.salespersonId ?? visit.event.assigneeIds[0];
  const seller = sellerId ? await ctx.db.get(sellerId) : null;
  const title = visit.event.type === "consultation" ? p.title : `${p.title} (${visit.event.visitName ?? visit.event.title.split(":")[0]})`;
  const quoteId = await newQuote(ctx, staff, {
    businessId: p.businessId, clientId: p.clientId, opportunityId: p._id, title: title.slice(0, 200), now, visitEventId: visit.event._id,
    ...(seller ? { salesperson: seller.name } : {}),
  });
  const rows = lines.map((l, position) => row(quoteId, l, position));
  for (const r of rows) await ctx.db.insert("quoteLineItems", r);
  await ctx.db.patch(quoteId, { totalCents: quoteTotals(rows, quoteMoneyOptions({}), 0).totalCents });
  if (rows.length > 0) await logEvent(ctx, quoteId, "edited", staff.name, "Lines filled from the site visit", now);
  const made = (await ctx.db.get(quoteId))!;
  return { quoteId, number: made.number, existing: false, approved: await settle(quoteId), missing: nothing };
}
