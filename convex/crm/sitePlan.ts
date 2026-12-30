/* The project's site plan (D-171, D-173): one per project. The property is located from its address (Census geocoder, OpenStreetMap
   house outline), the salesperson draws areas, the driveway and the property line over a satellite photo. Only coordinates and shapes are
   kept, never imagery. Spec: CRM/docs/superpowers/specs/2026-12-03-site-plan-design.md. */

import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { mayAddVisitPhotos, requireProject } from "./lib/access";
import { aiPicturesOf, withPhotoUrls } from "./opportunityVisit";
import { designFiles, sheetData, sheetPictures } from "./lib/sitePlanSheet";
import { logActivity } from "./lib/activity";
import { resolveVisits } from "./lib/visitSheets";
import { planEntrance } from "./lib/sitePlanEntrance";
import { onWorksheet, planChoices, toPlanArea, withPlanAreas, worksheetLetters } from "./lib/sitePlanLink";
import { allows, pipelineModule } from "./lib/permissions";
import { centroid, type LatLng } from "./lib/sitePlanGeo";
import { arcgisError, contains, censusPointUrl, censusUrl, countyName, fromOsmMap, lotAt, NEIGHBOURHOOD, osmFeatures, osmMapUrl, OVERPASS_URL, overpassBody, parcelUrl, parseCensus, parseCounty, parseLots, parseStreetAddress, pickRing, pickSitus, situsUrl, type Lot, type Street } from "./lib/sitePlanSources";
import { sitePlanItem, sitePoint, siteShape } from "./lib/sitePlanValidators";
import { writeAssetUses } from "./lib/sitePlanAssetUses";

type Shape = Infer<typeof siteShape>;

const MAX_AREAS = 26;
const MAX_SHAPES = 40;
const MAX_POINTS = 200;
const MAX_NAME = 80;
const ZOOMS = [18, 19, 20, 21];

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
    if ((s.location?.length ?? 0) > MAX_NAME || (s.service?.length ?? 0) > MAX_NAME) throw new ConvexError(`A location can be up to ${MAX_NAME} characters.`);
    if ((s.visitPlace?.length ?? 0) > 200) throw new ConvexError("That area's place on the visit is too long.");
    if (s.closed && s.points.length < 3) throw new ConvexError("A closed shape needs at least three corners.");
    if (!s.closed && (s.kind === "area" || s.points.length < 2)) throw new ConvexError("An area needs to be closed, and a line needs two points.");
    checkPoints(s.points);
  }
  if (house) {
    if (house.points.length < 3) throw new ConvexError("The house outline needs at least three corners.");
    checkPoints(house.points);
  }
}

const MAX_ITEMS = 2000;
const MAX_ITEM_ID = 64;

