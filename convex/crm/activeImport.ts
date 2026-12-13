import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { newShortCode } from "../projects/shortCode";
import { clientSearchText, normalizeClientInput, opportunitySearchText } from "./lib/clientInput";
import { applyAllocation, financeAfterChange, invoiceSearchText, logInvoiceEvent, nextInvoiceNumber, settleInvoice } from "./lib/billing";
import { assignJobNumber } from "./lib/jobNumber";
import { quoteTotals } from "./lib/quoteMath";
import { DEFAULT_CONTRACT, logEvent } from "./quoteDraft";
import { stagesOf } from "./lib/stages";
import { checkCompanyDetails } from "./lib/companyDetails";
import { completeConstruction } from "./pipeline";
import { writeAssetUses } from "./lib/sitePlanAssetUses";

/* The client's active projects (D-186): each goes in at the stage the client gave, with what that stage needs taken as done: a completed and
   approved consultation, the quote (signed when the project is won), the job number, and, past Construction, the customer's sign-off.
   Internal: run from a terminal against the deployment you choose (dev for now).
     npx convex run crm/activeImport:importProject '{ ... }'
   It refuses a project the client already has under the same title, so running it twice makes no second copy. */

const ADMIN_EMAIL = "admin@qualityfirstturf.com";
const IMPORT_NOTE = "Imported from the client's active projects list";
const SIGNED_OUTSIDE = "signed outside Launchpad";

const line = v.object({
  kind: v.optional(v.union(v.literal("item"), v.literal("text"))),
  name: v.string(),
  description: v.string(),
  quantity: v.number(),
  unitPriceCents: v.number(),
});

export const importProject = internalMutation({
  args: {
    businessSlug: v.string(),
    client: v.object({
      type: v.union(v.literal("homeowner"), v.literal("contractor")),
      first: v.string(),
      last: v.string(),
      company: v.string(),
      phone: v.string(),
      emails: v.array(v.string()),
      street1: v.string(),
      city: v.string(),
      state: v.string(),
      zip: v.string(),
    }),
    title: v.string(),
    code: v.optional(v.string()),
    requestedAt: v.number(),
    pipeline: v.union(v.literal("Sales"), v.literal("Preplanning"), v.literal("Construction"), v.literal("Finance")),
    stage: v.string(),
    quotes: v.array(v.object({
      number: v.optional(v.number()),
      title: v.string(),
      createdAt: v.number(),
      clientMessage: v.string(),
      lines: v.array(line),
    })),
    /** A picture for the signature boxes of a won project's quotes (a stamp, not a signature). */
    stampImageId: v.optional(v.id("_storage")),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
  },
  handler: async (ctx, a) => {
    if (!stagesOf(a.pipeline).includes(a.stage)) throw new ConvexError(`"${a.stage}" is not a ${a.pipeline} stage.`);
    const won = a.pipeline !== "Sales";
    if (won && !a.stampImageId) throw new ConvexError("A won project needs the stamp picture for its signed quotes.");
    if (a.quotes.length === 0) throw new ConvexError("A project needs at least one quote.");
    const business = await ctx.db.query("businesses").withIndex("by_slug", (q) => q.eq("slug", a.businessSlug)).unique();
    if (!business) throw new ConvexError(`No business with the slug "${a.businessSlug}".`);
    const admin = (await ctx.db.query("users").take(500)).find((u) => u.email === ADMIN_EMAIL);
    if (!admin) throw new ConvexError(`No user ${ADMIN_EMAIL} to record the import under.`);
    const now = Date.now();
    const by = "Import";

    const client = await findOrAddClient(ctx, business._id, a.client, won, now);
    const existing = await ctx.db.query("opportunities").withIndex("by_clientId", (q) => q.eq("clientId", client._id)).take(200);
    if (existing.some((p) => p.title === a.title)) throw new ConvexError(`${client.name} already has a project called "${a.title}".`);

    const code = a.code ?? (await newShortCode(ctx));
    const opportunityId = await ctx.db.insert("opportunities", {
      businessId: business._id, clientId: client._id, code, title: a.title, pipeline: a.pipeline, stage: a.stage,
      requestedAt: a.requestedAt, stageEnteredAt: now, owner: "Unassigned",
      searchText: opportunitySearchText(client, { title: a.title, code, stage: a.stage }),
      ...(won ? { outcome: "won" as const, closedAt: now } : {}),
    });
    let project = (await ctx.db.get(opportunityId))!;
    if (won) await assignJobNumber(ctx, project);
    project = (await ctx.db.get(opportunityId))!;

    // The on-site consultation, completed and approved (D-165), so the project reads as quoted from a visit.
    const visitAt = Math.min(...a.quotes.map((q) => q.createdAt), now);
    const eventId = await ctx.db.insert("calendarEvents", {
      businessId: business._id, type: "consultation", title: `Consultation: ${a.title}`, opportunityId, clientId: client._id,
      start: visitAt, end: visitAt, anytime: true, assigneeIds: [], status: "completed", notes: `${IMPORT_NOTE}. The visit happened before Launchpad.`,
      repeat: "none", createdBy: admin._id, createdAt: now, updatedAt: now, offline: true,
    });
    await ctx.db.insert("visitSheets", {
      businessId: business._id, opportunityId, eventId, areas: [],
      completedAt: visitAt, completedByName: by, approvedAt: visitAt, approvedByName: by, updatedAt: now, updatedByName: by,
    });

    const quoteNumbers: number[] = [];
    for (const q of a.quotes) quoteNumbers.push(await addQuote(ctx, { business, client, opportunityId, eventId, q, won, stampImageId: a.stampImageId, by, now }));

    if (won) {
      await ctx.db.insert("workPackages", {
        businessId: business._id, opportunityId, scope: a.quotes.map((q) => q.title).join("\n"),
        ...(a.startDate !== undefined ? { startDate: a.startDate, targetStartDate: a.startDate } : {}),
        ...(a.endDate !== undefined ? { endDate: a.endDate } : {}),
        scheduleNotes: "", siteAccess: "", customerAvailability: "", installerNotes: "", budgetLines: [], fileIds: [], includeMaterials: true,
        updatedAt: now, updatedByName: by,
      });
    }
    // Past Construction the customer has signed off (PRD 4.6), outside Launchpad.
    if (a.pipeline === "Finance") {
      await ctx.db.insert("signoffs", {
        opportunityId, businessId: business._id, status: "signed", summary: `Work completed and ${SIGNED_OUTSIDE} (${IMPORT_NOTE}).`, punchSnapshot: [],
        createdBy: by, createdAt: a.endDate ?? now, signedBy: `${client.contactName} (${SIGNED_OUTSIDE})`, signedAt: a.endDate ?? now, signedVia: "device",
      });
    }

    await ctx.db.insert("stageHistory", { opportunityId, businessId: business._id, from: "", to: a.stage, byName: by, at: now, note: IMPORT_NOTE });
    await ctx.db.insert("activities", {
      businessId: business._id, clientId: client._id, opportunityId, title: "Project imported", detail: `${a.title}: ${a.pipeline}, ${a.stage}`, byName: by, byUserId: admin._id, at: now,
    });
    return { client: client.name, clientId: client._id, opportunityId, code, jobNumber: project.jobNumber ?? null, quoteNumbers };
  },
});

