/* One sheet of work areas per visit (D-133). Which Schedule items are visits, what each one holds, and removing them with their project. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { choiceForLabel, productOf } from "./formChoices";
import { placeName, type SiteAnswer } from "./siteServices";
import { addOnsFromAnswers } from "./visitAddOns";
import { visitRowOf, type VisitAreaInput } from "./visitData";

/** The one "L x W ft" a customer form answer recorded for this area, or nulls when it had none or had several rectangles. */
function dimensionsFromAnswers(answers: { question: string; value: string }[], m: { label: string; service?: string; installType?: string }): { length: number | null; width: number | null } {
  const none = { length: null, width: null };
  if (!m.service) return none;
  const prefix = `${m.installType ?? ""}: ${m.label}: `;
  const hit = answers.find((a) => a.question === `${m.service} area detail` && a.value.startsWith(prefix));
  const match = hit?.value.slice(prefix.length).match(/^([\d.]+) x ([\d.]+) ft = /);
  if (!match) return none;
  const length = Number(match[1]);
  const width = Number(match[2]);
  return length > 0 && width > 0 ? { length, width } : none;
}

/** What a project's first visit starts from: the project's saved copy, else the customer form's work areas, else the areas the customer
 *  named and sized on the form, so the salesperson confirms them (and adds photos) instead of typing them again (client, 2026-11-24). */
export async function startingAreas(ctx: QueryCtx, o: Doc<"opportunities">): Promise<VisitAreaInput[]> {
  const row = await visitRowOf(ctx, o._id);
  if (row) return row.areas;
  const projectId = o.sourceProjectId;
  if (!projectId) return [];
  const rows = await ctx.db.query("workAreas").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(100);
  if (rows.length > 0) {
    return rows.map((w, i) => ({ id: `form-${i}`, label: w.label, service: w.service ?? "", installType: w.installType ?? "", length: w.length, width: w.width, quantity: w.quantity, notes: w.notes, photoIds: w.photoIds }));
  }
  const form = await ctx.db.get(projectId);
  if (!form) return [];
  return form.measurements.map((m, i) => {
    const size = m.squareFeet ?? m.linearFeet;
    const choice = m.service ? { service: m.service, installType: m.installType ?? "" } : choiceForLabel(form.answers, m.label);
    const owner = { label: m.label, service: choice?.service ?? "", installType: choice?.installType ?? "" };
    // Requests saved before the form kept length and width only have them in the answers ("Deluxe: Back yard: 20 x 23 ft = 460 sq ft").
    const dims = m.length === null && m.width === null ? dimensionsFromAnswers(form.answers, owner) : { length: m.length, width: m.width };
    return {
      // A measurement the customer gave no place for is named after its type on the form; the visit leaves it blank to be named (D-227).
      id: `form-${i}`, label: placeName(m.label, owner.service, owner.installType), service: owner.service, installType: owner.installType, length: dims.length, width: dims.width,
      quantity: dims.length === null && dims.width === null ? size : null, notes: "", photoIds: [],
    };
  });
}

/** The consultation, then the follow-up visits by date: a follow-up comes after the consultation even when it is dated before it, so it is the
 *  latest visit (user, 2026-11-28). Construction visits have their own tab. */
export async function projectVisits(ctx: QueryCtx, opportunityId: Id<"opportunities">) {
  const events = await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).take(100);
  const followUp = (e: Doc<"calendarEvents">) => (e.type === "consultation" ? 0 : 1);
  return events.filter((e) => e.type === "consultation" || (e.type === "visit" && e.visitKind === undefined)).sort((x, y) => followUp(x) - followUp(y) || x.start - y.start);
}

/** The add-ons a project's first visit starts from: the project's saved copy, else the customer form's. */
export async function startingAddOns(ctx: QueryCtx, o: Doc<"opportunities">) {
  const row = await visitRowOf(ctx, o._id);
  if (row?.addOns) return row.addOns;
  const form = o.sourceProjectId ? await ctx.db.get(o.sourceProjectId) : null;
  return form ? addOnsFromAnswers(form.answers) : [];
}

