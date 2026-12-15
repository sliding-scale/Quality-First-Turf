import { v } from "convex/values";

/* AI grass pictures: the prompt text sent to Gemini, the allowed models and limits, the error texts, the starter grass list and the
   checks a grass row must pass. Pure TypeScript, no database access. */

export const MODELS = ["gemini-3.1-flash-image", "gemini-3-pro-image"] as const;
export type AiModel = (typeof MODELS)[number];
export const DEFAULT_MODEL: AiModel = "gemini-3.1-flash-image";
export const DEFAULT_DAILY_LIMIT = 50;
export const MAX_DAILY_LIMIT = 500;

export const vAiModel = v.union(v.literal("gemini-3.1-flash-image"), v.literal("gemini-3-pro-image"));

/** The exact messages staff see. */
export const ERRORS = {
  notOn: "AI pictures aren't switched on yet.",
  limit: "Today's AI pictures are used up. Ask the office.",
  failed: "The picture could not be made. Try again.",
} as const;

/** `{grass}` is the grass name and `{look}` is ", " plus its look description (empty when the look is empty). */
export const PROMPT_TEMPLATE =
  "Edit the first photo. Replace only the existing lawn, dirt or bare ground with the artificial turf shown in the second photo ({grass}{look}): take only its blade colour, length, density and texture from the second photo, not its lighting or angle. Lay it flat and even, with clean edges along paths, borders and planters. Light the new turf exactly as the first photo is lit: every shadow that falls across the lawn now, from the house, trees, fences, plants, people or cars, stays in exactly the same place, with the same shape, edges and darkness, falling on the new turf. Turf in shadow is darker and slightly cooler; turf in sunlight is brighter, with the same light direction, warmth and time of day as the photo. Do not add, remove, move or soften any shadow. Keep everything else exactly as it is: the house, driveway, paths, curbs, pavement, road markings and the street, plants, trees, fences, sky, people and cars, and the camera angle. Do not change any colours outside the lawn. Photorealistic, no text.";

/** Added when a third image (the photo with the part to change tinted magenta) is sent. */
export const PAINTED_SUFFIX = "The third image is the same photo with the part to change tinted magenta: change only that part.";

export function promptFor(name: string, look: string, painted: boolean): string {
  const l = look.trim();
  // Function replacers, so a `$` in a name or look is never read as a replacement pattern.
  const text = PROMPT_TEMPLATE.replace("{grass}", () => name.trim()).replace("{look}", () => (l ? `, ${l}` : ""));
  return painted ? `${text} ${PAINTED_SUFFIX}` : text;
}

/** The day a picture counts against, YYYY-MM-DD in the CRM's time zone. */
export function pictureDay(ms: number, tz: string): string {
  const o: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ms)) o[p.type] = p.value;
  return `${o.year}-${o.month}-${o.day}`;
}

export const MAX_GRASSES = 100;
export const MAX_NAME = 60;
export const MAX_LOOK = 200;

/** The first problem with a grass row's fields, or null. */
export function checkGrass(f: { name: string; look: string }): string | null {
  const name = f.name.trim();
  if (name.length < 1 || name.length > MAX_NAME) return `The name must be 1 to ${MAX_NAME} characters.`;
  if (f.look.trim().length > MAX_LOOK) return `The look can be up to ${MAX_LOOK} characters.`;
  return null;
}

/** The first problem with the AI settings, or null. */
export function checkSettings(f: { model: string; dailyLimit: number }): string | null {
  if (!(MODELS as readonly string[]).includes(f.model)) return "Pick one of the listed models.";
  if (!Number.isInteger(f.dailyLimit) || f.dailyLimit < 0 || f.dailyLimit > MAX_DAILY_LIMIT) return `The daily limit must be a whole number from 0 to ${MAX_DAILY_LIMIT}.`;
  return null;
}

export type StarterGrass = { name: string; look: string };

/** One per product in convex/shared/productPhotos.ts, in its order. The looks are short descriptions of each product's photo, editable. */
export const STARTER_GRASSES: StarterGrass[] = [
  { name: "Players Choice", look: "bright green, shorter, sport-style blades" },
  { name: "Olive Natural", look: "olive green with tan thatch, natural medium blades" },
  { name: "Cali's Finest Light", look: "light fresh green, medium-length soft blades" },
  { name: "Hollywood", look: "bright emerald green, medium-length blades" },
  { name: "Spring Natural", look: "spring green with yellow-olive tones, natural medium blades" },
  { name: "La Jolla Lush", look: "deep lush green, long dense blades" },
  { name: "Pasadena", look: "olive and lime green, medium blades" },
  { name: "Cali's Finest", look: "rich mid green, medium-length soft blades" },
  { name: "Hollywood Lush", look: "bright emerald green, long dense blades" },
  { name: "Central Park", look: "classic medium green, medium-long blades" },
  { name: "Wimbledon", look: "vivid lawn green, short manicured blades" },
  { name: "Malibu", look: "warm green with light tan accents, medium blades" },
  { name: "Big Sur", look: "deep forest green, long natural blades" },
  { name: "Monterey", look: "fresh mid green with olive tones, medium blades" },
  { name: "Sol Natural", look: "sunny yellow-green with tan thatch, natural medium blades" },
  { name: "Brentwood", look: "rich dark green, long dense blades" },
  { name: "Newport", look: "bright green, medium-length soft blades" },
  { name: "Pets Choice", look: "bright green, short soft blades" },
  { name: "Kennels Best", look: "medium green, short tough blades" },
  { name: "Fringe", look: "light green, short fine blades" },
  { name: "Kids Play", look: "bright soft green, short cushioned blades" },
  { name: "Champions Choice", look: "bright sports green, short even blades" },
  { name: "Pro Putter", look: "bright putting-green colour, very short fine blades" },
  { name: "Poa Annua Natural", look: "light bluish green, short fine natural blades" },
  { name: "Poa Annua Max", look: "light bluish green, fine dense blades" },
];
