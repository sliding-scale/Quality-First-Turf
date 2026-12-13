/* The plan sheet's material textures (D-218): each area is filled with a texture for its service, as a printed landscape plan shows its
   materials. Colours carry meaning (the material), which the colour rule allows; they are as strong as the client's Orange PDF so each material reads at a glance (user, 2026-12-10, D-219). The SVG patterns are drawn by
   SitePlanCanvas from this list. */

export type FillKind = "strokes" | "dots" | "speckle" | "bricks" | "flat" | "circles" | "hatch";

export const FILLS: { id: string; label: string; services: string[]; kind: FillKind; color: string; ground: string }[] = [
  { id: "spf-grass", label: "Artificial grass", services: ["Artificial Grass", "Putting Green"], kind: "strokes", color: "#3f7d2c", ground: "#b7df9f" },
  { id: "spf-sod", label: "Sod", services: ["SOD"], kind: "dots", color: "#4f8f3a", ground: "#c9e8b4" },
  { id: "spf-rock", label: "Decorative rock", services: ["Decorative Rock"], kind: "circles", color: "#5f5a54", ground: "#cfccc7" },
  { id: "spf-dg", label: "Decomposed granite", services: ["Decomposite Granite"], kind: "speckle", color: "#8a5a22", ground: "#e9cf9f" },
  { id: "spf-pavers", label: "Pavers", services: ["Pavers"], kind: "bricks", color: "#8c4f35", ground: "#e8b9a0" },
  { id: "spf-concrete", label: "Concrete", services: ["Concrete", "Patio Covers"], kind: "flat", color: "#9b9b97", ground: "#dcdcd8" },
  { id: "spf-planting", label: "Planting", services: ["Planting", "Planter Walls"], kind: "circles", color: "#2f6b2a", ground: "#a9d58f" },
  { id: "spf-hatch", label: "Other work", services: [], kind: "hatch", color: "#5c7fa3", ground: "#dfe9f3" },
];

/** The pattern id for an area's service: its material's, the light hatch for any other service, none without a service. */
export function fillFor(service: string | undefined): string | null {
  if (!service) return null;
  return (FILLS.find((f) => f.services.includes(service)) ?? FILLS[FILLS.length - 1]).id;
}
