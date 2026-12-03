/* The project's site plan (D-171, D-173): one per project. The property is located from its address (Census geocoder, OpenStreetMap
   house outline), the salesperson draws areas, the driveway and the property line over a satellite photo. Only coordinates and shapes are
   kept, never imagery. Spec: CRM/docs/superpowers/specs/2026-12-03-site-plan-design.md. */

import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireProject } from "./lib/access";
import { logActivity } from "./lib/activity";
import { allows, pipelineModule } from "./lib/permissions";
import type { LatLng } from "./lib/sitePlanGeo";
import { censusUrl, fromOsmMap, osmMapUrl, OVERPASS_URL, overpassBody, parseCensus, pickBuilding } from "./lib/sitePlanSources";
import { sitePoint, siteShape } from "./lib/sitePlanValidators";

type Shape = Infer<typeof siteShape>;

const MAX_AREAS = 26;
const MAX_SHAPES = 40;
const MAX_POINTS = 200;
const MAX_NAME = 80;
const ZOOMS = [19, 20, 21];

function checkPoints(points: LatLng[]) {
  if (points.length > MAX_POINTS) throw new ConvexError(`A shape can have up to ${MAX_POINTS} corners.`);
  if (points.some((p) => !(p.lat >= 18 && p.lat <= 72 && p.lng >= -180 && p.lng <= -60))) throw new ConvexError("The plan must be in the United States.");
}

function checkPlan(shapes: Shape[], house: { points: LatLng[] } | null, zoom: number) {
  if (!ZOOMS.includes(zoom)) throw new ConvexError("That zoom level is not available.");
  if (shapes.length > MAX_SHAPES) throw new ConvexError(`A plan can have up to ${MAX_SHAPES} shapes.`);
  if (shapes.filter((s) => s.kind === "area").length > MAX_AREAS) throw new ConvexError(`A plan can have up to ${MAX_AREAS} areas.`);
  if (new Set(shapes.map((s) => s.id)).size !== shapes.length) throw new ConvexError("Two shapes have the same id.");
  for (const s of shapes) {
    if ((s.name?.length ?? 0) > MAX_NAME) throw new ConvexError(`An area name can be up to ${MAX_NAME} characters.`);
    if (s.closed && s.points.length < 3) throw new ConvexError("A closed shape needs at least three corners.");
    if (!s.closed && (s.kind === "area" || s.points.length < 2)) throw new ConvexError("An area needs to be closed, and a line needs two points.");
    checkPoints(s.points);
  }
  if (house) {
    if (house.points.length < 3) throw new ConvexError("The house outline needs at least three corners.");
    checkPoints(house.points);
  }
}

const planOf = (ctx: QueryCtx | MutationCtx, id: Id<"opportunities">) => ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).first();

/** The address by the Visit tab's rule: the customer form's when the project came from one with a street, otherwise the client's. */
async function projectAddress(ctx: QueryCtx, o: Doc<"opportunities">): Promise<string> {
  const form = o.sourceProjectId ? await ctx.db.get(o.sourceProjectId) : null;
  const from = form?.street1 ? form : await ctx.db.get(o.clientId);
  return from ? [from.street1, from.city, [from.state, from.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
}

async function projectFor(ctx: QueryCtx | MutationCtx, id: Id<"opportunities">, need: "view" | "edit") {
  const o = await ctx.db.get(id);
  if (o === null) throw new ConvexError("That project no longer exists.");
  const staff = await requireProject(ctx, o, pipelineModule(o.pipeline), need);
  return { o, staff };
}

export const get = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    if ((await ctx.db.get(a.id)) === null) return null;
    const { o, staff } = await projectFor(ctx, a.id, "view");
    const plan = await planOf(ctx, o._id);
    const by = plan ? await ctx.db.get(plan.updatedBy) : null;
    return {
      address: await projectAddress(ctx, o),
      canEdit: allows(staff.levels[pipelineModule(o.pipeline)], "edit"),
      plan: plan && {
        center: plan.center, zoom: plan.zoom, locatedBy: plan.locatedBy, house: plan.house ?? null, shapes: plan.shapes,
        updatedAt: plan.updatedAt, updatedByName: by?.name ?? "",
      },
    };
  },
});

