/* Site plan items grouped by type (D-231): the Plan view's Items panel shows them under these headings, in this order, and Settings > Site
   plan items sorts its table the same way. Inside a group the list's own order stays. Relative imports, for the tests. */

import type { AssetKind } from "../../convex/crm/lib/sitePlanAssetStarter";

export type TypeGroupKey = "trees" | "palms" | "shrubs" | "groundcover" | "lighting" | "features";

export const TYPE_GROUPS: { key: TypeGroupKey; label: string; kinds: AssetKind[] }[] = [
  { key: "trees", label: "Trees", kinds: ["tree"] },
  { key: "palms", label: "Palms", kinds: ["palm"] },
  { key: "shrubs", label: "Shrubs", kinds: ["shrub"] },
  { key: "groundcover", label: "Groundcover", kinds: ["groundcover"] },
  { key: "lighting", label: "Lighting", kinds: ["path light", "bullet light", "well light", "transformer"] },
  { key: "features", label: "Features", kinds: ["feature"] },
];

const RANK = new Map<AssetKind, number>(TYPE_GROUPS.flatMap((g, i) => g.kinds.map((k) => [k, i] as const)));
/** A kind's group position; an unknown kind goes last. */
const rank = (k: AssetKind) => RANK.get(k) ?? TYPE_GROUPS.length;

/** The items under their group, in the fixed order; groups with no items are left out. */
export function groupByType<T extends { kind: AssetKind }>(items: T[]): { key: TypeGroupKey; label: string; items: T[] }[] {
  return TYPE_GROUPS.map((g) => ({ key: g.key, label: g.label, items: items.filter((i) => g.kinds.includes(i.kind)) })).filter((g) => g.items.length > 0);
}

/** A copy of the list sorted by group (stable, so the order inside a group stays). */
export function byTypeOrder<T extends { kind: AssetKind }>(items: T[]): T[] {
  return items.map((it, i) => ({ it, i })).sort((a, b) => rank(a.it.kind) - rank(b.it.kind) || a.i - b.i).map((x) => x.it);
}