type ClientIn = { type: "homeowner" | "contractor"; first: string; last: string; company: string; phone: string; emails: string[]; street1: string; city: string; state: string; zip: string };

/** The client in this business with the same email, else a new one. A won project makes the client active. */
async function findOrAddClient(ctx: MutationCtx, businessId: Id<"businesses">, c: ClientIn, won: boolean, now: number): Promise<Doc<"clients">> {
  const email = (c.emails[0] ?? "").trim().toLowerCase();
  if (email) {
    const found = await ctx.db.query("clients").withIndex("by_business_and_email", (q) => q.eq("businessId", businessId).eq("email", email)).first();
    if (found) {
      if (won && found.status === "lead") await ctx.db.patch(found._id, { status: "active" });
      return (await ctx.db.get(found._id))!;
    }
  }
  const f = normalizeClientInput({ type: c.type, first: c.first, last: c.last, company: c.company, phone: c.phone, email, street1: c.street1, street2: "", city: c.city, state: c.state, zip: c.zip, notes: IMPORT_NOTE + "." });
  const id = await ctx.db.insert("clients", {
    businessId, ...f, status: won ? "active" : "lead",
    tags: f.type === "homeowner" ? ["Homeowner"] : f.company ? ["Company"] : [],
    isCompany: f.type === "contractor" && !!f.company, firstName: c.first.trim(), lastName: c.last.trim(),
    phones: f.phone ? [{ number: f.phone, description: "Main" }] : [],
    emails: c.emails.map((e, i) => ({ address: e.trim().toLowerCase(), description: i === 0 ? "Main" : "Other" })),
    properties: f.street1 ? [{ street1: f.street1, street2: "", city: f.city, state: f.state, zip: f.zip, country: "USA", lawnSize: "", lockedGate: false }] : [],
    createdAt: now, lastActivityAt: now, searchText: clientSearchText(f),
  });
  return (await ctx.db.get(id))!;
}

