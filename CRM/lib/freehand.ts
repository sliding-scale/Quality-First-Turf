/* Freehand drawing on the site plan (user, 2026-12-04, D-175): the path a finger or mouse traces is thinned to the corners that shape it
   (Douglas-Peucker), so a freehand area is an ordinary area with draggable corners and stays under the server's corner limit. */

export type Pt = { x: number; y: number };

/** How far `p` is from the segment a to b. */
function offLine(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function thin(points: Pt[], tolerance: number): Pt[] {
  if (points.length < 3) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let far = -1;
    let most = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = offLine(points[i], points[from], points[to]);
      if (d > most) {
        most = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = true;
      stack.push([from, far], [far, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** The traced path as a closed outline: thinned to within `tolerance`, loosened until it has at most `max` corners, and without a last
    corner sitting on the first. Fewer than three corners, or one smaller than `minSize` across, is no area and gives []. */
export function freehandOutline(path: Pt[], tolerance: number, max = 200, minSize = 0): Pt[] {
  if (path.length < 3) return [];
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  if (Math.max(...xs) - Math.min(...xs) < minSize && Math.max(...ys) - Math.min(...ys) < minSize) return [];
  let t = tolerance;
  let out = thin(path, t);
  while (out.length > max) {
    t *= 1.5;
    out = thin(path, t);
  }
  if (out.length > 3 && Math.hypot(out[0].x - out.at(-1)!.x, out[0].y - out.at(-1)!.y) <= tolerance * 2) out = out.slice(0, -1);
  return out.length >= 3 ? out : [];
}
