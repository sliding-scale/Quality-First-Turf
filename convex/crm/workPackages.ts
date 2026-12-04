import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireProject } from "./lib/access";
import { allows, levelsOf } from "./lib/permissions";
import { sendMail } from "./automationSend";
import { followUpHtml, isEmail } from "./lib/automationRules";
import { safeMessage, zohoSettings } from "./zohoMailSync";
import {
  budgetLineProblem,
  budgetTotalCents,
  DEFAULT_LINK_DAYS,
  expiryFrom,
  installDays,
  linkDaysProblem,
  MAX_BUDGET_LINES,
  MAX_INSTALL_DAYS,
  shareState,
} from "./lib/workPackage";
import { installVisitsOf, syncInstallDays, workingDaysOf } from "./lib/installDays";

/** A project's installer work package (PRD 4.3, plan 2026-11-20-work-packages): scope, schedule, site access, the installer budget, the files that
 *  go with it and a secret expiring link to share it. It is Preplanning work, so it follows the Preplanning module. The budget is priced, so it needs
 *  the Prices module as well. The page behind the link is crm/clientWorkPackage.ts. */

async function projectOf(ctx: QueryCtx, id: Id<"opportunities">, need: "view" | "edit") {
  const p = await ctx.db.get(id);
  if (p === null || p.outcome !== "won") throw new ConvexError("A work package starts once the project is Closed Won.");
  const staff = await requireProject(ctx, p, "pipelinePreplanning", need);
  return { p, staff };
}

const packageOf = (ctx: QueryCtx, id: Id<"opportunities">) => ctx.db.query("workPackages").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).unique();

function newToken(): string {
  return crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
}

function text(value: string, max: number, what: string): string {
  const t = value.trim();
  if (t.length > max) throw new ConvexError(`${what} is too long (${max.toLocaleString("en-US")} characters at most).`);
  return t;
}

export const get = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, args) => {
    const p = await ctx.db.get(args.id);
    if (p === null || p.outcome !== "won") return null;
    const staff = await requireProject(ctx, p, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const w = await packageOf(ctx, p._id);
    const files = await ctx.db.query("opportunityFiles").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(200);
    const crewRows = await Promise.all((p.crewIds ?? []).map((id) => ctx.db.get(id)));
    const installerRows = await Promise.all((p.installerIds ?? []).map((id) => ctx.db.get(id)));
    const quoteFiles = await quoteFilesOf(ctx, p._id);
    const take = await ctx.db.query("takeoffLines").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(500);
    const now = Date.now();
    const installs = await installVisitsOf(ctx, p._id);
    const budgetLines = costs ? (w?.budgetLines ?? []) : [];
    return {
      saved: w !== null,
      scope: w?.scope ?? "",
      targetStartDate: w?.targetStartDate ?? null,
      startDate: w?.startDate ?? null,
      endDate: w?.endDate ?? null,
      scheduleNotes: w?.scheduleNotes ?? "",
      siteAccess: w?.siteAccess ?? "",
      customerAvailability: w?.customerAvailability ?? "",
      installerNotes: w?.installerNotes ?? "",
      includeMaterials: w?.includeMaterials ?? true,
      includeSitePlan: w?.includeSitePlan ?? true,
      hasSitePlan: (await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).first()) !== null,
      fileIds: (w?.fileIds ?? []).filter((id) => files.some((f) => f._id === id)),
      files: files.map((f) => ({ id: f._id, name: f.name, kind: f.kind, contentType: f.contentType })),
      quoteFileIds: (w?.quoteFileIds ?? []).filter((id) => quoteFiles.some((f) => f.id === id)),
      quoteFiles,
      /** Whether the project has a signed contract upload, which never goes in the package (it holds the customer's prices). */
      hasContract: p.signedContractId !== undefined,
      budgetLines,
      budgetTotalCents: budgetTotalCents(budgetLines),
      canSeeBudget: costs,
      crews: crewRows.filter((c): c is Doc<"crews"> => c !== null).map((c) => ({ id: c._id, name: c.name, leadName: c.leadName, phone: c.phone, availability: c.availability ?? "", rateCents: costs ? c.rateCents ?? null : null })),
      installers: installerRows.filter((u): u is Doc<"users"> => u !== null).map((u) => ({ id: u._id, name: u.name, email: u.email })),
      materials: take.map((l) => ({ name: l.name, unit: l.unit, qty: l.qtyOverride ?? l.calcQty ?? 0 })),
      /** The installation visits on the Schedule, however they were booked: how many, and when the first one is. */
      installVisits: { count: installs.length, first: installs[0]?.start ?? null },
      share: w ? { state: shareState(w, now), token: shareState(w, now) === "live" ? w.shareToken ?? null : null, expiresAt: w.shareExpiresAt ?? null } : { state: "none" as const, token: null, expiresAt: null },
      updatedAt: w?.updatedAt ?? null,
      updatedByName: w?.updatedByName ?? null,
      defaultLinkDays: DEFAULT_LINK_DAYS,
    };
  },
});