type QuoteIn = { number?: number; title: string; createdAt: number; signedAt?: number; clientMessage: string; lines: { kind?: "item" | "text"; name: string; description: string; quantity: number; unitPriceCents: number }[] };

/** One quote: approved and signed by both sides for a won project (D-170), awaiting response otherwise. Returns its number. */
async function addQuote(
  ctx: MutationCtx,
  a: { business: Doc<"businesses">; client: Doc<"clients">; opportunityId: Id<"opportunities">; eventId: Id<"calendarEvents">; q: QuoteIn; won: boolean; stampImageId?: Id<"_storage">; by: string; now: number },
): Promise<number> {
  const { business, client, q } = a;
  let number = q.number;
  if (number === undefined) {
    const last = await ctx.db.query("quotes").withIndex("by_business_and_number", (x) => x.eq("businessId", business._id)).order("desc").first();
    number = (last?.number ?? 0) + 1;
  }
  const taken = await ctx.db.query("quotes").withIndex("by_business_and_number", (x) => x.eq("businessId", business._id).eq("number", number)).first();
  if (taken) throw new ConvexError(`Quote #${number} already exists in ${business.name}.`);
  const lines = q.lines.map((l) => ({ ...l, kind: l.kind ?? ("item" as const), optional: false, selected: true }));
  const { totalCents } = quoteTotals(lines, { depositKind: "percent", depositValue: 0 }, 0);
  const sentAt = q.createdAt;
  const signedAt = a.won ? (q.signedAt ?? Math.max(q.createdAt, Math.min(a.now, q.createdAt + 86_400_000))) : undefined;
  const quoteId = await ctx.db.insert("quotes", {
    businessId: business._id, clientId: client._id, opportunityId: a.opportunityId, visitEventId: a.eventId, number, title: q.title,
    status: a.won ? "Approved" : "Awaiting response", salesperson: "", createdAt: q.createdAt, sentAt,
    ...(a.won && signedAt !== undefined && a.stampImageId
      ? {
          approvedAt: signedAt,
          signedBy: `${client.contactName} (${SIGNED_OUTSIDE})`, signatureImageId: a.stampImageId, signedAt,
          countersignedBy: `${business.name} (${SIGNED_OUTSIDE})`, countersignatureImageId: a.stampImageId, countersignedAt: signedAt,
        }
      : {}),
    introHeading: "", introText: "", clientMessage: q.clientMessage, contract: DEFAULT_CONTRACT, depositPercent: 0, depositKind: "percent", depositValue: 0,
    totalCents, clientView: { quantities: true, unitPrices: true, lineTotals: true, totals: true },
    searchText: [client.name, client.street1, client.city, client.state, client.zip, String(number), q.title].join(" "),
  });
  for (const [position, l] of lines.entries()) await ctx.db.insert("quoteLineItems", { quoteId, position, ...l });
  await logEvent(ctx, quoteId, "created", a.by, `Quote created (${IMPORT_NOTE})`, q.createdAt);
  await logEvent(ctx, quoteId, "awaiting", a.by, "Given to the client before Launchpad", sentAt);
  if (a.won && signedAt !== undefined) {
    await logEvent(ctx, quoteId, "approved", a.by, "Approved before Launchpad", signedAt);
    await logEvent(ctx, quoteId, "signed", a.by, `Contract ${SIGNED_OUTSIDE}`, signedAt);
  }
  return number;
}

/** Takes the decision number out of the words staff see on imported projects (the first run wrote "(D-186)" into them). Safe to run again. */
export const tidyImportNotes = internalMutation({
  args: { ids: v.array(v.id("opportunities")) },
  handler: async (ctx, a) => {
    const fix = (s: string) => s.replace(" (D-186)", "");
    let changed = 0;
    for (const id of a.ids) {
      for (const e of await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(50)) {
        if (e.notes !== fix(e.notes)) { await ctx.db.patch(e._id, { notes: fix(e.notes) }); changed++; }
      }
      for (const h of await ctx.db.query("stageHistory").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(50)) {
        if (h.note && h.note !== fix(h.note)) { await ctx.db.patch(h._id, { note: fix(h.note) }); changed++; }
      }
      for (const s of await ctx.db.query("signoffs").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(10)) {
        if (s.summary !== fix(s.summary)) { await ctx.db.patch(s._id, { summary: fix(s.summary) }); changed++; }
      }
      for (const qt of await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", id)).take(10)) {
        for (const ev of await ctx.db.query("quoteEvents").withIndex("by_quoteId", (q) => q.eq("quoteId", qt._id)).take(50)) {
          if (ev.detail !== fix(ev.detail)) { await ctx.db.patch(ev._id, { detail: fix(ev.detail) }); changed++; }
        }
      }
    }
    return changed;
  },
});

