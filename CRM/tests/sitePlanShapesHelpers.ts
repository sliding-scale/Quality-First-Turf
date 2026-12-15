export * from "../lib/site-plan-shapes";
/** The shoelace area of a polygon in feet. */
export const areaSqFtOf = (pts: { x: number; y: number }[]) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
