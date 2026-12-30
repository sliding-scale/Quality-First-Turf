import { describe, expect, it } from "vitest";
import type { AssetKind } from "../../convex/crm/lib/sitePlanAssetStarter";
import { DEFAULT_CATEGORIES, byCategoryOrder, checkCategoryName, groupByCategory } from "../../convex/crm/lib/sitePlanCategories";

const item = (name: string, kind: AssetKind, categoryId?: string) => ({ name, kind, ...(categoryId ? { categoryId } : {}) });

describe("groupByCategory with the starting categories (D-231)", () => {
  it("groups in the fixed order and keeps the list's own order inside a group", () => {
    const groups = groupByCategory([
      item("Lilyturf", "groundcover"),
      item("Boxwood", "shrub"),
      item("Fountain", "feature"),
      item("Oak", "tree"),
      item("Pindo", "palm"),
      item("Holly", "shrub"),
    ], []);
    expect(groups.map((g) => g.name)).toEqual(["Trees", "Palms", "Shrubs", "Groundcover", "Features"]);
    expect(groups[2].items.map((i) => i.name)).toEqual(["Boxwood", "Holly"]);
  });

  it("puts every light and the transformer under Lighting, in the list's order", () => {
    const groups = groupByCategory([item("Well", "well light"), item("Path", "path light"), item("Trans", "transformer"), item("Bullet", "bullet light")], []);
    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe("lighting");
    expect(groups[0].items.map((i) => i.name)).toEqual(["Well", "Path", "Trans", "Bullet"]);
  });

  it("drops empty groups, and has nothing for an empty list", () => {
    expect(groupByCategory([item("Oak", "tree")], []).map((g) => g.id)).toEqual(["trees"]);
    expect(groupByCategory([], [])).toEqual([]);
  });

  it("covers every kind once", () => {
    const kinds = DEFAULT_CATEGORIES.flatMap((g) => g.kinds);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds.sort()).toEqual(["bullet light", "feature", "groundcover", "palm", "path light", "shrub", "transformer", "tree", "well light"]);
  });
});

describe("edited categories (D-262)", () => {
  const saved = [
    { _id: "c-pots", name: "Pots" },
    { _id: "c-trees", name: "Shade trees", key: "trees" },
    { _id: "c-shrubs", name: "Shrubs", key: "shrubs" },
  ];

  it("follows the saved order and names, an item's own category first, then its kind's starting one, then Other", () => {
    const groups = groupByCategory([item("Oak", "tree"), item("Urn", "feature", "c-pots"), item("Boxwood", "shrub"), item("Path", "path light"), item("Gone", "shrub", "c-deleted")], saved);
    expect(groups.map((g) => [g.name, g.items.map((i) => i.name)])).toEqual([
      ["Pots", ["Urn"]],
      ["Shade trees", ["Oak"]],
      ["Shrubs", ["Boxwood", "Gone"]],
      ["Other", ["Path"]],
    ]);
  });

  it("sorts a list the same way", () => {
    expect(byCategoryOrder([item("Boxwood", "shrub"), item("Urn", "feature", "c-pots"), item("Oak", "tree")], saved).map((i) => i.name)).toEqual(["Urn", "Oak", "Boxwood"]);
  });

  it("checks a name: length, Other, and no two alike", () => {
    expect(checkCategoryName("  Pots ", ["Trees"])).toBeNull();
    expect(checkCategoryName("", [])).toMatch(/1 to 40/);
    expect(checkCategoryName("x".repeat(41), [])).toMatch(/1 to 40/);
    expect(checkCategoryName("other", [])).toMatch(/kept/);
    expect(checkCategoryName("trees", ["Trees"])).toMatch(/already exists/);
  });
});