/** Placed items: at most 2,000, unique ids of up to 64 characters, each from this business's item list, a rotation in [0, 360), points in the US. */
async function checkItems(ctx: QueryCtx | MutationCtx, items: Infer<typeof sitePlanItem>[], businessId: Id<"businesses">) {
  if (items.length > MAX_ITEMS) throw new ConvexError("A plan can have up to 2,000 items.");
  if (new Set(items.map((i) => i.id)).size !== items.length) throw new ConvexError("Two items have the same id.");
  for (const i of items) {
    if (i.id.length > MAX_ITEM_ID) throw new ConvexError(`An item id can be up to ${MAX_ITEM_ID} characters.`);
    if (!Number.isFinite(i.rotation) || i.rotation < 0 || i.rotation >= 360) throw new ConvexError("An item's rotation must be from 0 up to 360 degrees.");
    if ((i.place?.length ?? 0) > MAX_NAME) throw new ConvexError(`A place can be up to ${MAX_NAME} characters.`);
    checkPoints([i.at]);
  }
  for (const id of new Set(items.map((i) => i.assetId))) {
    const asset = await ctx.db.get(id);
    if (!asset || asset.businessId !== businessId) throw new ConvexError("An item is not in this business's item list.");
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
    const visits = (await resolveVisits(ctx, o)).filter((r) => r.event.status !== "lost");
    const open = visits.filter((r) => r.sheet?.approvedAt === undefined).at(-1);
    // The services and named locations an area may be given (D-185): the visit still being worked on, else the latest one. With no visit
    // yet, `services` is null and every service is offered.
    const source = open ?? visits.at(-1);
    const choices = source ? planChoices(source.areas) : null;
    // Each plan area's letter as that visit's worksheet shows it, after the areas already there.
    const planAreas = (plan?.shapes ?? []).filter((s) => s.kind === "area").map(toPlanArea);
    const letters = open ? worksheetLetters(withPlanAreas(open.areas, planAreas)) : {};
    // Which areas a worksheet really holds: the open visit takes them all, an approved one only those it had when it was approved.
    const placed = [...new Set(visits.flatMap((r) => onWorksheet(r === open ? withPlanAreas(r.areas, planAreas) : r.areas, planAreas)))];
    return {
      services: choices?.services ?? null,
      locations: choices?.locations ?? [],
      letters,
      placed,
      /** The open visit's worksheet as saved, so the plan can letter and link an area the moment it is drawn, before its save comes back
       *  (D-234). Null with no open visit. */
      openAreas: open ? open.areas : null,
      /** The areas approved visits hold (part of `placed`), which drawing cannot change. */
      approvedPlaced: [...new Set(visits.filter((r) => r !== open).flatMap((r) => onWorksheet(r.areas, planAreas)))],
      openVisit: open !== undefined,
      anyVisit: visits.length > 0,
      address: await projectAddress(ctx, o),
      canEdit: allows(staff.levels[pipelineModule(o.pipeline)], "edit"),
      /** The customer's site plan link, if one was made (D-218). The sheet and the final designs have their own queries below, so drawing,
       *  which saves often, does not rebuild the sheet each time (review of D-218). */
      shareToken: plan?.shareToken ?? null,
      editor: (await ctx.db.get(o.businessId))?.sitePlanEditor ?? "grid",
      plan: plan && {
        center: plan.center, zoom: plan.zoom, locatedBy: plan.locatedBy, house: plan.house ?? null, parcel: plan.parcel ?? null, shapes: plan.shapes,
        /** Whether someone should check the property's lot (D-259): it was taken as the lot at the geocoded point, or was found before
         *  this was recorded, and nobody has confirmed or chosen it since. */
        checkLot: !!plan.parcel && plan.lotBy !== "address" && plan.lotBy !== "checked",
        /** The property's entrance (D-240): where someone moved it, else worked out from the address's street; null when it cannot be. */
        entrance: planEntrance(plan),
        items: plan.items ?? [],
        lots: plan.lots ?? [], buildings: plan.buildings ?? [], streets: plan.streets ?? [],
        updatedAt: plan.updatedAt, updatedByName: by?.name ?? "",
      },
    };
  },
});

/** The photos and AI pictures the Site plan tab shows and takes (D-230): those of the visit its areas are chosen for (the open visit, else
 *  the latest one not lost, as `get`), each location with its areas A, B, C. The open visit has the plan's areas joined as on the Visit tab,
 *  so a plan area's photos go to that area of its worksheet; an approved visit only has the ones it was approved with. Null with no visit.
 *  The photos stay stored on the visit worksheet, so quotes and earlier pictures read them as before. */
