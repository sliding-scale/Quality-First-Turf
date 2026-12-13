import { v } from "convex/values";

/* The site plan item list (Settings > Site plan items): kinds, symbols, palette keys, the starter rows, and the checks a row must pass.
   Pure TypeScript, no database access. */

export const ASSET_KINDS = ["shrub", "tree", "palm", "groundcover", "path light", "bullet light", "well light", "transformer", "feature"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const ASSET_SYMBOLS = [
  "round", "spiky", "flowering", "hedge", "vine", "canopy", "olive", "fanPalm", "starPalm", "pathLight", "bulletLight", "wellLight", "transformer", "fountain", "boulder",
] as const;
export type AssetSymbol = (typeof ASSET_SYMBOLS)[number];

/** The fixed colour palette, by key. A later task maps each key to a colour. */
export const SYMBOL_COLOR_KEYS = [
  "green", "darkGreen", "lightGreen", "teal", "greyGreen", "red", "deepRed", "redOrange", "purple", "yellow", "blue", "magenta", "grey",
] as const;
export type ColorKey = (typeof SYMBOL_COLOR_KEYS)[number];

export const vAssetKind = v.union(...ASSET_KINDS.map((k) => v.literal(k)) as [ReturnType<typeof v.literal<AssetKind>>, ReturnType<typeof v.literal<AssetKind>>, ...ReturnType<typeof v.literal<AssetKind>>[]]);
export const vAssetSymbol = v.union(...ASSET_SYMBOLS.map((k) => v.literal(k)) as [ReturnType<typeof v.literal<AssetSymbol>>, ReturnType<typeof v.literal<AssetSymbol>>, ...ReturnType<typeof v.literal<AssetSymbol>>[]]);

/** Lights and the transformer draw at a fixed 1 ft symbol and go in the lighting legend. */
export function isLight(kind: AssetKind): boolean {
  return kind === "path light" || kind === "bullet light" || kind === "well light" || kind === "transformer";
}

export const MAX_ASSETS = 200;
export const MAX_NAME = 80;
export const MAX_SIZE = 40;
export const MAX_BOTANICAL = 120;
export const MIN_SPREAD = 0.5;
export const MAX_SPREAD = 60;

/** The first problem with a row's fields, or null. */
export function checkAsset(f: { name: string; botanical?: string; size: string; color: string; spread: number }): string | null {
  const name = f.name.trim();
  if (name.length < 1 || name.length > MAX_NAME) return `The name must be 1 to ${MAX_NAME} characters.`;
  if ((f.botanical ?? "").trim().length > MAX_BOTANICAL) return `The botanical name can be up to ${MAX_BOTANICAL} characters.`;
  if (f.size.trim().length > MAX_SIZE) return `The size can be up to ${MAX_SIZE} characters.`;
  if (!(SYMBOL_COLOR_KEYS as readonly string[]).includes(f.color)) return "Pick a colour from the palette.";
  if (!Number.isFinite(f.spread) || f.spread < MIN_SPREAD || f.spread > MAX_SPREAD) return `The spread must be between ${MIN_SPREAD} and ${MAX_SPREAD} ft.`;
  return null;
}

export type StarterAsset = { name: string; botanical?: string; size: string; kind: AssetKind; symbol: AssetSymbol; color: ColorKey; spread: number };

/** The items in the client's Orange PDF (spec, "The item list"), in the PDF's order. Spreads are typical sizes, editable. */
export const STARTER_ASSETS: StarterAsset[] = [
  { name: "Cordyline", botanical: "Cordyline minalis 'Red' (Ti plant)", size: "5 gal", kind: "shrub", symbol: "spiky", color: "deepRed", spread: 3 },
  { name: "Lilyturf", botanical: "Liriope gigantea (Big blue lilyturf)", size: "5 gal", kind: "shrub", symbol: "round", color: "teal", spread: 2 },
  { name: "Photinia", botanical: "Photinia fraseri", size: "15 gal", kind: "shrub", symbol: "flowering", color: "redOrange", spread: 4 },
  { name: "Pygmy date palm", botanical: "Phoenix roebelenii", size: "15 gal", kind: "palm", symbol: "starPalm", color: "green", spread: 5 },
  // The spec says "dark red-green"; the palette has no such key, so dark green.
  { name: "Eugenia", botanical: "Eugenia myrtifolia (Eugenia hedge)", size: "15 gal", kind: "shrub", symbol: "hedge", color: "darkGreen", spread: 3 },
  { name: "Podocarpus", botanical: "Podocarpus gracilior", size: "15 gal", kind: "shrub", symbol: "round", color: "darkGreen", spread: 3 },
  { name: "Creeping fig", botanical: "Ficus pumila", size: "5 gal", kind: "shrub", symbol: "vine", color: "green", spread: 2 },
  { name: "Fruitless olive tree", botanical: "Olea europaea 'Wilsonii'", size: "42 in box", kind: "tree", symbol: "olive", color: "greyGreen", spread: 12 },
  { name: "Medjool palm", botanical: "Phoenix dactylifera 'Medjool'", size: "10-12 ft base", kind: "palm", symbol: "starPalm", color: "lightGreen", spread: 10 },
  { name: "Pineapple palm", botanical: "Phoenix canariensis", size: "10-12 ft base", kind: "palm", symbol: "starPalm", color: "green", spread: 10 },
  { name: "Path light", size: "", kind: "path light", symbol: "pathLight", color: "red", spread: 1 },
  { name: "Bullet light", size: "", kind: "bullet light", symbol: "bulletLight", color: "blue", spread: 1 },
  { name: "Transformer 500 W", size: "", kind: "transformer", symbol: "transformer", color: "magenta", spread: 1 },
  { name: "Pending selection", size: "5 gal", kind: "shrub", symbol: "flowering", color: "yellow", spread: 2 },
];
