/* The free map services behind the site plan (D-171, D-173): the US Census geocoder for the address and its county, OpenStreetMap
   (Overpass) for the buildings and named streets round it, and each county's public GIS parcel layer for the lots of the neighbourhood.
   Only the address and coordinates are sent; of a parcel only its number is asked for, never an owner's name. */

import { centroid, type LatLng } from "./sitePlanGeo";

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

const CENSUS = "https://geocoding.geo.census.gov/geocoder/geographies";
const CENSUS_TAIL = "benchmark=Public_AR_Current&vintage=Current_Current&layers=Counties&format=json";

/** The address's point and its county, in one call. */
export const censusUrl = (address: string) => `${CENSUS}/onelineaddress?address=${encodeURIComponent(address)}&${CENSUS_TAIL}`;

/** The county of a point (a pin moved by hand). */
export const censusPointUrl = (p: LatLng) => `${CENSUS}/coordinates?x=${p.lng}&y=${p.lat}&${CENSUS_TAIL}`;

/** The county's FIPS code from either Census answer, such as "06065" for Riverside. */
export function parseCounty(json: unknown): string | null {
  const r = (json as { result?: { addressMatches?: { geographies?: unknown }[]; geographies?: unknown } } | null)?.result;
  const g = (r?.addressMatches?.[0]?.geographies ?? r?.geographies) as { Counties?: { GEOID?: unknown }[] } | undefined;
  const id = g?.Counties?.[0]?.GEOID;
  return typeof id === "string" ? id : null;
}

/** The public parcel layers of the counties the business works in (checked 2026-12-03). Others: the salesperson traces the line. */
/** `situs`: the layer's address fields, when it has them (checked 2026-12-14), so the lot can be found by its address. `numeric`: the house
 *  number is an integer field, so it is sent without quotes (Riverside; quoted, the county answers 400 and the plan took a neighbour's lot,
 *  bug 2026-12-29, D-259). */
const PARCEL_LAYERS: Record<string, { url: string; name: string; apn: string; situs?: { number: string; street: string; zip?: string; numeric?: boolean } }> = {
  "06037": {
    url: "https://public.gis.lacounty.gov/public/rest/services/LACounty_Cache/LACounty_Parcel/MapServer/0", name: "Los Angeles County", apn: "APN",
    situs: { number: "SitusHouseNo", street: "SitusStreet", zip: "SitusZIP" },
  },
  // Orange County's public layer has no parcel numbers.
  "06059": { url: "https://services.arcgis.com/UXmFoWC7yDHcDN5Q/arcgis/rest/services/Parcel_Polygons/FeatureServer/0", name: "Orange County", apn: "" },
  // Western Riverside County's conservation authority; the county's own server blocks automated requests.
  "06065": {
    url: "https://gis.conserveriverside.com/arcgis/rest/services/PublicServices/Parcel_Info_Public/FeatureServer/0", name: "Riverside County", apn: "apn",
    situs: { number: "street_number", street: "street_name", zip: "zip_code", numeric: true },
  },
  "06071": { url: "https://services.arcgis.com/aA3snZwJfFkVyDuP/arcgis/rest/services/Parcels_for_San_Bernardino_County/FeatureServer/0", name: "San Bernardino County", apn: "ParcelNumber" },
};

/** How far round the property the neighbourhood is fetched, in degrees (about 150 m), so it can be panned a little. */
export const NEIGHBOURHOOD = 0.0014;

export const countyName = (geoid: string) => PARCEL_LAYERS[geoid]?.name ?? null;

/** The parcels in a box round the point (`d` degrees each way), with their numbers only. */
export function parcelUrl(geoid: string, p: LatLng, d = 0.0003): string | null {
  const layer = PARCEL_LAYERS[geoid];
  if (!layer) return null;
  const box = [p.lng - d, p.lat - d, p.lng + d, p.lat + d].map((n) => n.toFixed(6)).join(",");
  return `${layer.url}/query?geometry=${box}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&returnGeometry=true&outSR=4326&outFields=${layer.apn}&resultRecordCount=400&f=json`;
}

export type StreetAddress = { number: string; street: string; zip: string | null };