export const pictures = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    if ((await ctx.db.get(a.id)) === null) return null;
    const { o, staff } = await projectFor(ctx, a.id, "view");
    const visits = (await resolveVisits(ctx, o)).filter((r) => r.event.status !== "lost");
    const open = visits.filter((r) => r.sheet?.approvedAt === undefined).at(-1);
    const chosen = open ?? visits.at(-1);
    if (!chosen) return null;
    const plan = await planOf(ctx, o._id);
    const planAreas = (plan?.shapes ?? []).filter((s) => s.kind === "area").map(toPlanArea);
    const e = chosen.event;
    const shown = (await aiPicturesOf(ctx, o)).filter((p) => p.eventId === e._id);
    // Which picture each plan area's sheet page shows (D-233), for the "Show on sheet" switch.
    const { picks } = await sheetPictures(ctx, o, visits, plan?.shapes ?? []);
    const onSheet = new Map<string, "chosen" | "newest">(Object.values(picks).map((p) => [p.picture._id, p.chosen ? "chosen" : "newest"]));
    return {
      eventId: e._id,
      name: e.visitName ?? (e.type === "consultation" ? "Consultation" : e.title.split(":")[0]),
      approved: chosen.sheet?.approvedAt !== undefined,
      /** May add and remove photos and make AI pictures (D-226). */
      canAddPhotos: mayAddVisitPhotos(staff, o),
      areas: await withPhotoUrls(ctx, chosen === open ? withPlanAreas(chosen.areas, planAreas) : chosen.areas, new Map(), shown, onSheet),
    };
  },
});

export const save = mutation({
  args: {
    id: v.id("opportunities"),
    shapes: v.array(siteShape),
    house: v.union(v.null(), v.object({ points: v.array(sitePoint), source: v.union(v.literal("osm"), v.literal("drawn")) })),
    zoom: v.number(),
    /** Absent keeps the items already stored (the older map Sketch never sends them). */
    items: v.optional(v.array(sitePlanItem)),
    /** The entrance moved by hand (D-240); null puts it back where the street says; absent keeps it as it is. */
    entrance: v.optional(v.union(v.null(), v.object({ at: sitePoint }))),
  },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    const plan = await planOf(ctx, o._id);
    if (plan === null) throw new ConvexError("Locate the property first.");
    checkPlan(a.shapes, a.house, a.zoom);
    if (a.items) await checkItems(ctx, a.items, o.businessId);
    if (a.entrance) checkPoints([a.entrance.at]);
    // The house found for the address is not a drawing; a shape of ours or a hand-drawn house is.
    const first = plan.shapes.length === 0 && plan.house?.source !== "drawn" && (a.shapes.length > 0 || a.house?.source === "drawn");
    await ctx.db.patch(plan._id, { shapes: a.shapes, house: a.house ?? undefined, zoom: a.zoom, ...(a.items ? { items: a.items } : {}), ...(a.entrance !== undefined ? { entrance: a.entrance ?? undefined } : {}), updatedAt: Date.now(), updatedBy: staff.userId });
    // The use index (sitePlanAssetUses) follows the items, so the item list can tell which plans use a row without reading them all.
    if (a.items) await writeAssetUses(ctx, plan, a.items);
    if (first) await logActivity(ctx, { businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, title: "Site plan drawn", staff });
    return null;
  },
});

/** The finished plan sheet (D-218, D-219), read only while the Sheet view is open. Staff who may not see quotes get the plan without the
 *  quote's lines, number or pictures. */
export const sheet = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    if ((await ctx.db.get(a.id)) === null) return null;
    const { o, staff } = await projectFor(ctx, a.id, "view");
    return await sheetData(ctx, o, undefined, { noQuote: !allows(staff.levels.quotes, "view") });
  },
});

/** The office's final designs (D-218), newest first, with who uploaded each and when. */
export const designs = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    if ((await ctx.db.get(a.id)) === null) return [];
    const { o } = await projectFor(ctx, a.id, "view");
    return await designFiles(ctx, o);
  },
});

/** Stops the customer's site plan link working (review of D-218), for a link sent to the wrong person. Copying the link again makes a new one. */
export const resetLink = mutation({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    const { o } = await projectFor(ctx, a.id, "edit");
    const plan = await planOf(ctx, o._id);
    if (plan?.shareToken) await ctx.db.patch(plan._id, { shareToken: undefined });
    return null;
  },
});

