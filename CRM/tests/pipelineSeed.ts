/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { adminOf, signedInAs } from "./helpers";

const modules = import.meta.glob(["../../convex/**/*.ts", "../../convex/**/*.js", "!../../convex/**/*.d.ts", "!../../convex/node_modules/**"]);
export const NOW = Date.UTC(2026, 10, 10, 20, 0, 0);

/** Seeded sample data plus one fresh project at "New Request" that the tests can move around. */
/** `stage`: where the test project starts. Onsite Consultation by default, because a request is only quoted once its consultation is booked (D-129). */
export async function seeded(opts: { stage?: string } = {}) {
  const stage = opts.stage ?? "Onsite Consultation";
  process.env.CRM_ALLOW_SAMPLE_DATA = "true";
  const base = convexTest(schema, modules);
  rateLimiterTest.register(base);
  await base.mutation(internal.crm.seed.run, {});
  const admin = await adminOf(base);
  const businesses = await admin.query(api.crm.businesses.list, {});
  const qft = businesses[0]._id as Id<"businesses">;
  const other = businesses[1]._id as Id<"businesses">;
  const sales = await signedInAs(base, { key: "sales-1", roles: ["sales"], businessIds: [qft], name: "Sam Sales" });
  const pm = await signedInAs(base, { key: "pm-1", roles: ["pm"], businessIds: [qft], name: "Pat PM" });
  const office = await signedInAs(base, { key: "office-1", roles: ["office"], businessIds: [qft], name: "Olga Office" });
  const installer = await signedInAs(base, { key: "inst-1", roles: ["installer"], businessIds: [qft], name: "Ivan Installer" });
  const outsider = await signedInAs(base, { key: "sales-2", roles: ["sales"], businessIds: [other], name: "Olive Outsider" });
  const project = await base.run(async (ctx) => {
    const client = (await ctx.db.query("clients").collect()).find((c) => c.businessId === qft)!;
    const id = await ctx.db.insert("opportunities", {
      businessId: qft, clientId: client._id, code: "TST-001", title: "Test turf", pipeline: "Sales", stage,
      requestedAt: NOW - 3_600_000, owner: "Unassigned", searchText: `${client.name} Test turf TST-001 ${stage}`,
    });
    return { id, clientId: client._id };
  });
  return { base, admin, sales, pm, office, installer, outsider, qft, other, project: project.id, clientId: project.clientId };
}

/** Gives a project an approved visit: by hand, a project enters the quote stages only once one is approved (D-165). */
export const approveAVisit = (base: Awaited<ReturnType<typeof seeded>>["base"], projectId: Id<"opportunities">) =>
  base.run(async (ctx) => {
    const p = (await ctx.db.get(projectId))!;
    const booked = (await ctx.db.query("calendarEvents").withIndex("by_opportunity", (q) => q.eq("opportunityId", projectId)).take(20)).find((e) => e.type === "consultation");
    const eventId = booked?._id ?? (await ctx.db.insert("calendarEvents", {
      businessId: p.businessId, type: "consultation", title: "Consultation", opportunityId: projectId, clientId: p.clientId, start: NOW - 90 * 86_400_000, end: NOW - 90 * 86_400_000 + 3_600_000, anytime: false,
      assigneeIds: [], status: "completed", notes: "", repeat: "none", createdBy: (await ctx.db.query("users").first())!._id, createdAt: NOW, updatedAt: NOW,
    }));
    await ctx.db.insert("visitSheets", { businessId: p.businessId, opportunityId: projectId, eventId, areas: [], completedAt: NOW, approvedAt: NOW, updatedAt: NOW, updatedByName: "x" });
  });

/** Gives a project an approved visit and a draft quote: what it needs to be moved to the quote stages by hand (D-146, D-165). */
export const giveQuote = async (base: Awaited<ReturnType<typeof seeded>>["base"], projectId: Id<"opportunities">) => {
  await approveAVisit(base, projectId);
  await base.run(async (ctx) => {
    const p = (await ctx.db.get(projectId))!;
    await ctx.db.insert("quotes", {
      businessId: p.businessId, clientId: p.clientId, opportunityId: p._id, number: 9000, title: "Q", status: "Draft", salesperson: "Sam Sales", createdAt: NOW,
      introHeading: "", introText: "", clientMessage: "", contract: "", depositPercent: 0, totalCents: 0, searchText: "Q",
    });
  });
};

/** Gives a project what Construction needs (D-155): a project manager, a crew, and install dates on its work package. */
export const readyForConstruction = (base: Awaited<ReturnType<typeof seeded>>["base"], projectId: Id<"opportunities">, opts: { dates?: boolean } = {}) =>
  base.run(async (ctx) => {
    const p = (await ctx.db.get(projectId))!;
    const pm = (await ctx.db.query("users").collect()).find((u) => u.roles.includes("pm") || u.roles.includes("admin"))!;
    const crew = await ctx.db.insert("crews", { businessId: p.businessId, name: `Crew ${p.code}`, leadName: "", phone: "", notes: "", active: true, createdAt: NOW });
    await ctx.db.patch(projectId, { projectManagerId: pm._id, crewIds: [crew] });
    if (opts.dates === false) return;
    await ctx.db.insert("workPackages", {
      businessId: p.businessId, opportunityId: projectId, scope: "", startDate: NOW + 86_400_000, endDate: NOW + 2 * 86_400_000, scheduleNotes: "", siteAccess: "",
      customerAvailability: "", installerNotes: "", budgetLines: [], fileIds: [], includeMaterials: false, updatedAt: NOW, updatedByName: "x",
    });
  });

