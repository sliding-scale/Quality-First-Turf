/* Site plan geometry in feet (D-220). Pure: the backend, the grid editor and the tests share it. Stored points stay latitude/longitude;
   this maps them onto a flat local plane around an origin: x east, y south, in feet. */
import { centroid, type LatLng } from "./sitePlanGeo";

export type Ft = { x: number; y: number };

const FT_PER_DEG_LAT = 364567.2;
const rad = (d: number) => (d * Math.PI) / 180;
const lngScale = (origin: LatLng) => FT_PER_DEG_LAT * Math.cos(rad(origin.lat));

export function toFeet(p: LatLng, origin: LatLng): Ft {
  return { x: (p.lng - origin.lng) * lngScale(origin), y: (origin.lat - p.lat) * FT_PER_DEG_LAT };
}

export function fromFeet(q: Ft, origin: LatLng): LatLng {
  return { lat: origin.lat - q.y / FT_PER_DEG_LAT, lng: origin.lng + q.x / lngScale(origin) };
}

/** The lot's centroid, else the plan's centre. */
export function planOrigin(plan: { parcel?: { points: LatLng[] } | null; center: LatLng }): LatLng {
  const pts = plan.parcel?.points;
  return pts && pts.length ? centroid(pts) : plan.center;
}

/** The lot corner with the smallest x + y (north-west most); the origin without a lot. */
export function referenceCorner(parcel: LatLng[] | null, origin: LatLng): Ft {
  if (!parcel || !parcel.length) return { x: 0, y: 0 };
  let best = toFeet(parcel[0], origin);
  for (const p of parcel.slice(1)) {
    const f = toFeet(p, origin);
    if (f.x + f.y < best.x + best.y) best = f;
  }
  return best;
}

/** Even-odd ray cast. */
export function pointInPolygon(p: Ft, poly: Ft[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** An item's place: the location of the first closed area (in drawing order) that holds it, else its own `place`. */
export function itemPlace(
  item: { at: LatLng; place?: string },
  areas: { id: string; location?: string; points: LatLng[]; closed: boolean }[],
): string | null {
  if (areas.length) {
    const origin = item.at;
    for (const a of areas) {
      const loc = a.location?.replace(/\s+/g, " ").trim();
      if (!a.closed || !loc || a.points.length < 3) continue;
      if (pointInPolygon({ x: 0, y: 0 }, a.points.map((p) => toFeet(p, origin)))) return loc;
    }
  }
  return item.place ?? null;
}