const day = v.optional(v.number());
const budgetLine = v.object({ description: v.string(), quantity: v.number(), unit: v.string(), rateCents: v.number() });

export const save = mutation({
  args: {
    id: v.id("opportunities"),
    scope: v.string(),
    targetStartDate: day,
    startDate: day,
    endDate: day,
    scheduleNotes: v.string(),
    siteAccess: v.string(),
    customerAvailability: v.string(),
    installerNotes: v.string(),
    includeMaterials: v.boolean(),
    /** Left out: the package keeps its choice (the site plan goes with it unless it was turned off). */
    includeSitePlan: v.optional(v.boolean()),
    fileIds: v.array(v.id("opportunityFiles")),
    /** Left out: the package keeps the quote files it has. */
    quoteFileIds: v.optional(v.array(v.id("quoteAttachments"))),
    /** Ignored for someone who cannot see prices: the lines on the package stay as they were. */
    budgetLines: v.optional(v.array(budgetLine)),
    now: v.number(),
  },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    for (const d of [args.targetStartDate, args.startDate, args.endDate]) if (d !== undefined && (!Number.isFinite(d) || d < 0)) throw new ConvexError("Check the dates.");
    if (args.startDate !== undefined && args.endDate !== undefined && args.endDate < args.startDate) throw new ConvexError("The end date is before the start date.");
    if (installDays(args.startDate, args.endDate, await workingDaysOf(ctx, p.businessId)).length > MAX_INSTALL_DAYS) {
      throw new ConvexError(`An installation can cover up to ${MAX_INSTALL_DAYS} working days. Check the dates.`);
    }
    const fileIds = [...new Set(args.fileIds)];
    if (fileIds.length > 50) throw new ConvexError("A work package can carry up to 50 files.");
    for (const id of fileIds) {
      const f = await ctx.db.get(id);
      if (f === null || f.opportunityId !== p._id) throw new ConvexError("One of the files is not on this project.");
    }
    const existing = await packageOf(ctx, p._id);
    let quoteFileIds = existing?.quoteFileIds ?? [];
    if (args.quoteFileIds !== undefined) {
      const mine = new Set((await quoteFilesOf(ctx, p._id)).map((f) => f.id as string));
      quoteFileIds = [...new Set(args.quoteFileIds)];
      if (quoteFileIds.length > 50 || quoteFileIds.some((id) => !mine.has(id))) throw new ConvexError("One of the quote's files is not on this project.");
    }
    let budgetLines = existing?.budgetLines ?? [];
    if (allows(staff.levels.prices, "view") && args.budgetLines !== undefined) {
      if (args.budgetLines.length > MAX_BUDGET_LINES) throw new ConvexError(`A budget can have up to ${MAX_BUDGET_LINES} lines.`);
      for (const l of args.budgetLines) {
        const why = budgetLineProblem(l);
        if (why) throw new ConvexError(why);
      }
      budgetLines = args.budgetLines.map((l) => ({ description: l.description.trim(), quantity: l.quantity, unit: l.unit.trim(), rateCents: l.rateCents }));
    }
    const row = {
      scope: text(args.scope, 10000, "The scope"),
      targetStartDate: args.targetStartDate,
      startDate: args.startDate,
      endDate: args.endDate,
      scheduleNotes: text(args.scheduleNotes, 3000, "The schedule notes"),
      siteAccess: text(args.siteAccess, 3000, "The site access notes"),
      customerAvailability: text(args.customerAvailability, 3000, "The customer availability"),
      installerNotes: text(args.installerNotes, 5000, "The notes for installers"),
      includeMaterials: args.includeMaterials,
      includeSitePlan: args.includeSitePlan ?? existing?.includeSitePlan,
      fileIds,
      quoteFileIds,
      budgetLines,
      updatedAt: args.now,
      updatedByName: staff.name,
    };
    let id = existing?._id;
    if (id) await ctx.db.patch(id, row);
    else id = await ctx.db.insert("workPackages", { businessId: p.businessId, opportunityId: p._id, ...row });
    // The install dates go on the Schedule for the team (D-136).
    await syncInstallDays(ctx, p._id, staff.userId, args.now);
    return id;
  },
});

/** The files attached to the project's quotes. */
async function quoteFilesOf(ctx: QueryCtx, id: Id<"opportunities">) {
  const out: { id: Id<"quoteAttachments">; name: string; contentType: string; from: string }[] = [];
  for (const q of await ctx.db.query("quotes").withIndex("by_opportunityId", (x) => x.eq("opportunityId", id)).take(50)) {
    for (const f of await ctx.db.query("quoteAttachments").withIndex("by_quoteId", (x) => x.eq("quoteId", q._id)).take(50)) {
      out.push({ id: f._id, name: f.name, contentType: f.contentType, from: `Quote #${q.number}` });
    }
  }
  return out;
}

