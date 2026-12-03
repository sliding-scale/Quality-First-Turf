/* Site plan geometry (D-171, D-173). Pure: the screen, the backend and the tests share it. Points are latitude/longitude, so a plan keeps
   its shapes whatever imagery is drawn under it. */

export type LatLng = { lat: number; lng: number };
export const TILE = 256;

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LNG = 111320;
const FT_PER_M = 3.28084;
const SQFT_PER_SQM = 10.7639;
const rad = (d: number) => (d * Math.PI) / 180;

/** Web Mercator pixels at a zoom, on a world `TILE · 2^zoom` wide. */
export function worldPx(p: LatLng, zoom: number): { x: number; y: number } {
  const size = TILE * 2 ** zoom;
  const s = Math.sin(rad(p.lat));
  return { x: ((p.lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

export function fromWorldPx(pt: { x: number; y: number }, zoom: number): LatLng {
  const size = TILE * 2 ** zoom;
  const n = Math.PI * (1 - (2 * pt.y) / size);
  return { lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, lng: (pt.x / size) * 360 - 180 };
}

export const centroid = (points: LatLng[]): LatLng => ({
  lat: points.reduce((n, p) => n + p.lat, 0) / points.length,
  lng: points.reduce((n, p) => n + p.lng, 0) / points.length,
});

/** The points in metres around their own centroid: accurate to well under 1% at the size of a lot. */
function metres(points: LatLng[]) {
  const c = centroid(points);
  const k = Math.cos(rad(c.lat));
  return points.map((p) => ({ x: (p.lng - c.lng) * k * M_PER_DEG_LNG, y: (p.lat - c.lat) * M_PER_DEG_LAT }));
}

/** Square feet inside a closed shape, to the whole foot. */
export function areaSqFt(points: LatLng[]): number {
  if (points.length < 3) return 0;
  const m = metres(points);
  const twice = m.reduce((n, a, i) => {
    const b = m[(i + 1) % m.length];
    return n + a.x * b.y - b.x * a.y;
  }, 0);
  return Math.round((Math.abs(twice) / 2) * SQFT_PER_SQM);
}

/** Feet along a line; `closed` counts the side back to the start. */
export function lengthFt(points: LatLng[], closed: boolean): number {
  if (points.length < 2) return 0;
  const m = metres(points);
  const sides = closed ? m.length : m.length - 1;
  let total = 0;
  for (let i = 0; i < sides; i++) {
    const b = m[(i + 1) % m.length];
    total += Math.hypot(b.x - m[i].x, b.y - m[i].y);
  }
  return total * FT_PER_M;
}

export const letter = (index: number) => String.fromCharCode(65 + index);

export type Side = { from: LatLng; to: LatLng; at: LatLng; feet: number };

/** A lot's sides as the county map labels them: straight pieces that keep within 30° of where a side started are one side, so a curve cut
 *  into short pieces gets one length, not ten. `at` is the point halfway along the side. */
export function lotSides(points: LatLng[], closed: boolean): Side[] {
  const n = closed ? points.length : points.length - 1;
  if (n < 1) return [];
  const pieces = Array.from({ length: n }, (_, i) => {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const k = Math.cos(rad((a.lat + b.lat) / 2));
    return { a, b, feet: lengthFt([a, b], false), angle: Math.atan2(b.lat - a.lat, (b.lng - a.lng) * k) };
  });
  const turn = (x: number, y: number) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
  const runs: (typeof pieces)[] = [];
  for (const p of pieces) {
    const run = runs.at(-1);
    if (run && turn(p.angle, run[0].angle) <= rad(30)) run.push(p);
    else runs.push([p]);
  }
  return runs.map((run) => {
    const feet = run.reduce((t, p) => t + p.feet, 0);
    let left = feet / 2;
    let at = run[0].a;
    for (const p of run) {
      if (left <= p.feet) {
        const f = p.feet ? left / p.feet : 0;
        at = { lat: p.a.lat + (p.b.lat - p.a.lat) * f, lng: p.a.lng + (p.b.lng - p.a.lng) * f };
        break;
      }
      left -= p.feet;
    }
    return { from: run[0].a, to: run[run.length - 1].b, at, feet };
  });
}