const quoteIn = v.object({
  number: v.optional(v.number()),
  title: v.string(),
  createdAt: v.number(),
  signedAt: v.optional(v.number()),
  clientMessage: v.string(),
  lines: v.array(line),
});

async function businessBySlug(ctx: MutationCtx, slug: string) {
  const business = await ctx.db.query("businesses").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
  if (!business) throw new ConvexError(`No business with the slug "${slug}".`);
  return business;
}

async function projectByCode(ctx: MutationCtx, businessId: Id<"businesses">, code: string) {
  const project = (await ctx.db.query("opportunities").withIndex("by_business_and_requestedAt", (q) => q.eq("businessId", businessId)).take(2000)).find((p) => p.code === code);
  if (!project) throw new ConvexError(`No project ${code} in that business.`);
  return project;
}

/** Puts the client's real estimate in place of a stand-in quote ("line items to follow"): its number, date, lines and note. The quote keeps its
 *  status and signatures. The project's request date and its consultation move back to the estimate's date. */
export const replaceQuote = internalMutation({
  args: { businessSlug: v.string(), number: v.number(), quote: quoteIn },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const old = await ctx.db.query("quotes").withIndex("by_business_and_number", (q) => q.eq("businessId", business._id).eq("number", a.number)).unique();
    if (!old) throw new ConvexError(`Quote #${a.number} does not exist in ${business.name}.`);
    const number = a.quote.number ?? a.number;
    if (number !== a.number) {
      const taken = await ctx.db.query("quotes").withIndex("by_business_and_number", (q) => q.eq("businessId", business._id).eq("number", number)).first();
      if (taken) throw new ConvexError(`Quote #${number} already exists in ${business.name}.`);
    }
    if (a.quote.lines.length === 0) throw new ConvexError("A quote needs at least one line.");
    const lines = a.quote.lines.map((l) => ({ ...l, kind: l.kind ?? ("item" as const), optional: false, selected: true }));
    const { totalCents } = quoteTotals(lines, { depositKind: "percent", depositValue: 0 }, 0);
    for (const l of await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", old._id)).take(500)) await ctx.db.delete(l._id);
    for (const [position, l] of lines.entries()) await ctx.db.insert("quoteLineItems", { quoteId: old._id, position, ...l });
    const at = a.quote.createdAt;
    const signedAt = old.signedAt !== undefined ? (a.quote.signedAt ?? at) : undefined;
    const client = await ctx.db.get(old.clientId);
    await ctx.db.patch(old._id, {
      number, title: a.quote.title, createdAt: at, sentAt: at, clientMessage: a.quote.clientMessage, totalCents,
      ...(signedAt !== undefined ? { approvedAt: signedAt, signedAt, countersignedAt: signedAt } : {}),
      searchText: [client?.name ?? "", client?.street1 ?? "", client?.city ?? "", client?.state ?? "", client?.zip ?? "", String(number), a.quote.title].join(" "),
    });
    for (const e of await ctx.db.query("quoteEvents").withIndex("by_quoteId", (q) => q.eq("quoteId", old._id)).take(50)) {
      await ctx.db.patch(e._id, { at: e.kind === "approved" || e.kind === "signed" ? (signedAt ?? at) : at });
    }
    const opportunityId = old.opportunityId;
    if (opportunityId) {
      const project = await ctx.db.get(opportunityId);
      if (project && project.requestedAt > at) await ctx.db.patch(project._id, { requestedAt: at });
      for (const e of await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).take(50)) {
        if (e.type === "consultation" && e.start > at) await ctx.db.patch(e._id, { start: at, end: at });
      }
      for (const s of await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).take(10)) {
        if ((s.completedAt ?? 0) > at) await ctx.db.patch(s._id, { completedAt: at, approvedAt: at });
      }
    }
    return { quoteId: old._id, number, totalCents };
  },
});

/** Puts an uploaded file (the client's estimate or invoice PDF) on a project's Files tab. Refuses a second file of the same name. */
export const attachFile = internalMutation({
  args: { businessSlug: v.string(), projectCode: v.string(), storageId: v.id("_storage"), name: v.string(), kind: v.union(v.literal("contract"), v.literal("other")) },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const project = await projectByCode(ctx, business._id, a.projectCode);
    const meta = await ctx.db.system.get("_storage", a.storageId);
    if (meta === null) throw new ConvexError("That file was not uploaded.");
    const files = await ctx.db.query("opportunityFiles").withIndex("by_opportunity", (q) => q.eq("opportunityId", project._id)).take(200);
    if (files.some((f) => f.name === a.name)) throw new ConvexError(`${a.name} is already on that project.`);
    return await ctx.db.insert("opportunityFiles", {
      businessId: business._id, opportunityId: project._id, storageId: a.storageId, name: a.name, contentType: meta.contentType ?? "application/pdf",
      size: meta.size, kind: a.kind, uploadedByName: "Import", createdAt: Date.now(),
    });
  },
});

