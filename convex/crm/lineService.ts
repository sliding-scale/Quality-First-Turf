import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { canonicalService, serviceLabel, services } from "../shared/discovery";
import { siteAnswerValidator, visitSectionValidator } from "../schema";
import { requireModule, requireProject, type Staff } from "./lib/access";
import { logActivity } from "./lib/activity";
import { checkSiteAnswers, siteAnswersFor, type SiteAnswer } from "./lib/siteServices";
import { checkAddOns } from "./lib/visitAddOns";
import { checkVisit, MAX_AREAS, MAX_NOTES, visitRowOf, withSectionTotals, type VisitAreaInput } from "./lib/visitData";
import { ADD_SERVICE_REFUSAL, LOST_VISIT, mayAddService } from "./lib/visitRights";
import { resolveVisits, startingAddOns, startingAreas } from "./lib/visitSheets";
import { availableTypes } from "./catalogue";
import { priceMatches } from "./quotePrices";

/* A request's or a quote's Product / Service lines (Sal's feedback of 2026-12-29, D-259 item 1): the Name box suggests the price list as you
   type, and picking an item that is one of the customer form's services (lib/lineService.ts) asks that service's questions. The answers are
   kept the way Add a service on the Visit tab keeps them (D-181): the service joins the visit as locations, add-ons and answers. They go on
   the latest visit when one has been saved (recorded as a save of it), and always on the project's own visit copy, which the request page's
   overview, the next visit and "Fill from the site visit" read. An approved visit is locked (D-165), so nothing is added to it. */

/** Who reaches these: the screen the line is on. */
const fromV = v.union(v.literal("requests"), v.literal("quotes"), v.literal("jobs"));

const areaV = v.object({
  id: v.string(), label: v.string(), service: v.string(), installType: v.string(), product: v.optional(v.string()),
  length: v.union(v.number(), v.null()), width: v.union(v.number(), v.null()), quantity: v.union(v.number(), v.null()),
  notes: v.string(), photoIds: v.array(v.id("_storage")), sections: v.optional(v.array(visitSectionValidator)),
});

const APPROVED = "This project's visit is approved and locked, so a new service's questions are asked on a follow-up visit (the + on the Visit tab).";

/** The price-list items matching the text, for the Name box. The same list as the quote builder's "Add from price list". */
export const suggest = query({
  args: { businessId: v.id("businesses"), clientId: v.optional(v.id("clients")), search: v.string(), from: fromV, productType: v.optional(v.string()) },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, a.from, "view");
    return priceMatches(ctx, a.businessId, a.clientId, a.search.slice(0, 200), a.productType?.slice(0, 200));
  },
});

/** The product types the Name box offers before anything is typed (Sal's feedback, D-260), with how many items each holds. */
export const productTypes = query({
  args: { businessId: v.id("businesses"), from: fromV },
  handler: async (ctx, a) => {
    await requireModule(ctx, a.businessId, a.from, "view");
    return availableTypes(ctx, a.businessId);
  },
});

/** Where a new service's answers would go, and why they cannot (null when they can). */
async function targetOf(ctx: QueryCtx, o: Doc<"opportunities">, staff: Staff) {
  const visits = await resolveVisits(ctx, o);
  const saved = visits.some((r) => r.sheet !== null);
  // With no visit saved yet, every visit starts from the project's copy, so that is where they go.
  const target = saved ? visits[visits.length - 1] : null;
  let locked: string | null = null;
  if (target) {
    if (target.sheet?.approvedAt !== undefined) locked = APPROVED;
    else if (target.event.status === "lost") locked = LOST_VISIT;
    else if (!mayAddService(staff.userId, staff.roles, target.event, o)) locked = ADD_SERVICE_REFUSAL;
  }
  const row = await visitRowOf(ctx, o._id);
  const areas: VisitAreaInput[] = target ? target.areas : await startingAreas(ctx, o);
  const addOns = target ? target.addOns : await startingAddOns(ctx, o);
  const siteAnswers: SiteAnswer[] = target ? target.siteAnswers : (row?.siteAnswers ?? []);
  return { visits, target, locked, row, areas, addOns, siteAnswers };
}

const onVisitOf = (areas: readonly { service: string }[]) => [...new Set(areas.map((a) => canonicalService(a.service)).filter(Boolean))];

/** What the questions dialog needs before it opens: the services already on the visit (asked there, not again), whether a service may be
 *  added at all, and the customer form's request and the answers given on site, so the questions open filled in as on Add a service. */
