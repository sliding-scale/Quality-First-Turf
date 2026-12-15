/* "Generate with AI" on the Visit tab (D-221): the pure parts, so they can be tested. The painted copy sent with "Paint the area" is the photo
   at most 1536 px on its long side with the painted part tinted magenta at 45%; the brush is a share of the photo's shorter side, so a stroke
   covers the same part of the yard whatever the screen. */

/** The painted copy's long side, in px. */
export const MAX_SIDE = 1536;
/** The tint over the painted part: the prompt tells Gemini to change only the magenta part. */
export const TINT = { color: "#ff00ff", alpha: 0.45 } as const;
/** The brush slider, in % of the photo's shorter side. */
export const BRUSH = { min: 2, max: 15, start: 6 } as const;

/** A size that fits within `max` on its long side, never larger than the original, rounded and at least 1 px. */
export function scaleToFit(w: number, h: number, max: number): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The brush's width in the photo's own px. */
export const brushPx = (percent: number, w: number, h: number) => Math.max(1, Math.round((percent / 100) * Math.min(w, h)));

/** One stroke of the finger: its points as shares of the photo (0 to 1), and the brush size it was painted with (% of the shorter side). */
export type Stroke = { size: number; points: { x: number; y: number }[] };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** A screen point as a share of the box the photo fills, kept on the photo when the finger slides off it. */
export function toImagePoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }) {
  if (!(rect.width > 0) || !(rect.height > 0)) return { x: 0, y: 0 };
  return { x: clamp01((clientX - rect.left) / rect.width), y: clamp01((clientY - rect.top) / rect.height) };
}

/** How much of the AI picture shows, in % from the left, for a finger at `clientX`. */
export function revealAt(clientX: number, rect: { left: number; width: number }): number {
  if (!(rect.width > 0)) return 50;
  return Math.round(clamp01((clientX - rect.left) / rect.width) * 1000) / 10;
}

/** The slider's keys: arrows 5%, Page Up/Down 10%, Home and End the ends. Null for any other key. */
export function nudgeReveal(value: number, key: string): number | null {
  const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -10, PageUp: 10 }[key];
  if (key === "Home") return 0;
  if (key === "End") return 100;
  if (step === undefined) return null;
  return Math.min(100, Math.max(0, value + step));
}

/** The grasses that can be picked, in the list's order, with the area's own product first when it has a prompt. */
export function orderGrasses<T extends { name: string; active: boolean; position: number }>(rows: T[], product: string): T[] {
  const on = rows.filter((r) => r.active).sort((a, b) => a.position - b.position);
  const key = product.trim().toLowerCase();
  const own = key ? on.findIndex((r) => r.name.trim().toLowerCase() === key) : -1;
  return own < 0 ? on : [on[own], ...on.filter((_, i) => i !== own)];
}

/** The area's photos with the one tapped first. */
export function orderPhotos<T extends { id: string }>(photos: T[], first: string | null): T[] {
  const at = first === null ? -1 : photos.findIndex((p) => p.id === first);
  return at < 0 ? photos : [photos[at], ...photos.filter((_, i) => i !== at)];
}

/** Pictures left today, or null while the settings load. */
export function leftToday(s: { dailyLimit: number; usedToday: number } | undefined): number | null {
  return s === undefined ? null : Math.max(0, s.dailyLimit - s.usedToday);
}

/** The tag under an AI picture: "AI · A · Players Choice", with the letter of the area it is for (D-230); a location with no areas has none. */
export const aiTag = (grassName: string, letter?: string | null) => ["AI", letter?.trim(), grassName.trim()].filter(Boolean).join(" · ");

/** The picture on show was deleted elsewhere: it was in the list once and is not now. One just made, not listed yet, is not gone. */
export function gone(id: string | null, now: string[], seen: Set<string>): boolean {
  return id !== null && seen.has(id) && !now.includes(id);
}

/** What `make` answered, with a saved picture that has no address treated as a failure (there is nothing to show). */
export function madeResult<I>(r: { ok: true; id: I; url: string } | { ok: false; error: string }, failed: string): { ok: true; id: I; url: string } | { ok: false; error: string } {
  if (r.ok && !r.url) return { ok: false, error: failed };
  return r;
}