/** Points a project file at its own uploaded copy, so deleting the same document from another project cannot take this one with it. */
export const setFileStorage = internalMutation({
  args: { fileId: v.id("opportunityFiles"), storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const meta = await ctx.db.system.get("_storage", a.storageId);
    if (meta === null) throw new ConvexError("That file was not uploaded.");
    await ctx.db.patch(a.fileId, { storageId: a.storageId, size: meta.size });
  },
});

/** One more quote on an imported project, such as a service added later; signed like the project's others when the project is won. */
export const addProjectQuote = internalMutation({
  args: { businessSlug: v.string(), projectCode: v.string(), quote: quoteIn, stampImageId: v.optional(v.id("_storage")) },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const project = await projectByCode(ctx, business._id, a.projectCode);
    const client = await ctx.db.get(project.clientId);
    if (!client) throw new ConvexError("That project's client no longer exists.");
    const won = project.pipeline !== "Sales";
    if (won && !a.stampImageId) throw new ConvexError("A won project needs the stamp picture for its signed quotes.");
    const event = (await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", project._id)).take(50)).find((e) => e.type === "consultation");
    if (!event) throw new ConvexError("That project has no consultation.");
    const number = await addQuote(ctx, { business, client, opportunityId: project._id, eventId: event._id, q: a.quote, won, stampImageId: a.stampImageId, by: "Import", now: Date.now() });
    return { number };
  },
});

/** One quote is one project (D-188, Jobber's way): moves a quote off a project that has several into a project of its own, at the same stage,
 *  with its own code, job number, completed consultation, work package, sign-off and site plan (copied from the original), and takes along
 *  the invoices (with their payments) and files named. `renameOriginal` retitles the project that keeps the other quotes. */
