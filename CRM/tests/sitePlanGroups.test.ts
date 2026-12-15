import { describe, expect, it } from "vitest";
import type { AssetKind } from "../../convex/crm/lib/sitePlanAssetStarter";
import { TYPE_GROUPS, byTypeOrder, groupByType } from "../lib/site-plan-groups";

const item = (name: string, kind: AssetKind) => ({ name, kind });

describe("groupByType (D-231)", () => {
  it("groups in the fixed order and keeps the list's own order inside a group", () => {
    const groups = groupByType([
      item("Lilyturf", "groundcover"),
      item("Boxwood", "shrub"),
      item("Fountain", "feature"),
      item("Oak", "tree"),
      item("Pindo", "palm"),
      item("Holly", "shrub"),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Trees", "Palms", "Shrubs", "Groundcover", "Features"]);
    expect(groups[2].items.map((i) => i.name)).toEqual(["Boxwood", "Holly"]);
  });

  it("puts every light and the transformer under Lighting, in the list's order", () => {
    const groups = groupByType([item("Well", "well light"), item("Path", "path light"), item("Trans", "transformer"), item("Bullet", "bullet light")]);
    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe("lighting");
    expect(groups[0].items.map((i) => i.name)).toEqual(["Well", "Path", "Trans", "Bullet"]);
  });

  it("drops empty groups, and has nothing for an empty list", () => {
    expect(groupByType([item("Oak", "tree")]).map((g) => g.key)).toEqual(["trees"]);
    expect(groupByType([])).toEqual([]);
  });

  it("covers every kind once", () => {
    const kinds = TYPE_GROUPS.flatMap((g) => g.kinds);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds.sort()).toEqual(["bullet light", "feature", "groundcover", "palm", "path light", "shrub", "transformer", "tree", "well light"]);
  });
});

describe("byTypeOrder", () => {
  it("sorts a list the same way, keeping the order within a group", () => {
    const list = [item("Lilyturf", "groundcover"), item("Path", "path light"), item("Oak", "tree"), item("Boxwood", "shrub"), item("Maple", "tree")];
    expect(byTypeOrder(list).map((i) => i.name)).toEqual(["Oak", "Maple", "Boxwood", "Lilyturf", "Path"]);
  });
});
