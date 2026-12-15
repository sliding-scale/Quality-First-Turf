/* The plan sheet (D-218): the salesperson's sketch drawn as a finished, printable sheet, with each area's measured size from the visit
   worksheet and schedules from the quote. The sheet never works out a size from the drawing, and carries no prices.
   Spec: CRM/docs/superpowers/specs/2026-12-09-site-plan-sheet-design.md. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { catalogue } from "../../shared/catalogue";
import { serviceLabel, services } from "../../shared/discovery";
import { priceUnit } from "../../shared/priceList";
import { isLight, type AssetKind } from "./sitePlanAssetStarter";
import { itemPlace, pointInPolygon, toFeet } from "./sitePlanFeet";
import { areaSqFt, type LatLng } from "./sitePlanGeo";
import { planSections, toPlanArea, withPlanAreas } from "./sitePlanLink";
import { crewPlan } from "./sitePlanView";
import { resolveVisits } from "./visitSheets";

/** `quantity` is null on the customer's page when the quote hides quantities from the customer. */
export type ScheduleLine = { name: string; description: string; quantity: number | null; unit: "SF" | "LF" | "EA" | "" };
export type ScheduleGroup = { service: string; lines: ScheduleLine[] };

export const OTHER_ITEMS = "Other items";

/** The quote the schedules come from: the newest approved one (what the customer agreed to), else the newest still open, else none. With
 *  `sentOnly` (the customer's page) a draft never counts: the customer must not see a quote before it is sent. */
export function pickQuote<Q extends { status: string; createdAt: number }>(quotes: Q[], sentOnly = false): Q | null {
  const newest = (list: Q[]) => list.reduce<Q | null>((best, q) => (best === null || q.createdAt > best.createdAt ? q : best), null);
  return newest(quotes.filter((q) => q.status === "Approved" || q.status === "Converted"))
    ?? newest(quotes.filter((q) => q.status !== "Archived" && q.status !== "Rejected" && !(sentOnly && q.status === "Draft")));
}

/** Each plan area's measured size: a worksheet section linked to it by `planShapeId` with a size above zero. */
export function areaSizes(areas: { sections?: { planShapeId?: string; size: number | null }[] }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of areas) for (const s of a.sections ?? []) if (s.planShapeId && s.size !== null && s.size > 0) out[s.planShapeId] = s.size;
  return out;
}

/** The quote's priced lines grouped by service, in the order of the services list; lines the catalogue does not know go last. */
export function scheduleGroups(lines: {
  name: string; description: string; quantity: number; kind?: "item" | "text"; optional: boolean; selected: boolean; catalogueName?: string; position: number;
}[]): ScheduleGroup[] {
  const groups = new Map<string, ScheduleLine[]>();
  for (const l of [...lines].sort((a, b) => a.position - b.position)) {
    if (l.kind === "text" || (l.optional && !l.selected)) continue;
    const item = catalogue.find((c) => c.name === (l.catalogueName ?? l.name));
    const service = item ? serviceLabel(item.service) : OTHER_ITEMS;
    const row: ScheduleLine = { name: l.name, description: l.description.split("\n")[0].trim(), quantity: l.quantity, unit: item ? priceUnit(item) : "" };
    groups.set(service, [...(groups.get(service) ?? []), row]);
  }
  const order = [...services.map(serviceLabel), OTHER_ITEMS];
  const rank = (s: string) => (order.indexOf(s) === -1 ? order.length - 1 : order.indexOf(s));
  return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([service, ls]) => ({ service, lines: ls }));
}

/** One row of a page's groundcover schedule: a material, its measured square feet, and how many of its areas are not measured yet. */
export type GroundRow = { service: string; size: number; unmeasured: number };
/** One page of the sheet (D-219), as in the client's Orange PDF: the whole property first, then one page per place (Front Yard, Back Yard). */
export type CountRow = { assetId: string; qty: number };
export type SheetCounts = { shrubs: CountRow[]; trees: CountRow[]; lights: CountRow[]; features: CountRow[] };
/** An area's own page (D-233): its letter, location and service, its square feet (the worksheet's measured size, else the size drawn on the
 *  plan, `drawn`), and the AI picture chosen for it. */