/** The customer's site plan link (D-218): the same secret every time, made the first time it is asked for. */
export const shareLink = mutation({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    const { o } = await projectFor(ctx, a.id, "edit");
    const plan = await planOf(ctx, o._id);
    if (plan === null) throw new ConvexError("Draw the site plan first.");
    if (plan.shareToken) return plan.shareToken;
    const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
    await ctx.db.patch(plan._id, { shareToken: token });
    return token;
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
  args: {
    id: v.id("opportunities"), address: v.string(), center: sitePoint, house: v.optional(v.array(sitePoint)), houseUnavailable: v.boolean(), by: v.union(v.literal("census"), v.literal("manual")),
    /** How the property's lot was found (D-259): by the address in the county's records, or only as the lot at the geocoded point. */
    lotBy: v.optional(v.union(v.literal("address"), v.literal("point"))),
    parcel: v.optional(v.object({ points: v.array(sitePoint), county: v.string(), apn: v.optional(v.string()) })), parcelUnavailable: v.boolean(),
    lots: v.optional(v.array(v.object({ points: v.array(sitePoint), apn: v.optional(v.string()) }))),
    buildings: v.optional(v.array(v.array(sitePoint))),
    streets: v.optional(v.array(v.object({ name: v.string(), points: v.array(sitePoint) }))),
  },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    checkPoints([a.center]);
    const plan = await planOf(ctx, o._id);
    const found = a.house && a.house.length <= MAX_POINTS ? { points: a.house, source: "osm" as const } : undefined;
    // A house drawn by hand is never replaced; an outage keeps whatever outline there was.
    const house = plan?.house?.source === "drawn" || (a.houseUnavailable && !found) ? plan?.house : found;
    const lot = a.parcel && a.parcel.points.length <= MAX_POINTS * 5 ? a.parcel : undefined;
    // A county that did not answer keeps the line there was; one that answered with no lot clears it.
    const parcel = a.parcelUnavailable && !lot ? plan?.parcel : lot;
    // The neighbourhood follows the same rule: a service that did not answer keeps what there was.
    const lots = a.lots ?? (a.parcelUnavailable ? plan?.lots : []);
    const buildings = a.buildings ?? (a.houseUnavailable ? plan?.buildings : []);
    const streets = a.streets ?? (a.houseUnavailable ? plan?.streets : []);
    // A lot kept through a county outage keeps how it was found; a new one says how it was found.
    const lotBy = parcel === lot ? (lot ? a.lotBy : undefined) : plan?.lotBy;
    // A property line drawn by hand followed the old lot; with a different lot from the county it is wrong, so it goes (D-259).
    const moved = !!plan?.parcel && !!parcel && JSON.stringify(plan.parcel.points) !== JSON.stringify(parcel.points);
    const shapes = moved ? plan!.shapes.filter((s) => s.kind !== "property") : undefined;
    const change = { address: a.address, center: a.center, zoom: 19, locatedBy: a.by, house, parcel, lotBy, lots, buildings, streets, ...(shapes ? { shapes } : {}), updatedAt: Date.now(), updatedBy: staff.userId };
    if (plan) await ctx.db.patch(plan._id, change);
    else await ctx.db.insert("sitePlans", { businessId: o.businessId, opportunityId: o._id, shapes: [], ...change });
    return null;
  },
});

/** The property's lot is right as it is (D-259): the "Check the lot" note goes. */
export const confirmLot = mutation({
  args: { id: v.id("opportunities") },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    const plan = await planOf(ctx, o._id);
    if (!plan?.parcel) throw new ConvexError("This plan has no lot to confirm.");
    await ctx.db.patch(plan._id, { lotBy: "checked", updatedAt: Date.now(), updatedBy: staff.userId });
    return null;
  },
});

/** Makes one of the neighbourhood's lots the property (D-259), when the address landed on a neighbour's: the two lots swap places, the
 *  house becomes the building standing on the new lot (a house drawn by hand stays), and the plan is centred on it. Drawn areas and placed
 *  items stay where they are; an entrance moved by hand is put back to the one worked out from the street. `apn` guards against a plan
 *  located again meanwhile. */
