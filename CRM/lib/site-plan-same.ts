/** Whether two versions of a site plan are the same drawing. Convex hands objects back with their fields in its own order, so a plain
 *  JSON comparison would take our own save for someone else's change and throw away Undo. */
const settled = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export const sameDrawing = (a: unknown, b: unknown) => settled(a) === settled(b);