export const splitQuote = internalMutation({
  args: {
    businessSlug: v.string(),
    projectCode: v.string(),
    quoteNumber: v.number(),
    title: v.string(),
    renameOriginal: v.optional(v.string()),
    invoiceNumbers: v.array(v.number()),
    fileNames: v.array(v.string()),
  },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const source = await projectByCode(ctx, business._id, a.projectCode);
    const quotes = await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", source._id)).take(50);
    const quote = quotes.find((q) => q.number === a.quoteNumber);
    if (!quote) throw new ConvexError(`Quote #${a.quoteNumber} is not on project ${a.projectCode}.`);
    if (quotes.length < 2) throw new ConvexError(`Quote #${a.quoteNumber} is the only quote on ${a.projectCode}; there is nothing to split.`);
    const client = await ctx.db.get(source.clientId);
    if (!client) throw new ConvexError("That project's client no longer exists.");
    const siblings = await ctx.db.query("opportunities").withIndex("by_clientId", (q) => q.eq("clientId", client._id)).take(200);
    if (siblings.some((p) => p.title === a.title)) throw new ConvexError(`${client.name} already has a project called "${a.title}".`);
    const admin = (await ctx.db.query("users").take(500)).find((u) => u.email === ADMIN_EMAIL);
    if (!admin) throw new ConvexError(`No user ${ADMIN_EMAIL} to record the split under.`);
    const now = Date.now();
    const by = "Import";
    const note = `Split from ${source.title} (${source.code}): one quote is one project`;

    // The new project: the original's record (stage, outcome, team), with its own code, title, request date and job number.
    const { _id, _creationTime, code: _code, title: _title, jobNumber: _job, searchText: _search, ...rest } = source;
    const code = await newShortCode(ctx);
    const opportunityId = await ctx.db.insert("opportunities", {
      ...rest, code, title: a.title, requestedAt: quote.createdAt, stageEnteredAt: now,
      searchText: opportunitySearchText(client, { title: a.title, code, stage: source.stage }),
    });
    if (source.jobNumber !== undefined) await assignJobNumber(ctx, (await ctx.db.get(opportunityId))!);

    const events = await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", source._id)).take(50);
    const visit = events.find((e) => e._id === quote.visitEventId) ?? events.find((e) => e.type === "consultation");
    let eventId: Id<"calendarEvents"> | undefined;
    if (visit) {
      const { _id: _e, _creationTime: _ec, ...ev } = visit;
      eventId = await ctx.db.insert("calendarEvents", { ...ev, opportunityId, title: `Consultation: ${a.title}`, start: quote.createdAt, end: quote.createdAt, createdAt: now, updatedAt: now });
      const sheet = (await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", source._id)).take(10)).find((s) => s.eventId === visit._id);
      if (sheet) {
        const { _id: _s, _creationTime: _sc, ...sh } = sheet;
        await ctx.db.insert("visitSheets", { ...sh, opportunityId, eventId, completedAt: quote.createdAt, approvedAt: quote.createdAt, updatedAt: now });
      }
    }
    await ctx.db.patch(quote._id, { opportunityId, ...(eventId ? { visitEventId: eventId } : {}) });

    const left = quotes.filter((q) => q._id !== quote._id).map((q) => q.title).join("\n");
    for (const wp of await ctx.db.query("workPackages").withIndex("by_opportunity", (q) => q.eq("opportunityId", source._id)).take(5)) {
      const { _id: _w, _creationTime: _wc, shareToken: _t, ...w } = wp;
      await ctx.db.insert("workPackages", { ...w, opportunityId, scope: quote.title, fileIds: [], updatedAt: now });
      await ctx.db.patch(wp._id, { scope: left, updatedAt: now });
    }
    for (const so of await ctx.db.query("signoffs").withIndex("by_opportunity", (q) => q.eq("opportunityId", source._id)).take(5)) {
      const { _id: _so, _creationTime: _soc, ...s } = so;
      await ctx.db.insert("signoffs", { ...s, opportunityId });
    }
    for (const sp of await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", source._id)).take(2)) {
      // The customer's site plan link stays with the original project (D-218): a copy would open two plans with one link.
      const { _id: _p, _creationTime: _pc, shareToken: _st, ...p } = sp;
      const copy = await ctx.db.insert("sitePlans", { ...p, opportunityId, updatedAt: now });
      // The copy's items are in the use index too, so the item list counts both plans.
      if (p.items?.length) await writeAssetUses(ctx, { _id: copy, businessId: p.businessId }, p.items);
    }

    const movedInvoices: number[] = [];
    for (const n of a.invoiceNumbers) {
      const inv = await ctx.db.query("invoices").withIndex("by_business_and_number", (q) => q.eq("businessId", business._id).eq("number", n)).unique();
      if (!inv || inv.opportunityId !== source._id) throw new ConvexError(`Invoice #${n} is not on project ${a.projectCode}.`);
      await ctx.db.patch(inv._id, { opportunityId });
      for (const al of await ctx.db.query("paymentAllocations").withIndex("by_invoiceId", (q) => q.eq("invoiceId", inv._id)).take(50)) {
        const pay = await ctx.db.get(al.paymentId);
        if (pay && pay.opportunityId === source._id) await ctx.db.patch(pay._id, { opportunityId });
      }
      movedInvoices.push(n);
    }
    const files = await ctx.db.query("opportunityFiles").withIndex("by_opportunity", (q) => q.eq("opportunityId", source._id)).take(200);
    for (const name of a.fileNames) {
      const f = files.find((x) => x.name === name);
      if (!f) throw new ConvexError(`${name} is not on project ${a.projectCode}.`);
      await ctx.db.patch(f._id, { opportunityId });
    }

    if (a.renameOriginal) {
      await ctx.db.patch(source._id, { title: a.renameOriginal, searchText: opportunitySearchText(client, { title: a.renameOriginal, code: source.code, stage: source.stage }) });
    }
    await ctx.db.insert("stageHistory", { opportunityId, businessId: business._id, from: "", to: source.stage, byName: by, at: now, note });
    await ctx.db.insert("activities", { businessId: business._id, clientId: client._id, opportunityId, title: "Project split", detail: `${note}. Quote #${quote.number}.`, byName: by, byUserId: admin._id, at: now });
    await ctx.db.insert("activities", { businessId: business._id, clientId: client._id, opportunityId: source._id, title: "Project split", detail: `Quote #${quote.number} moved to its own project, ${a.title} (${code}).`, byName: by, byUserId: admin._id, at: now });
    const created = await ctx.db.get(opportunityId);
    return { opportunityId, code, jobNumber: created?.jobNumber ?? null, stage: created?.stage, movedInvoices, movedFiles: a.fileNames };
  },
});

const paymentIn = v.object({ method: v.string(), paidAt: v.number(), reference: v.string(), details: v.string(), amountCents: v.optional(v.number()) });

/** An invoice the client sent and was paid for before Launchpad: sent, paid in full by its payments (`payment`, or `payments` when it was paid
 *  in parts, each with its amount), and the project's Backend stage moved on the way a payment recorded in Launchpad moves it. `number` keeps
 *  the client's own invoice number; without it the business's next one is used. */