export type AreaInfo = { id: string; letter: string; location: string; service: string; size: number; drawn: boolean; picture: { url: string; grassName: string } | null };
/** `itemIds` null means every item; `kind` says how the page is drawn: the whole property, one place, the lighting plan, or one area. */
export type SheetPage = {
  title: string; kind: "overview" | "place" | "lighting" | "area"; areaIds: string[] | null; itemIds: string[] | null; groundcover: GroundRow[]; counts: SheetCounts;
  area?: AreaInfo;
};
/** The part of a plan item the sheet needs, and the part of an item-list row. */
export type SheetItem = { id: string; assetId: string; at: { lat: number; lng: number }; rotation: number; place?: string };
export type SheetAsset = { name: string; botanical: string; size: string; kind: AssetKind; symbol: string; color: string; spread: number; pending: boolean };

export const OVERVIEW_TITLE = "SITE PLAN";
export const LIGHTING_TITLE = "LOW VOLTAGE LIGHTING";
const SERVICE_PLANTING = "Planting";
const SERVICE_LIGHTING = "Low Voltage Lighting";

/** Shrubs and groundcover, trees and palms, lights, and features (boulders, pots and the like), each as asset and quantity in the order
 *  first met. An item whose asset is not in `assets` is skipped; an inactive asset counts like any other. */
export function countItems(items: { assetId: string }[], assets: Record<string, { kind: AssetKind }>): SheetCounts {
  const out: SheetCounts = { shrubs: [], trees: [], lights: [], features: [] };
  for (const it of items) {
    const a = assets[it.assetId];
    if (!a) continue;
    const list = isLight(a.kind) ? out.lights : a.kind === "tree" || a.kind === "palm" ? out.trees : a.kind === "shrub" || a.kind === "groundcover" ? out.shrubs : a.kind === "feature" ? out.features : null;
    if (!list) continue;
    const row = list.find((r) => r.assetId === it.assetId);
    if (row) row.qty += 1;
    else list.push({ assetId: it.assetId, qty: 1 });
  }
  return out;
}

/** Once the plan shows the plants (or the lights), the quote's own Planting (or Low Voltage Lighting) lines would count them a second time. */
export function withoutPlaced<L extends { name: string; catalogueName?: string }>(lines: L[], placed: { plants: boolean; lights: boolean }): L[] {
  return lines.filter((l) => {
    const item = catalogue.find((c) => c.name === (l.catalogueName ?? l.name));
    return !((placed.plants && item?.service === SERVICE_PLANTING) || (placed.lights && item?.service === SERVICE_LIGHTING));
  });
}

/** The materials of some areas with their measured sizes, in the order the areas were drawn. Areas with no service are left out. */
export function groundcover(areas: { id: string; service?: string }[], sizes: Record<string, number>): GroundRow[] {
  const rows = new Map<string, GroundRow>();
  for (const a of areas) {
    if (!a.service) continue;
    const service = serviceLabel(a.service);
    const row = rows.get(service) ?? { service, size: 0, unmeasured: 0 };
    if (sizes[a.id]) row.size += sizes[a.id];
    else row.unmeasured += 1;
    rows.set(service, row);
  }
  return [...rows.values()];
}

/** The sheet's pages: the whole property, then a page for each place named on the areas, in the order they were first drawn. A plan with
 *  fewer than two places gets the first page only, since a second would repeat it. Areas with no place are on the first page only. Items
 *  are counted on the page of the place they stand in (`itemPlace`); a lighting page comes last when any light is placed. */
export function sheetPages(
  areas: { id: string; service?: string; location?: string; points?: { lat: number; lng: number }[]; closed?: boolean }[], sizes: Record<string, number>,
  items: SheetItem[] = [], assets: Record<string, { kind: AssetKind }> = {},
): SheetPage[] {
  const known = items.filter((i) => assets[i.assetId]);
  const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const places = new Map<string, { title: string; areas: typeof areas }>();
  for (const a of areas) {
    const name = a.location?.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const place = places.get(key(name)) ?? { title: name.toUpperCase(), areas: [] };
    place.areas.push(a);
    places.set(key(name), place);
  }
  const shapes = areas.map((a) => ({ id: a.id, location: a.location, points: a.points ?? [], closed: a.closed ?? false }));
  const first: SheetPage = { title: OVERVIEW_TITLE, kind: "overview", areaIds: null, itemIds: null, groundcover: groundcover(areas, sizes), counts: countItems(known, assets) };
  const pages = [first];
  if (places.size >= 2) {
    for (const [k, p] of places) {
      const mine = known.filter((i) => { const at = itemPlace(i, shapes); return at !== null && key(at) === k; });
      pages.push({ title: p.title, kind: "place", areaIds: p.areas.map((a) => a.id), itemIds: mine.map((i) => i.id), groundcover: groundcover(p.areas, sizes), counts: countItems(mine, assets) });
    }
  }
  const lights = countItems(known, assets).lights;
  if (lights.length) pages.push({ title: LIGHTING_TITLE, kind: "lighting", areaIds: null, itemIds: null, groundcover: [], counts: { shrubs: [], trees: [], lights, features: [] } });
  return pages;
}