/** Each visit with its saved sheet (or null) and the areas and add-ons it shows: its own, or else those of the visit before it. */
export async function resolveVisits(ctx: QueryCtx, o: Doc<"opportunities">) {
  const sheets = await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).take(100);
  let carried = await startingAreas(ctx, o);
  const form = o.sourceProjectId ? await ctx.db.get(o.sourceProjectId) : null;
  // An area with no product of its own (from the form, or saved before there was one) shows the one chosen on the form.
  const withProducts = (areas: VisitAreaInput[]) =>
    areas.map((a) => ({ ...a, product: a.product ?? (form && a.installType ? productOf(form, a.service, a.installType) : "") }));
  let addOns = await startingAddOns(ctx, o);
  // The answers given on site for services added there (D-181) carry over like the areas.
  let siteAnswers: SiteAnswer[] = (await visitRowOf(ctx, o._id))?.siteAnswers ?? [];
  const out: { event: Doc<"calendarEvents">; sheet: Doc<"visitSheets"> | null; areas: VisitAreaInput[]; addOns: typeof addOns; siteAnswers: SiteAnswer[] }[] = [];
  for (const event of await projectVisits(ctx, o._id)) {
    const sheet = sheets.find((s) => s.eventId === event._id) ?? null;
    carried = sheet ? sheet.areas : carried;
    addOns = sheet?.addOns ?? addOns;
    siteAnswers = sheet ? (sheet.siteAnswers ?? []) : siteAnswers;
    out.push({ event, sheet, areas: withProducts(carried), addOns, siteAnswers });
  }
  return out;
}

/** Whether this Schedule item is a visit the office has approved, which locks it (D-165). */
export async function isApprovedVisit(ctx: QueryCtx, event: Doc<"calendarEvents">) {
  if (!event.opportunityId) return false;
  const sheets = await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", event.opportunityId!)).take(100);
  return sheets.some((s) => s.eventId === event._id && s.approvedAt !== undefined);
}

/** Why a request cannot be quoted or moved to the quote stages yet (D-165, D-166), or null once one of its visits is approved. */
export async function quoteStageBlock(ctx: QueryCtx, opportunityId: Id<"opportunities">): Promise<string | null> {
  const sheets = await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).take(100);
  const live = (await projectVisits(ctx, opportunityId)).filter((e) => e.status !== "lost");
  const own = sheets.filter((s) => live.some((e) => e._id === s.eventId));
  if (own.some((s) => s.approvedAt !== undefined)) return null;
  if (live.length === 0) return "Book the on-site consultation first. A project is quoted once a visit is completed and approved.";
  if (own.some((s) => s.completedAt !== undefined)) return "The visit is completed and waiting for the office to approve it. A project is quoted once the office presses Approve and draft quote.";
  return "The visit is not completed yet. The assigned salesperson fills in the consultation worksheet and presses Save and complete visit, then the office approves it.";
}

/** Why a quote cannot be made for this project yet (D-166), or null. A won project, and one that already has a quote, are not held back. */
export async function newQuoteBlock(ctx: QueryCtx, project: Doc<"opportunities">): Promise<string | null> {
  if (project.pipeline !== "Sales" || project.outcome === "won") return null;
  const quotes = await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", project._id)).take(50);
  if (quotes.some((q) => q.status !== "Archived")) return null;
  return quoteStageBlock(ctx, project._id);
}

/** Removes a project's visit sheets and their saves (used when the project itself is deleted). */
export async function deleteVisitSheets(ctx: MutationCtx, opportunityId: Id<"opportunities">) {
  for (const s of await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).take(200)) await ctx.db.delete(s._id);
  for (const s of await ctx.db.query("visitSheetSaves").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).take(1000)) await ctx.db.delete(s._id);
}