export const recordPaidInvoice = internalMutation({
  args: {
    businessSlug: v.string(),
    projectCode: v.string(),
    number: v.optional(v.number()),
    subject: v.string(),
    issuedAt: v.number(),
    lines: v.array(v.object({ name: v.string(), description: v.string(), quantity: v.number(), unitPriceCents: v.number() })),
    payment: v.optional(paymentIn),
    payments: v.optional(v.array(paymentIn)),
  },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const project = await projectByCode(ctx, business._id, a.projectCode);
    const number = a.number ?? (await nextInvoiceNumber(ctx, business._id));
    const taken = await ctx.db.query("invoices").withIndex("by_business_and_number", (q) => q.eq("businessId", business._id).eq("number", number)).first();
    if (taken) throw new ConvexError(`Invoice #${number} already exists in ${business.name}.`);
    const totalCents = a.lines.reduce((n, l) => n + Math.round(l.quantity * l.unitPriceCents), 0);
    if (totalCents <= 0) throw new ConvexError("An invoice needs a total above zero.");
    const parts = a.payments ?? (a.payment ? [a.payment] : []);
    if (parts.length === 0) throw new ConvexError("Give the payment, or the payments.");
    const amounts = parts.length === 1 ? [parts[0].amountCents ?? totalCents] : parts.map((p) => p.amountCents ?? 0);
    if (amounts.some((n) => !Number.isInteger(n) || n <= 0)) throw new ConvexError("Each payment needs an amount in cents.");
    if (amounts.reduce((n, x) => n + x, 0) !== totalCents) throw new ConvexError(`The payments do not add up to invoice #${number}'s total.`);
    const by = "Import";
    const now = Date.now();
    const invoiceId = await ctx.db.insert("invoices", {
      businessId: business._id, clientId: project.clientId, opportunityId: project._id, number, subject: a.subject, status: "Sent", createdAt: a.issuedAt,
      issuedAt: a.issuedAt, termsKey: "due_on_receipt", dueAt: a.issuedAt, salesperson: "", clientMessage: "", contract: "",
      clientView: { quantities: true, unitPrices: true, lineTotals: true, accountBalance: false, lateStamp: false }, totalCents, paidCents: 0, sentAt: a.issuedAt,
      notes: [{ text: `${IMPORT_NOTE}: sent and paid before Launchpad.`, byName: by, at: now }],
      searchText: await invoiceSearchText(ctx, project.clientId, number, a.subject),
    });
    for (const [position, l] of a.lines.entries()) await ctx.db.insert("invoiceLines", { invoiceId, position, ...l });
    await logInvoiceEvent(ctx, invoiceId, "created", by, "Invoice created (sent before Launchpad)", a.issuedAt);
    await logInvoiceEvent(ctx, invoiceId, "sent", by, "Sent before Launchpad", a.issuedAt);
    for (const [i, p] of parts.entries()) {
      const amountCents = amounts[i];
      const paymentId = await ctx.db.insert("payments", {
        businessId: business._id, clientId: project.clientId, opportunityId: project._id, method: p.method, paidAt: p.paidAt,
        reference: p.reference, details: p.details, amountCents, source: "manual", byName: by, createdAt: now,
      });
      const payment = await ctx.db.get(paymentId);
      if (!payment) throw new ConvexError("The payment was not saved.");
      await applyAllocation(ctx, payment, invoiceId, amountCents, p.paidAt);
      await logInvoiceEvent(ctx, invoiceId, "payment", by, `Payment received: $${(amountCents / 100).toFixed(2)} (${p.method})`, p.paidAt);
    }
    const settled = await settleInvoice(ctx, invoiceId);
    await financeAfterChange(ctx, project._id, { name: by }, now);
    const after = await ctx.db.get(project._id);
    return { invoiceId, number, status: settled.status, stage: after?.stage ?? null };
  },
});