/** Whether a point is inside an area's outline (D-233), on a flat plane in feet around the point. */
export function inArea(at: LatLng, points: LatLng[]): boolean {
  if (points.length < 3) return false;
  return pointInPolygon({ x: 0, y: 0 }, points.map((p) => toFeet(p, at)));
}

/** The plan areas that get a page of their own (D-233): closed areas with a service, in drawing order. A draft with no service yet, or a
 *  line that is not closed, has nothing to show on a page. */
export function pageAreas<A extends { kind?: string; service?: string; points?: LatLng[]; closed?: boolean }>(areas: A[]): A[] {
  return areas.filter((a) => (a.kind === undefined || a.kind === "area") && a.closed === true && (a.points?.length ?? 0) >= 3 && (a.service ?? "").trim() !== "");
}

export type AreaPageExtra = {
  /** Each plan area's letter (A, B, C) as on the worksheet. */
  letters: Record<string, string>;
  /** Each plan area's name on the plan ("Front Yard A", "House", "Area C"). */
  labels: Record<string, string>;
  /** The AI picture each area shows, by plan area. */
  pictures: Record<string, { url: string; grassName: string }>;
};

/** One page per area (D-233), zoomed to it: its square feet, the placed items inside its outline in the usual schedules, and its picture. */
export function areaPages(
  areas: { id: string; kind?: string; service?: string; location?: string; points?: LatLng[]; closed?: boolean }[], sizes: Record<string, number>,
  items: SheetItem[], assets: Record<string, { kind: AssetKind }>, extra: AreaPageExtra,
): SheetPage[] {
  const known = items.filter((i) => assets[i.assetId]);
  return pageAreas(areas).map((a) => {
    const points = a.points ?? [];
    const mine = known.filter((i) => inArea(i.at, points));
    const letter = extra.letters[a.id] ?? "";
    const measured = sizes[a.id];
    const label = extra.labels[a.id]?.trim() || (letter ? `Area ${letter}` : "Area");
    return {
      title: label.toUpperCase(), kind: "area", areaIds: [a.id], itemIds: mine.map((i) => i.id), groundcover: [], counts: countItems(mine, assets),
      area: {
        id: a.id, letter, location: a.location?.trim().replace(/\s+/g, " ") ?? "", service: serviceLabel(a.service!),
        size: measured ?? areaSqFt(points), drawn: measured === undefined, picture: extra.pictures[a.id] ?? null,
      },
    };
  });
}

/** Every page of the sheet in order: the whole property, the places, the lighting plan, then one page per area (D-233). */
export function planPages(
  areas: { id: string; kind?: string; service?: string; location?: string; points?: LatLng[]; closed?: boolean }[], sizes: Record<string, number>,
  items: SheetItem[], assets: Record<string, { kind: AssetKind }>, extra: AreaPageExtra,
): SheetPage[] {
  return [...sheetPages(areas, sizes, items, assets), ...areaPages(areas, sizes, items, assets, extra)];
}

/** The AI picture each plan area shows on the sheet (D-233): the one chosen with "Show on sheet" while it is still a picture of that area,
 *  else the newest. `shapeOf` gives a picture's plan area, or null when its area is on no plan. */
export function pickSheetPictures<P extends { _id: string; createdAt: number }>(
  pictures: P[], shapeOf: (p: P) => string | null, chosen: { planShapeId: string; pictureId: string }[],
): Record<string, { picture: P; chosen: boolean }> {
  const out: Record<string, { picture: P; chosen: boolean }> = {};
  for (const p of pictures) {
    const shape = shapeOf(p);
    if (shape === null) continue;
    const now = out[shape];
    if (now === undefined || p.createdAt > now.picture.createdAt) out[shape] = { picture: p, chosen: false };
  }
  for (const c of chosen) {
    const p = pictures.find((x) => x._id === c.pictureId);
    if (p && shapeOf(p) === c.planShapeId) out[c.planShapeId] = { picture: p, chosen: true };
  }
  return out;
}

/** The product pictures of the quote's lines, one per name, for the sheet's first page (as the Orange PDF shows its plants). */
export const MAX_PHOTOS = 6;

/* ---- Reading the sheet from the database ---- */