export const context = query({
  args: { opportunityId: v.id("opportunities"), from: fromV },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.opportunityId);
    if (o === null) return null;
    const staff = await requireProject(ctx, o, a.from, "view");
    const t = await targetOf(ctx, o, staff);
    const form = o.sourceProjectId ? await ctx.db.get(o.sourceProjectId) : null;
    return {
      onVisit: onVisitOf(t.areas),
      locked: t.locked,
      request: form ? { services: form.services, products: form.products, answers: form.answers, notes: form.notes, measurements: form.measurements } : null,
      siteAnswers: t.siteAnswers,
    };
  },
});

/** Adds the services picked on a line, with their questions' answers, to the project's visit (see the top of the file). */
export const saveAnswers = mutation({
  args: {
    opportunityId: v.id("opportunities"),
    from: fromV,
    added: v.object({
      services: v.array(v.string()),
      areas: v.array(areaV),
      addOns: v.array(v.object({ question: v.string(), name: v.string(), quantity: v.number() })),
      answers: v.array(siteAnswerValidator),
    }),
    now: v.number(),
  },
  handler: async (ctx, a) => {
    const o = await ctx.db.get(a.opportunityId);
    if (o === null) throw new ConvexError("That project no longer exists.");
    const staff = await requireProject(ctx, o, a.from, "edit");
    const added = a.added;
    if (added.services.length === 0 || added.services.length > 5 || added.areas.length > MAX_AREAS) throw new ConvexError("The answers could not be read. Pick the item again.");
    if (added.services.some((s) => !(services as readonly string[]).includes(s))) throw new ConvexError("An answer belongs to a service that does not exist.");
    if (added.areas.some((x) => !added.services.includes(x.service))) throw new ConvexError("The answers could not be read. Pick the item again.");
    // Photos are added on the Visit tab; these pages take none.
    if (added.areas.some((x) => x.photoIds.length > 0 || (x.sections ?? []).some((s) => s.photoIds.length > 0))) throw new ConvexError("Photos are added on the Visit tab.");

    const t = await targetOf(ctx, o, staff);
    if (t.locked) throw new ConvexError(t.locked);
    const had = onVisitOf(t.areas);
    const again = added.services.find((s) => had.includes(canonicalService(s)));
    if (again) throw new ConvexError(`${serviceLabel(again)} is already on the visit. Its questions are on the Visit tab.`);

    const areas = [...t.areas, ...added.areas.map((x) => withSectionTotals({ ...x, label: x.label.trim() }))];
    const addOns = [...t.addOns, ...added.addOns.filter((x) => !t.addOns.some((y) => y.question === x.question && y.name === x.name))];
    const siteAnswers = siteAnswersFor([...t.siteAnswers.filter((x) => !added.services.includes(x.service)), ...added.answers], areas);
    // A location the customer gave no place keeps a blank name for the salesperson to fill in on the visit (D-227), so only the rest is checked here.
    const problem = checkVisit({ notes: "", areas: areas.map((x) => ({ ...x, label: x.label.trim() || "-" })) }) ?? checkAddOns(addOns) ?? checkSiteAnswers(siteAnswers);
    if (problem) throw new ConvexError(problem);

    const stamp = { updatedAt: a.now, updatedByName: staff.name };
    if (t.target) {
      const { event, sheet } = t.target;
      // Earlier visits that were never saved keep what they showed, as a save of the Visit tab leaves them.
      for (const earlier of t.visits.slice(0, -1)) {
        if (earlier.sheet === null) await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId: o._id, eventId: earlier.event._id, areas: earlier.areas, addOns: earlier.addOns, siteAnswers: earlier.siteAnswers, ...stamp });
      }
      if (sheet) await ctx.db.patch(sheet._id, { areas, addOns, siteAnswers, ...stamp });
      else await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId: o._id, eventId: event._id, areas, addOns, siteAnswers, ...stamp });
      await ctx.db.insert("visitSheetSaves", { businessId: o.businessId, opportunityId: o._id, eventId: event._id, what: "saved", areas, addOns, siteAnswers, savedAt: a.now, savedByName: staff.name });
    }
    // The project's copy follows the latest visit, as a save of the Visit tab keeps it.
    if (t.row) await ctx.db.patch(t.row._id, { areas, addOns, siteAnswers, ...stamp });
    else {
      const notes = o.sourceProjectId ? ((await ctx.db.get(o.sourceProjectId))?.notes ?? "") : "";
      await ctx.db.insert("opportunityVisits", { businessId: o.businessId, opportunityId: o._id, notes: notes.slice(0, MAX_NOTES), areas, addOns, siteAnswers, ...stamp });
    }
    const where = a.from === "quotes" ? "a quote line" : a.from === "jobs" ? "a job line" : "a request line";
    for (const service of added.services) {
      await logActivity(ctx, { businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, staff, title: `Service added from ${where}: ${serviceLabel(service)}`, detail: t.target?.event.title ?? "Before the visit" });
    }
    return null;
  },
});