/** Street-type and direction words left out of the street name, so "Old Wood Rd" matches the county's "OLD WOOD RD" or "OLD WOOD ROAD". */
const STREET_TYPES = new Set(["RD", "ROAD", "ST", "STREET", "AVE", "AV", "AVENUE", "DR", "DRIVE", "LN", "LANE", "CT", "COURT", "PL", "PLACE", "BLVD",
  "BOULEVARD", "WAY", "CIR", "CIRCLE", "TER", "TERRACE", "PKWY", "PARKWAY", "HWY", "HIGHWAY", "TRL", "TRLS", "TRAIL", "TRAILS", "RT", "RTE", "ROUTE",
  "LOOP", "SQ", "GLN", "GLEN"]);
const DIRECTIONS = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW", "NORTH", "SOUTH", "EAST", "WEST"]);

/** The house number, street name and ZIP of a one-line address ("20 Old Wood Rd, Pomona, CA 91766"), or null without a number and a street.
 *  The street name stops at its type word ("Rd") or the first comma, so a city typed without a comma is not taken as part of it. */
export function parseStreetAddress(address: string): StreetAddress | null {
  const m = address.trim().toUpperCase().match(/^(\d+[A-Z]?)\s+([^,]+)/);
  if (!m) return null;
  const words = m[2].replace(/[.#]/g, " ").split(/\s+/).filter(Boolean);
  const name: string[] = [];
  for (const w of words) {
    // A type word ends the name only once the name has begun, so "Glen Oaks Dr" keeps "GLEN OAKS".
    if ((STREET_TYPES.has(w) && name.length > 0) || w === "UNIT" || w === "APT") break;
    if (name.length === 0 && DIRECTIONS.has(w)) continue;
    name.push(w);
  }
  if (name.length === 0) return null;
  const zip = address.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? null;
  return { number: m[1], street: name.join(" "), zip };
}

/** The county's lots at an address, by its house number, street name and ZIP; null when the county's layer has no address fields. */
export function situsUrl(geoid: string, a: StreetAddress): string | null {
  const layer = PARCEL_LAYERS[geoid];
  if (!layer?.situs) return null;
  const q = (v: string) => v.replace(/'/g, "''");
  // An integer field takes only digits ("12A" cannot match it, so the lookup is skipped and the Census point is used).
  if (layer.situs.numeric && !/^\d+$/.test(a.number)) return null;
  const number = layer.situs.numeric ? String(Number(a.number)) : `'${q(a.number)}'`;
  const where = [`${layer.situs.number}=${number}`, `${layer.situs.street} LIKE '%${q(a.street)}%'`];
  if (a.zip && layer.situs.zip) where.push(`${layer.situs.zip} LIKE '${q(a.zip)}%'`);
  return `${layer.url}/query?where=${encodeURIComponent(where.join(" AND "))}&returnGeometry=true&outSR=4326&outFields=${layer.apn}&resultRecordCount=20&f=json`;
}

/** An ArcGIS server's refusal ({"error": ...}, sent with HTTP 200): a failed lookup, not "no lot there". */
export const arcgisError = (json: unknown): string | null => {
  const e = (json as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null)?.error;
  return e ? `${String(e.code ?? "")} ${String(e.message ?? "")} ${Array.isArray(e.details) ? e.details.join(" ") : ""}`.trim() : null;
};

/** The lot a county gives for an address: the only one, or the one nearest the geocoded point when several match. */
export const pickSitus = (json: unknown, p: LatLng): LatLng[] | null => pickParcel(json, p);

export type Lot = { points: LatLng[]; apn?: string };

/** Every lot in a county's answer, with its parcel number when the county gives one. */
export function parseLots(json: unknown, geoid: string): Lot[] {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const field = PARCEL_LAYERS[geoid]?.apn ?? "";
  const out: Lot[] = [];
  for (const f of features as { attributes?: Record<string, unknown>; geometry?: { rings?: number[][][] } }[]) {
    const ring = f.geometry?.rings?.[0];
    if (!ring) continue;
    const points = closedOff(ring.map(([lng, lat]) => ({ lat, lng })));
    if (points.length < 3) continue;
    const apn = field ? f.attributes?.[field] : undefined;
    out.push(typeof apn === "string" && apn.trim() ? { apn: apn.trim(), points } : { points });
  }
  return out;
}

/** The lot holding a point, otherwise the nearest. */
export const lotAt = (lots: Lot[], p: LatLng): Lot | null => {
  const ring = pickRing(lots.map((l) => l.points), p);
  return lots.find((l) => l.points === ring) ?? null;
};

/** The lot at the point: the parcel holding it, otherwise the nearest. */
export function pickParcel(json: unknown, p: LatLng): LatLng[] | null {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return null;
  const rings = (features as { geometry?: { rings?: number[][][] } }[]).flatMap((f) => (f.geometry?.rings?.[0] ? [closedOff(f.geometry.rings[0].map(([lng, lat]) => ({ lat, lng })))] : []));
  return pickRing(rings.filter((r) => r.length >= 3), p);
}

/** A ring without the closing point that repeats its first. */
function closedOff(ring: LatLng[]): LatLng[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  return ring.length > 1 && first.lat === last.lat && first.lng === last.lng ? ring.slice(0, -1) : ring;
}

export function parseCensus(json: unknown): LatLng | null {
  const c = (json as { result?: { addressMatches?: { coordinates?: { x?: unknown; y?: unknown } }[] } } | null)?.result?.addressMatches?.[0]?.coordinates;
  return typeof c?.x === "number" && typeof c.y === "number" ? { lat: c.y, lng: c.x } : null;
}

/** Buildings and named streets round a point. */
export const overpassBody = (p: LatLng, radiusM = 40) => {
  const around = `(around:${radiusM},${p.lat},${p.lng})`;
  return `data=${encodeURIComponent(`[out:json][timeout:15];(way[building]${around};way[highway][name]${around};);out geom;`)}`;
};

/** The fallback when Overpass is busy (its public server often is): the same data from OpenStreetMap's own map call, for a box `d` degrees each way. */
export const osmMapUrl = (p: LatLng, d = 0.0005) =>
  `https://api.openstreetmap.org/api/0.6/map.json?bbox=${[p.lng - d * 1.2, p.lat - d, p.lng + d * 1.2, p.lat + d].map((n) => n.toFixed(6)).join(",")}`;

type Way = { type: "way"; tags?: { building?: string; highway?: string; name?: string }; geometry: { lat: number; lon: number }[] };

/** That call's nodes and ways, as Overpass would have given them. */
export function fromOsmMap(json: unknown): { elements: Way[] } {
  const raw = (json as { elements?: unknown } | null)?.elements;
  const all = Array.isArray(raw) ? (raw as { type?: string; id?: number; lat?: number; lon?: number; nodes?: number[]; tags?: Way["tags"] }[]) : [];
  const nodes = new Map(all.filter((e) => e.type === "node").map((e) => [e.id, { lat: e.lat!, lon: e.lon! }]));
  return {
    elements: all
      .filter((e) => e.type === "way" && (e.tags?.building || (e.tags?.highway && e.tags.name)))
      .map((e) => ({ type: "way" as const, tags: e.tags, geometry: (e.nodes ?? []).flatMap((id) => nodes.get(id) ?? []) })),
  };
}

export type Street = { name: string; points: LatLng[] };

/** OpenStreetMap's buildings (outlines) and named streets (lines). A way with no tags counts as a building. */
export function osmFeatures(json: unknown): { buildings: LatLng[][]; streets: Street[] } {
  const elements = (json as { elements?: unknown } | null)?.elements;
  const buildings: LatLng[][] = [];
  const streets: Street[] = [];
  if (!Array.isArray(elements)) return { buildings, streets };
  for (const e of elements as Partial<Way>[]) {
    if (e.type !== "way" || !e.geometry || e.geometry.length === 0) continue;
    const points = e.geometry.map((g) => ({ lat: g.lat, lng: g.lon }));
    if (e.tags?.highway) {
      if (e.tags.name && points.length >= 2) streets.push({ name: e.tags.name, points });
    } else if (!e.tags || e.tags.building) {
      const ring = closedOff(points);
      if (ring.length >= 3) buildings.push(ring);
    }
  }
  return { buildings, streets };
}

export function contains(ring: LatLng[], p: LatLng): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

/** The building at the address: the one holding the point, otherwise the nearest. */
export const pickBuilding = (json: unknown, p: LatLng): LatLng[] | null => pickRing(osmFeatures(json).buildings, p);

export function pickRing(rings: LatLng[][], p: LatLng): LatLng[] | null {
  const away = (ring: LatLng[]) => {
    const c = centroid(ring);
    return Math.hypot(c.lat - p.lat, (c.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180));
  };
  return rings.find((r) => contains(r, p)) ?? [...rings].sort((a, b) => away(a) - away(b))[0] ?? null;
}