export type SheetData = {
  business: { name: string; slug: string; phone: string; email: string; license: string };
  clientName: string;
  address: string;
  quote: { number: number; date: number } | null;
  plan: NonNullable<Awaited<ReturnType<typeof crewPlan>>>;
  /** The item-list rows the plan uses, by id. */
  assets: Record<string, SheetAsset>;
  sizes: Record<string, number>;
  schedule: ScheduleGroup[];
  pages: SheetPage[];
  photos: { name: string; url: string }[];
};

export type DesignFile = { id: Id<"opportunityFiles">; name: string; contentType: string; url: string; by: string; at: number };
/** A final design as the customer and the crew get it: no staff names or dates (review of D-218). */
export type PublicDesign = Pick<DesignFile, "id" | "name" | "contentType" | "url">;
export const publicDesigns = (list: DesignFile[]): PublicDesign[] => list.map(({ id, name, contentType, url }) => ({ id, name, contentType, url }));

type Visits = Awaited<ReturnType<typeof resolveVisits>>;
/** Where an AI picture is stored: its visit, location and area. */
const pictureKey = (eventId: string, areaId: string, sectionId: string | undefined) => `${eventId}|${areaId}|${sectionId ?? ""}`;

/** The AI picture each plan area shows on the sheet (D-233), with whether it was chosen ("Show on sheet") or is the newest. A picture finds
 *  its plan area through its visit's worksheet: a visit still open has the plan's areas joined as the Visit tab shows them, an approved one
 *  only those it was approved with. Only the project's own pictures are read, so another project's can never show. */
export async function sheetPictures(ctx: QueryCtx, o: Doc<"opportunities">, visits: Visits, shapes: { id: string; kind: string; name?: string; service?: string; location?: string; visitPlace?: string }[]) {
  const pictures = (await ctx.db.query("aiPictures").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).order("desc").take(500)).filter((r) => r.businessId === o.businessId);
  const planAreas = shapes.filter((s) => s.kind === "area").map(toPlanArea);
  const shapeAt = new Map<string, string>();
  for (const r of visits) {
    if (r.event.status === "lost") continue;
    const areas = r.sheet?.approvedAt === undefined ? withPlanAreas(r.areas, planAreas) : r.areas;
    for (const s of planSections(areas, planAreas)) {
      shapeAt.set(pictureKey(r.event._id, s.areaId, s.sectionId), s.planShapeId);
      // An area that moved to another location keeps its pictures, found by the area's own id (D-234).
      shapeAt.set(`${r.event._id}|*|${s.sectionId}`, s.planShapeId);
    }
  }
  const shapeOf = (p: Doc<"aiPictures">) => shapeAt.get(pictureKey(p.eventId, p.areaId, p.sectionId)) ?? (p.sectionId ? shapeAt.get(`${p.eventId}|*|${p.sectionId}`) : undefined) ?? null;
  const chosen = (await ctx.db.query("sitePlanSheetPictures").withIndex("by_opportunity_and_shape", (q) => q.eq("opportunityId", o._id)).take(100))
    .map((c) => ({ planShapeId: c.planShapeId, pictureId: c.pictureId as string }));
  return { shapeOf, picks: pickSheetPictures(pictures, shapeOf, chosen) };
}

/** The project's plan sheet, or null without a site plan. The schedules come from `quoteId` when given, else from `pickQuote`; the sizes
 *  from the visit that quote was made from, else the newest visit with a saved worksheet. */
