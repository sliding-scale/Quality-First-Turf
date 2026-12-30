import type { AssetKind } from "./sitePlanAssetStarter";

/* Site plan item categories (D-262): the headings of the Plan view's Items panel and of Settings > Site plan items, which May edits herself
   (add, rename, reorder, delete when empty). A business starts with the six of D-231. An item is in the category it was given; an item never
   given one (every item made before categories could be edited) is in the starting category for its kind, as before, and in "Other" when
   that category was deleted. The kind still decides how an item draws and which legend it counts in. Pure TypeScript. */

export type DefaultCategoryKey = "trees" | "palms" | "shrubs" | "groundcover" | "lighting" | "features";

export const DEFAULT_CATEGORIES: { key: DefaultCategoryKey; name: string; kinds: AssetKind[] }[] = [
  { key: "trees", name: "Trees", kinds: ["tree"] },
  { key: "palms", name: "Palms", kinds: ["palm"] },
  { key: "shrubs", name: "Shrubs", kinds: ["shrub"] },
  { key: "groundcover", name: "Groundcover", kinds: ["groundcover"] },
  { key: "lighting", name: "Lighting", kinds: ["path light", "bullet light", "well light", "transformer"] },
  { key: "features", name: "Features", kinds: ["feature"] },
];

export const MAX_CATEGORIES = 40;
export const MAX_CATEGORY_NAME = 40;
/** The heading of items whose category is gone. */
export const OTHER_ID = "other";
export const OTHER_NAME = "Other";

export const categoryKey = (name: string): string => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The starting category of a kind. */
export function defaultKeyOf(kind: AssetKind): DefaultCategoryKey {
  return DEFAULT_CATEGORIES.find((c) => c.kinds.includes(kind))?.key ?? "features";
}

/** The first problem with a category name, or null. `others`: the business's other names. */
export function checkCategoryName(name: string, others: string[]): string | null {
  const n = name.trim().replace(/\s+/g, " ");
  if (n.length < 1 || n.length > MAX_CATEGORY_NAME) return `A category name must be 1 to ${MAX_CATEGORY_NAME} characters.`;
  if (categoryKey(n) === categoryKey(OTHER_NAME)) return `"${OTHER_NAME}" is kept for items whose category was deleted. Pick another name.`;
  if (others.some((o) => categoryKey(o) === categoryKey(n))) return "A category with that name already exists.";
  return null;
}

export type CategoryLike = { _id: string; name: string; key?: string };

/** The id of the category an item is listed under: its own, else its kind's starting one, else Other. With no categories saved yet, the
 *  six starting ones stand in, with their keys as ids. */
export function categoryIdOf(item: { kind: AssetKind; categoryId?: string }, cats: readonly CategoryLike[]): string {
  if (item.categoryId && cats.some((c) => c._id === item.categoryId)) return item.categoryId;
  const key = defaultKeyOf(item.kind);
  return cats.find((c) => c.key === key)?._id ?? OTHER_ID;
}

/** The business's categories in order, or the six starting ones when it has none saved. */
export function categoriesOrDefault(cats: readonly CategoryLike[]): CategoryLike[] {
  return cats.length > 0 ? [...cats] : DEFAULT_CATEGORIES.map((c) => ({ _id: c.key, name: c.name, key: c.key }));
}

/** The items under their category, in the categories' order, then Other; categories with no items are left out. The list's own order
 *  stays inside a category. */
export function groupByCategory<T extends { kind: AssetKind; categoryId?: string }>(items: T[], saved: readonly CategoryLike[]): { id: string; name: string; items: T[] }[] {
  const cats = categoriesOrDefault(saved);
  const by = new Map<string, T[]>();
  for (const it of items) {
    const id = categoryIdOf(it, cats);
    const list = by.get(id);
    if (list) list.push(it);
    else by.set(id, [it]);
  }
  return [...cats.map((c) => ({ id: c._id, name: c.name })), { id: OTHER_ID, name: OTHER_NAME }]
    .map((c) => ({ ...c, items: by.get(c.id) ?? [] }))
    .filter((g) => g.items.length > 0);
}

/** A copy of the list sorted by category (stable). */
export function byCategoryOrder<T extends { kind: AssetKind; categoryId?: string }>(items: T[], saved: readonly CategoryLike[]): T[] {
  return groupByCategory(items, saved).flatMap((g) => g.items);
}