async function mustExist(ctx: MutationCtx, id: Id<"opportunities">, need: "edit") {
  const { p, staff } = await projectOf(ctx, id, need);
  const w = await packageOf(ctx, p._id);
  if (w === null) throw new ConvexError("Save the work package first.");
  return { p, staff, w };
}

/** Makes (or replaces) the secret link. The old link stops working. */
export const share = mutation({
  args: { id: v.id("opportunities"), days: v.number(), now: v.number() },
  handler: async (ctx, args) => {
    const { w } = await mustExist(ctx, args.id, "edit");
    const why = linkDaysProblem(args.days);
    if (why) throw new ConvexError(why);
    const token = newToken();
    await ctx.db.patch(w._id, { shareToken: token, shareExpiresAt: expiryFrom(args.now, args.days) });
    return { token };
  },
});

export const revoke = mutation({
  args: { id: v.id("opportunities") },
  handler: async (ctx, args) => {
    const { w } = await mustExist(ctx, args.id, "edit");
    await ctx.db.patch(w._id, { shareToken: undefined, shareExpiresAt: undefined });
  },
});

/** What the email needs: who is sending, the package's live link and the project's name. An action cannot read the database itself. */
export const emailPrepare = internalQuery({
  args: { tokenIdentifier: v.string(), id: v.id("opportunities"), now: v.number() },
  handler: async (ctx, a) => {
    const user = await ctx.db.query("users").withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", a.tokenIdentifier)).unique();
    if (!user || user.status !== "active") throw new ConvexError("No access.");
    const p = await ctx.db.get(a.id);
    if (p === null || p.outcome !== "won") throw new ConvexError("A work package starts once the project is Closed Won.");
    if (!user.roles.includes("admin") && !user.businessIds.includes(p.businessId)) throw new ConvexError("No access to this business.");
    if (!allows(levelsOf(user.roles, user.permissions).pipelinePreplanning, "edit")) throw new ConvexError("Your role can view this but not change it.");
    const w = await packageOf(ctx, p._id);
    if (w === null || shareState(w, a.now) !== "live" || !w.shareToken) throw new ConvexError("Make a link first, then email it.");
    const business = await ctx.db.get(p.businessId);
    return { token: w.shareToken, expiresAt: w.shareExpiresAt ?? null, title: p.title, code: p.code, businessName: business?.name ?? "", staffEmail: user.email };
  },
});

/** Emails the work package's link to the installers, from the office mailbox through Zoho (D-155), with a copy to the sender. */
export const email = action({
  args: { id: v.id("opportunities"), to: v.array(v.string()), message: v.string(), origin: v.string() },
  handler: async (ctx, a): Promise<{ sent: number }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not signed in.");
    const prep: { token: string; expiresAt: number | null; title: string; code: string; businessName: string; staffEmail: string } =
      await ctx.runQuery(internal.crm.workPackages.emailPrepare, { tokenIdentifier: identity.tokenIdentifier, id: a.id, now: Date.now() });
    const to = [...new Set(a.to.map((t) => t.trim().toLowerCase()).filter(Boolean))];
    if (to.length === 0) throw new ConvexError("Add an email address to send to.");
    if (to.length > 10) throw new ConvexError("You can send to up to 10 addresses.");
    const bad = to.find((t) => !isEmail(t));
    if (bad) throw new ConvexError(`${bad} is not a usable email address.`);
    if (a.message.length > 5000) throw new ConvexError("The message is too long (5,000 characters at most).");
    let origin: string;
    try {
      const u = new URL(a.origin);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
      origin = u.origin;
    } catch {
      throw new ConvexError("The CRM's address could not be read. Reload the page.");
    }
    const link = `${origin}/w/${prep.token}`;
    const until = prep.expiresAt ? ` It works until ${new Date(prep.expiresAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}.` : "";
    const body = [a.message.trim() || `Here is the work package for ${prep.title} (${prep.code}).`, `Open it here: ${link}${until}`, prep.businessName].join("\n\n");
    const settings = zohoSettings();
    if (!settings.configured) throw new ConvexError("Email sending is not set up on this deployment yet.");
    const cc = isEmail(prep.staffEmail) && !to.includes(prep.staffEmail.toLowerCase()) ? prep.staffEmail : undefined;
    try {
      await sendMail(ctx, settings, { to: to.join(","), ...(cc ? { cc } : {}), subject: `Work package: ${prep.title} (${prep.code})`, html: followUpHtml(body, null) });
    } catch (err) {
      throw new ConvexError(`The email could not be sent: ${safeMessage(err)}`);
    }
    return { sent: to.length };
  },
});
