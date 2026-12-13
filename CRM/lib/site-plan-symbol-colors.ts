import type { ColorKey } from "@/convex/crm/lib/sitePlanAssetStarter";

/* The site plan items' fixed palette (D-220). These hex values are a deliberate exception to the token rule: they are the drawing's own
   plant and light colours, matched to the client's Orange PDF, and they are kept in this one file. The keys live in
   convex/crm/lib/sitePlanAssetStarter.ts so the backend can check a row's colour without React. */

export const SYMBOL_COLORS: Record<ColorKey, string> = {
  green: "#3f8f2f",
  darkGreen: "#1f5f2a",
  lightGreen: "#8cc63f",
  teal: "#2a9d8f",
  greyGreen: "#6f8f5a",
  red: "#e01b24",
  deepRed: "#7a1630",
  redOrange: "#e8501e",
  purple: "#a23fc0",
  yellow: "#f2c318",
  blue: "#1a3fd6",
  magenta: "#e020c8",
  grey: "#8a8a8a",
};

/** The outline and the leaf veins drawn over a symbol's colour. */
export const SYMBOL_INK = "#1b2a1b";
/** The light centre of a light's symbol, as the PDF's white-filled path light. */
export const SYMBOL_PAPER = "#ffffff";

/** A palette key's colour; an unknown key (an old or hand-edited row) draws grey. */
export function symbolColor(key: string): string {
  return (SYMBOL_COLORS as Record<string, string>)[key] ?? SYMBOL_COLORS.grey;
}