export async function sheetData(
  ctx: QueryCtx, o: Doc<"opportunities">, quoteId?: Id<"quotes">, opts: { customer?: boolean; noQuote?: boolean } = {},
): Promise<SheetData | null> {
  const row = await ctx.db.query("sitePlans").withIndex("by_opportunity", (q) => q.eq("opportunityId", o._id)).first();
  if (row === null) return null;
  // Staff who may not see quotes get the plan without the quote's lines, number or pictures (review of D-218).
  const quotes = opts.noQuote ? [] : await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", o._id)).take(50);
  const quote = quoteId ? (quotes.find((q) => q._id === quoteId) ?? null) : pickQuote(quotes, opts.customer === true);
  // The customer's page keeps the quote's own choice to hide quantities from the customer, as the quote page does.
  const hideQty = opts.customer === true && quote?.clientView?.quantities === false;
  const visits = (await resolveVisits(ctx, o)).filter((r) => r.event.status !== "lost");
  const visit = (quote?.visitEventId ? visits.find((r) => r.event._id === quote.visitEventId) : undefined) ?? visits.filter((r) => r.sheet !== null).at(-1);
  // The areas' letters come from the same visit as their sizes, so "Front Yard A" and its AREA always agree (review of D-218).
  const plan = await crewPlan(ctx, o, { visit: visit ?? visits.at(-1) });
  if (plan === null) return null;
  const lines = quote ? await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", quote._id)).take(300) : [];
  const business = await ctx.db.get(o.businessId);
  const client = await ctx.db.get(o.clientId);
  const sizes = visit ? areaSizes(visit.areas) : {};
  const assets: Record<string, SheetAsset> = {};
  const photos: { name: string; url: string }[] = [];
  // Each asset is read once: a row deleted from the list (or another business's) is remembered as missing, so a plan with 2,000 copies
  // of it costs one read, not 2,000.
  const missing = new Set<string>();
  for (const item of plan.items) {
    if (assets[item.assetId] || missing.has(item.assetId)) continue;
    const a = await ctx.db.get(item.assetId as Id<"sitePlanAssets">);
    if (a === null || a.businessId !== o.businessId) {
      missing.add(item.assetId);
      continue;
    }
    assets[item.assetId] = { name: a.name, botanical: a.botanical ?? "", size: a.size, kind: a.kind, symbol: a.symbol, color: a.color, spread: a.spread, pending: a.name.trim().toLowerCase() === "pending selection" };
    const url = a.photoId ? await ctx.storage.getUrl(a.photoId) : null;
    // The placed items' pictures come first (list order of their first use), then the quote's.
    if (url && photos.length < MAX_PHOTOS && !photos.some((p) => p.name === a.name)) photos.push({ name: a.name, url });
  }
  const placedItems = plan.items.filter((i) => assets[i.assetId]);
  const placed = { plants: placedItems.some((i) => !isLight(assets[i.assetId].kind) && ["shrub", "tree", "palm", "groundcover"].includes(assets[i.assetId].kind)), lights: placedItems.some((i) => isLight(assets[i.assetId].kind)) };
  // The quote's pictures follow the schedule: a Planting (or lighting) line the placed items replace gives no picture either.
  const kept = withoutPlaced(lines, placed);
  for (const l of [...kept].sort((a, b) => a.position - b.position)) {
    if (photos.length >= MAX_PHOTOS) break;
    if (l.kind === "text" || (l.optional && !l.selected) || photos.some((p) => p.name === l.name)) continue;
    const url = l.imageId ? await ctx.storage.getUrl(l.imageId) : (l.imagePath ?? null);
    if (url) photos.push({ name: l.name, url });
  }
  // Each area page's AI picture (D-233): only pictures of this project, served as stored files like the other pictures here.
  const pictures: Record<string, { url: string; grassName: string }> = {};
  const { picks } = await sheetPictures(ctx, o, visits, row.shapes);
  for (const a of pageAreas(plan.shapes.filter((s) => s.kind === "area"))) {
    const pick = picks[a.id];
    const url = pick ? await ctx.storage.getUrl(pick.picture.storageId) : null;
    if (pick && url) pictures[a.id] = { url, grassName: pick.picture.grassName };
  }
  const groups = scheduleGroups(kept);
  const schedule = hideQty ? groups.map((g) => ({ ...g, lines: g.lines.map((l) => ({ ...l, quantity: null })) })) : groups;
  return {
    business: { name: business?.name ?? "", slug: business?.slug ?? "", phone: business?.phone ?? "", email: business?.email ?? "", license: business?.license ?? "" },
    clientName: client?.name ?? "",
    address: row.address,
    quote: quote && { number: quote.number, date: quote.sentAt ?? quote.createdAt },
    plan,
    assets,
    sizes,
    schedule,
    pages: planPages(plan.shapes.filter((s) => s.kind === "area"), sizes, plan.items, assets, { letters: plan.letters, labels: plan.labels, pictures }),
    photos,
  };
}

/** The final designs uploaded for the project (D-218), newest first. Ordinary plan files are not among them. */
export async function designFiles(ctx: QueryCtx, o: Doc<"opportunities">): Promise<DesignFile[]> {
  const out: DesignFile[] = [];
  for (const f of await ctx.db.query("opportunityFiles").withIndex("by_opportunity_and_design", (q) => q.eq("opportunityId", o._id).eq("design", true)).order("desc").take(50)) {
    const url = await ctx.storage.getUrl(f.storageId);
    if (url !== null) out.push({ id: f._id, name: f.name, contentType: f.contentType, url, by: f.uploadedByName, at: f.createdAt });
  }
  return out;
}