/** Corrects an imported invoice's date and its one payment's date, method and reference once the client's real record arrives. */
export const fixImportedPayment = internalMutation({
  args: { businessSlug: v.string(), invoiceNumber: v.number(), paidAt: v.number(), method: v.string(), reference: v.string(), details: v.string() },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const inv = await ctx.db.query("invoices").withIndex("by_business_and_number", (q) => q.eq("businessId", business._id).eq("number", a.invoiceNumber)).unique();
    if (!inv) throw new ConvexError(`No invoice #${a.invoiceNumber} in ${business.name}.`);
    const allocations = await ctx.db.query("paymentAllocations").withIndex("by_invoiceId", (q) => q.eq("invoiceId", inv._id)).take(10);
    if (allocations.length !== 1) throw new ConvexError(`Invoice #${a.invoiceNumber} has ${allocations.length} payments; this fixes one.`);
    await ctx.db.patch(allocations[0]._id, { at: a.paidAt });
    await ctx.db.patch(allocations[0].paymentId, { paidAt: a.paidAt, method: a.method, reference: a.reference, details: a.details });
    await ctx.db.patch(inv._id, { createdAt: a.paidAt, issuedAt: a.paidAt, dueAt: a.paidAt, sentAt: a.paidAt });
    for (const e of await ctx.db.query("invoiceEvents").withIndex("by_invoiceId", (q) => q.eq("invoiceId", inv._id)).take(20)) {
      await ctx.db.patch(e._id, { at: a.paidAt, ...(e.kind === "payment" ? { detail: `Payment received: $${(inv.totalCents / 100).toFixed(2)} (${a.method})` } : {}) });
    }
    return { invoiceId: inv._id };
  },
});

/** Sets an imported project's work dates (its work package's start and end), when the client gives them later. */
export const setWorkDates = internalMutation({
  args: { businessSlug: v.string(), projectCode: v.string(), startDate: v.number(), endDate: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const project = await projectByCode(ctx, business._id, a.projectCode);
    const wp = await ctx.db.query("workPackages").withIndex("by_opportunity", (q) => q.eq("opportunityId", project._id)).first();
    if (!wp) throw new ConvexError(`Project ${a.projectCode} has no work package.`);
    await ctx.db.patch(wp._id, { startDate: a.startDate, targetStartDate: a.startDate, ...(a.endDate !== undefined ? { endDate: a.endDate } : {}), updatedAt: Date.now(), updatedByName: "Import" });
    return wp._id;
  },
});

/** An imported project the client says is finished: the customer's sign-off, signed outside Launchpad, then the same moves a real sign-off makes
 *  (100% Completed & Sign-off, then Backend), and on to Final Payment Received when it is paid in full. `note` says who confirmed it and when. */
export const completeProject = internalMutation({
  args: { businessSlug: v.string(), projectCode: v.string(), completedAt: v.number(), note: v.string() },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const project = await projectByCode(ctx, business._id, a.projectCode);
    if (project.pipeline !== "Construction") throw new ConvexError(`Project ${a.projectCode} is in ${project.pipeline}, not Construction.`);
    const client = await ctx.db.get(project.clientId);
    if (!client) throw new ConvexError("The project's client is missing.");
    const admin = (await ctx.db.query("users").take(500)).find((u) => u.email === ADMIN_EMAIL);
    if (!admin) throw new ConvexError(`No user ${ADMIN_EMAIL} to record this under.`);
    const now = Date.now();
    const by = { name: "Import" };
    await ctx.db.insert("signoffs", {
      opportunityId: project._id, businessId: business._id, status: "signed", summary: `Work completed and ${SIGNED_OUTSIDE} (${a.note}).`, punchSnapshot: [],
      createdBy: by.name, createdAt: a.completedAt, signedBy: `${client.contactName} (${SIGNED_OUTSIDE})`, signedAt: a.completedAt, signedVia: "device",
    });
    if (!(await completeConstruction(ctx, project, by, now))) throw new ConvexError(`Project ${a.projectCode} could not be completed: check its punch list.`);
    await financeAfterChange(ctx, project._id, by, now);
    const after = (await ctx.db.get(project._id))!;
    await ctx.db.insert("activities", {
      businessId: business._id, clientId: client._id, opportunityId: project._id, title: "Project completed", detail: `${a.note}. Now ${after.pipeline === "Finance" ? "Backend" : after.pipeline}, ${after.stage}.`, byName: by.name, byUserId: admin._id, at: now,
    });
    return { pipeline: after.pipeline, stage: after.stage };
  },
});

/** A business's contact details, address and licence, set from the terminal (the same checks as Settings > Businesses). */
export const setBusinessDetails = internalMutation({
  args: { businessSlug: v.string(), phone: v.string(), email: v.string(), website: v.string(), address: v.string(), license: v.string() },
  handler: async (ctx, a) => {
    const business = await businessBySlug(ctx, a.businessSlug);
    const checked = checkCompanyDetails({ phone: a.phone, email: a.email, website: a.website, address: a.address, license: a.license });
    if (!checked.ok) throw new ConvexError(Object.values(checked.problems)[0] ?? "Check the details.");
    const { phone, email, website, address, license } = checked.value;
    await ctx.db.patch(business._id, { phone: phone || undefined, email: email || undefined, website: website || undefined, address: address || undefined, license: license || undefined });
    return null;
  },
});