export const save = mutation({
  args: {
    id: v.id("opportunities"),
    shapes: v.array(siteShape),
    house: v.union(v.null(), v.object({ points: v.array(sitePoint), source: v.union(v.literal("osm"), v.literal("drawn")) })),
    zoom: v.number(),
  },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    const plan = await planOf(ctx, o._id);
    if (plan === null) throw new ConvexError("Locate the property first.");
    checkPlan(a.shapes, a.house, a.zoom);
    // The house found for the address is not a drawing; a shape of ours or a hand-drawn house is.
    const first = plan.shapes.length === 0 && plan.house?.source !== "drawn" && (a.shapes.length > 0 || a.house?.source === "drawn");
    await ctx.db.patch(plan._id, { shapes: a.shapes, house: a.house ?? undefined, zoom: a.zoom, updatedAt: Date.now(), updatedBy: staff.userId });
    if (first) await logActivity(ctx, { businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, title: "Site plan drawn", staff });
    return null;
  },
});

/** Sets where the property is by hand. */
export const place = mutation({
  args: { id: v.id("opportunities"), center: sitePoint },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    checkPoints([a.center]);
    const plan = await planOf(ctx, o._id);
    const change = { center: a.center, locatedBy: "manual" as const, updatedAt: Date.now(), updatedBy: staff.userId };
    if (plan) await ctx.db.patch(plan._id, change);
    else await ctx.db.insert("sitePlans", { businessId: o.businessId, opportunityId: o._id, address: await projectAddress(ctx, o), zoom: 20, shapes: [], ...change });
    return null;
  },
});

export const forLocate = internalQuery({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    const { o } = await projectFor(ctx, a.id, "edit");
    return { address: await projectAddress(ctx, o) };
  },
});

export const writeLocated = internalMutation({
  args: { id: v.id("opportunities"), address: v.string(), center: sitePoint, house: v.optional(v.array(sitePoint)), houseUnavailable: v.boolean(), by: v.union(v.literal("census"), v.literal("manual")) },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    checkPoints([a.center]);
    const plan = await planOf(ctx, o._id);
    const found = a.house && a.house.length <= MAX_POINTS ? { points: a.house, source: "osm" as const } : undefined;
    // A house drawn by hand is never replaced; an outage keeps whatever outline there was.
    const house = plan?.house?.source === "drawn" || (a.houseUnavailable && !found) ? plan?.house : found;
    const change = { address: a.address, center: a.center, zoom: 20, locatedBy: a.by, house, updatedAt: Date.now(), updatedBy: staff.userId };
    if (plan) await ctx.db.patch(plan._id, change);
    else await ctx.db.insert("sitePlans", { businessId: o.businessId, opportunityId: o._id, shapes: [], ...change });
    return null;
  },
});

type Located = { ok: true; houseError?: "none_found" | "unavailable" } | { ok: false; reason: "no_address" | "not_found" | "unavailable" };

const AGENT = { "User-Agent": "LaunchpadCRM/1.0" };
const read = async (url: string, init: RequestInit = {}): Promise<unknown> => {
  const res = await fetch(url, { ...init, headers: { ...AGENT, ...init.headers }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
};

/** The outline of the building at a point: Overpass first, OpenStreetMap's map call when that is down. Throws when both are. */
async function buildingAt(p: LatLng): Promise<LatLng[] | null> {
  try {
    return pickBuilding(await read(OVERPASS_URL, { method: "POST", body: overpassBody(p), headers: { "Content-Type": "application/x-www-form-urlencoded" } }), p);
  } catch {
    return pickBuilding(fromOsmMap(await read(osmMapUrl(p))), p);
  }
}

/** Finds the property from its address (or a nearby one typed by hand), or takes the point a pin was moved to, and draws the house outline
 *  there. Shapes already drawn are kept. */
export const locate = action({
  args: { id: v.id("opportunities"), address: v.optional(v.string()), center: v.optional(sitePoint) },
  handler: async (ctx, a): Promise<Located> => {
    const project: { address: string } = await ctx.runQuery(internal.crm.sitePlan.forLocate, { id: a.id });
    const address = (a.address ?? project.address).trim().slice(0, 300);
    let center: LatLng | null = a.center ?? null;
    if (!center) {
      if (!address) return { ok: false, reason: "no_address" };
      try {
        center = parseCensus(await read(censusUrl(address)));
      } catch {
        return { ok: false, reason: "unavailable" };
      }
      if (!center) return { ok: false, reason: "not_found" };
    }
    let house: LatLng[] | null = null;
    let houseError: "none_found" | "unavailable" | undefined;
    try {
      house = await buildingAt(center);
      if (!house) houseError = "none_found";
    } catch {
      houseError = "unavailable";
    }
    await ctx.runMutation(internal.crm.sitePlan.writeLocated, { id: a.id, address, center, by: a.center ? "manual" : "census", ...(house ? { house } : {}), houseUnavailable: houseError === "unavailable" });
    return { ok: true, ...(houseError ? { houseError } : {}) };
  },
});
