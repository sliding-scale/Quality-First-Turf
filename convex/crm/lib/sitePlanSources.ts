/* The free map services behind the site plan (D-171, Part 1): the US Census geocoder for the address, OpenStreetMap (Overpass) for the
   house outline. Only the address and coordinates are sent. */

import { centroid, type LatLng } from "./sitePlanGeo";

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

export const censusUrl = (address: string) =>
  `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(address)}&benchmark=Public_AR_Current&format=json`;

export function parseCensus(json: unknown): LatLng | null {
  const c = (json as { result?: { addressMatches?: { coordinates?: { x?: unknown; y?: unknown } }[] } } | null)?.result?.addressMatches?.[0]?.coordinates;
  return typeof c?.x === "number" && typeof c.y === "number" ? { lat: c.y, lng: c.x } : null;
}

export const overpassBody = (p: LatLng, radiusM = 40) => `data=${encodeURIComponent(`[out:json][timeout:10];way[building](around:${radiusM},${p.lat},${p.lng});out geom;`)}`;

/** The fallback when Overpass is busy (its public server often is): the same data from OpenStreetMap's own map call, for a box of about 110 m. */
export const osmMapUrl = (p: LatLng) =>
  `https://api.openstreetmap.org/api/0.6/map.json?bbox=${[p.lng - 0.0006, p.lat - 0.0005, p.lng + 0.0006, p.lat + 0.0005].map((n) => n.toFixed(6)).join(",")}`;

/** That call's nodes and ways, as Overpass would have given the buildings. */
export function fromOsmMap(json: unknown): { elements: { type: "way"; geometry: { lat: number; lon: number }[] }[] } {
  const raw = (json as { elements?: unknown } | null)?.elements;
  const all = Array.isArray(raw) ? (raw as { type?: string; id?: number; lat?: number; lon?: number; nodes?: number[]; tags?: { building?: string } }[]) : [];
  const nodes = new Map(all.filter((e) => e.type === "node").map((e) => [e.id, { lat: e.lat!, lon: e.lon! }]));
  return {
    elements: all.filter((e) => e.type === "way" && e.tags?.building).map((e) => ({ type: "way" as const, geometry: (e.nodes ?? []).flatMap((id) => nodes.get(id) ?? []) })),
  };
}

function contains(ring: LatLng[], p: LatLng): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

/** The building at the address: the one holding the point, otherwise the nearest. */
export function pickBuilding(json: unknown, p: LatLng): LatLng[] | null {
  const elements = (json as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) return null;
  const rings: LatLng[][] = [];
  for (const e of elements as { type?: string; geometry?: { lat: number; lon: number }[] }[]) {
    if (e.type !== "way" || !e.geometry) continue;
    const ring = e.geometry.map((g) => ({ lat: g.lat, lng: g.lon }));
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (ring.length > 1 && first.lat === last.lat && first.lng === last.lng) ring.pop();
    if (ring.length >= 3) rings.push(ring);
  }
  const away = (ring: LatLng[]) => {
    const c = centroid(ring);
    return Math.hypot(c.lat - p.lat, (c.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180));
  };
  return rings.find((r) => contains(r, p)) ?? rings.sort((a, b) => away(a) - away(b))[0] ?? null;
}