export const chooseLot = mutation({
  args: { id: v.id("opportunities"), index: v.number(), apn: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const { o, staff } = await projectFor(ctx, a.id, "edit");
    const plan = await planOf(ctx, o._id);
    const lots = plan?.lots ?? [];
    const chosen = Number.isInteger(a.index) ? lots[a.index] : undefined;
    if (!plan || !chosen || chosen.apn !== a.apn) throw new ConvexError("That lot is no longer on the plan. Reload and try again.");
    const others = lots.filter((_, i) => i !== a.index);
    if (plan.parcel) others.push({ points: plan.parcel.points, ...(plan.parcel.apn ? { apn: plan.parcel.apn } : {}) });
    // The house: the largest building whose middle is on the new lot (the old house is a candidate too, as a neighbour's building).
    const found = plan.house?.source === "osm" ? [plan.house.points] : [];
    const candidates = [...(plan.buildings ?? []), ...found];
    const size = (r: LatLng[]) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p.lng * q.lat - q.lng * p.lat; }, 0));
    const onLot = candidates.filter((b) => contains(chosen.points, centroid(b))).sort((x, y) => size(y) - size(x))[0];
    const keepDrawn = plan.house?.source === "drawn";
    const house = keepDrawn ? plan.house : onLot ? { points: onLot, source: "osm" as const } : undefined;
    const buildings = keepDrawn ? plan.buildings : candidates.filter((b) => b !== onLot);
    await ctx.db.patch(plan._id, {
      parcel: { points: chosen.points, county: plan.parcel?.county ?? "County", ...(chosen.apn ? { apn: chosen.apn } : {}) },
      lots: others, house, buildings, center: centroid(chosen.points), entrance: undefined, lotBy: "checked",
      // A property line drawn by hand followed the old lot, so it goes with it.
      shapes: plan.shapes.filter((s) => s.kind !== "property"),
      updatedAt: Date.now(), updatedBy: staff.userId,
    });
    await logActivity(ctx, { businessId: o.businessId, clientId: o.clientId, opportunityId: o._id, title: "Site plan lot changed", staff });
    return null;
  },
});

type Missing = "none_found" | "unavailable" | "no_county";
type Located = { ok: true; houseError?: "none_found" | "unavailable"; parcelError?: Missing } | { ok: false; reason: "no_address" | "not_found" | "unavailable" };

const AGENT = { "User-Agent": "LaunchpadCRM/1.0" };
const read = async (url: string, init: RequestInit = {}): Promise<unknown> => {
  const res = await fetch(url, { ...init, headers: { ...AGENT, ...init.headers }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
};

/** The outline of the building at a point: Overpass first, OpenStreetMap's map call when that is down. Throws when both are. */
/** Limits on what is kept of the neighbourhood, so a plan stays small. */
const MAX_LOTS = 300;
const MAX_BUILDINGS = 300;
const MAX_STREETS = 60;
const small = (points: LatLng[]) => points.length <= MAX_POINTS;

/** The buildings and named streets round a point: Overpass first, OpenStreetMap's map call when that is down. Throws when both are. */
async function osmAround(p: LatLng): Promise<{ buildings: LatLng[][]; streets: Street[] }> {
  try {
    return osmFeatures(await read(OVERPASS_URL, { method: "POST", body: overpassBody(p, 150), headers: { "Content-Type": "application/x-www-form-urlencoded" } }));
  } catch {
    return osmFeatures(fromOsmMap(await read(osmMapUrl(p, NEIGHBOURHOOD))));
  }
}

/** The county's lots round a point, or why there are none. */
async function lotsAround(county: string | null, p: LatLng): Promise<{ lots: Lot[]; error?: Missing }> {
  const url = county ? parcelUrl(county, p, NEIGHBOURHOOD) : null;
  if (!county || !url) return { lots: [], error: "no_county" };
  try {
    const json = await read(url);
    // A refusal sent as {"error": ...} is the county being unavailable, not a neighbourhood with no lots (D-259).
    const refused = arcgisError(json);
    if (refused) {
      console.warn(`Site plan: ${countyName(county)} refused the parcel query: ${refused}`);
      return { lots: [], error: "unavailable" };
    }
    const lots = parseLots(json, county).filter((l) => small(l.points));
    return lots.length ? { lots } : { lots, error: "none_found" };
  } catch {
    return { lots: [], error: "unavailable" };
  }
}

/** Finds the property from its address (or a nearby one typed by hand), or takes the point a pin was moved to, and draws the house outline
 *  and the county's property line there. Shapes already drawn are kept. */
export const locate = action({
  args: { id: v.id("opportunities"), address: v.optional(v.string()), center: v.optional(sitePoint) },
  handler: async (ctx, a): Promise<Located> => {
    const project: { address: string } = await ctx.runQuery(internal.crm.sitePlan.forLocate, { id: a.id });
    const address = (a.address ?? project.address).trim().slice(0, 300);
    let center: LatLng | null = a.center ?? null;
    let county: string | null = null;
    let bySitus = false;
    if (!center) {
      if (!address) return { ok: false, reason: "no_address" };
      try {
        const found = await read(censusUrl(address));
        center = parseCensus(found);
        county = parseCounty(found);
      } catch {
        return { ok: false, reason: "unavailable" };
      }
      if (!center) return { ok: false, reason: "not_found" };
      // The Census point is interpolated along the street and can land on a neighbour's lot (bug 2026-12-14); where the county's parcels
      // carry their addresses, the lot is found by address and the plan is centred on it. Any failure keeps the Census point.
      const street = parseStreetAddress(address);
      const url = county && street ? situsUrl(county, street) : null;
      if (url) {
        const lot = await read(url).then(
          (json) => {
            // Logged, so a county that changes its fields is noticed instead of quietly giving the neighbour's lot (D-259).
            const refused = arcgisError(json);
            if (refused) console.warn(`Site plan: ${countyName(county!)} refused the address lookup: ${refused}`);
            return refused ? null : pickSitus(json, center!);
          },
          () => null,
        );
        if (lot) {
          center = centroid(lot);
          bySitus = true;
        }
      }
    } else {
      county = await read(censusPointUrl(center)).then(parseCounty, () => null);
    }
    let osm: { buildings: LatLng[][]; streets: Street[] } | null = null;
    let houseError: "none_found" | "unavailable" | undefined;
    try {
      osm = await osmAround(center);
    } catch {
      houseError = "unavailable";
    }
    const all = (osm?.buildings ?? []).filter(small);
    // With the lot known by address, the house is the building on it: the one holding the lot's middle, otherwise the nearest.
    const house = pickRing(all, center);
    if (osm && !house) houseError = "none_found";
    // The lot holding the house: a geocoded address usually sits on the street, between two lots.
    const found = await lotsAround(county, house ? centroid(house) : center);
    const own = lotAt(found.lots, bySitus || !house ? center : centroid(house));
    const parcel = own && county ? { points: own.points, county: countyName(county)!, ...(own.apn ? { apn: own.apn } : {}) } : undefined;
    await ctx.runMutation(internal.crm.sitePlan.writeLocated, {
      id: a.id, address, center, by: a.center ? "manual" : "census", lotBy: bySitus ? "address" : "point", houseUnavailable: houseError === "unavailable", parcelUnavailable: found.error === "unavailable",
      ...(house ? { house } : {}),
      ...(parcel ? { parcel } : {}),
      ...(found.error === "unavailable" ? {} : { lots: found.lots.filter((l) => l !== own).slice(0, MAX_LOTS) }),
      ...(osm ? { buildings: all.filter((b) => b !== house).slice(0, MAX_BUILDINGS), streets: osm.streets.filter((s) => small(s.points)).slice(0, MAX_STREETS) } : {}),
    });
    const parcelError = found.error ?? (parcel ? undefined : "none_found");
    return { ok: true, ...(houseError ? { houseError } : {}), ...(parcelError ? { parcelError } : {}) };
  },
});
