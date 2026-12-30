import { describe, expect, it } from "vitest";
import { KIT_SAMPLE_CSV, MATERIAL_SAMPLE_CSV, kitsFromCsv, kitsToCsv, materialsFromCsv, materialsToCsv } from "../../convex/crm/lib/materialCsv";

/* Bulk add materials and kits from a CSV file (client feedback, 2026-12-29): the file is read in the browser with these rules. */

describe("reading a materials file", () => {
  it("reads the sample file back as the rows it was made from", () => {
    const r = materialsFromCsv(MATERIAL_SAMPLE_CSV);
    expect(r.headerProblem).toBeNull();
    expect(r.problems).toEqual([]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ line: 2, name: "Artificial Grass Roll", sku: "AG-15", unit: "roll", costCents: 120000, leadTimeDays: 3, formula: "ceil(area / 1500)", wastagePercent: 10, rounding: "up" });
    expect(r.rows[0].inStock).toBeUndefined();
    expect(r.rows[1]).toMatchObject({ name: "Class II Road Base", rounding: "nearest", wastagePercent: 0 });
    expect(r.rows[1].leadTimeDays).toBeUndefined();
  });

  it("needs Name, Unit and Formula columns", () => {
    expect(materialsFromCsv("").headerProblem).toMatch(/empty/);
    expect(materialsFromCsv("Name,Cost\nSand,4").headerProblem).toMatch(/"Unit" and "Formula"/);
    expect(materialsFromCsv("Material,Ordered in,Formula\nSand,bag,area / 10").rows[0]).toMatchObject({ name: "Sand", unit: "bag", rounding: "up", wastagePercent: 0 });
  });

  it("reports every row it cannot use, with its line, name and reason, and keeps its cells", () => {
    const text = [
      "Name,Unit,Formula,Cost,Lead Time (days),In Stock,Wastage (%),Rounding",
      "Sand,bag,area / 10,4.50,2,12,5%,keep decimals",
      ",bag,area,,,,,",
      "Rock,,area,,,,,",
      "Gravel,ton,area +,,,,,",
      "Mulch,yard,area,abc,,,,",
      "Edging,ft,perimeter,,two,,,",
      "Glue,oz,area,,,,150,",
      "Tape,roll,area,,,,,sideways",
      "Pins,box,eval(1),,,,,",
    ].join("\n");
    const r = materialsFromCsv(text);
    expect(r.rows.map((x) => x.name)).toEqual(["Sand"]);
    expect(r.rows[0]).toMatchObject({ costCents: 450, leadTimeDays: 2, inStock: 12, wastagePercent: 5, rounding: "none" });
    expect(r.problems.map((p) => [p.line, p.name])).toEqual([[3, ""], [4, "Rock"], [5, "Gravel"], [6, "Mulch"], [7, "Edging"], [8, "Glue"], [9, "Tape"], [10, "Pins"]]);
    expect(r.problems[0].message).toMatch(/name/);
    expect(r.problems[1].message).toMatch(/ordered in/);
    expect(r.problems[2].message).toMatch(/^Formula:/);
    expect(r.problems[3].message).toMatch(/not a cost/);
    expect(r.problems[4].message).toMatch(/days/);
    expect(r.problems[5].message).toMatch(/between 0 and 100/);
    expect(r.problems[6].message).toMatch(/rounding/);
    expect(r.problems[7].message).toMatch(/^Formula:/);
    expect(r.problems[3].raw).toEqual(["Mulch", "yard", "area", "abc", "", "", "", ""]);
  });

  it("writes an export the import reads back unchanged", () => {
    const items = [{ name: 'Rock, "river"', sku: "R1", category: "Rock", unit: "ton", costCents: 9900, supplier: "Acme", leadTimeDays: 5, inStock: 2.5, sizeDetails: "3/4 in.", formula: "area / 100", wastagePercent: 7.5, rounding: "nearest" as const }];
    const back = materialsFromCsv(materialsToCsv(items));
    expect(back.problems).toEqual([]);
    expect(back.rows).toEqual([{ line: 2, ...items[0] }]);
  });
});

describe("reading a kits file", () => {
  it("makes one kit of the rows that share a name, in any capitals, with the first group and description given", () => {
    const text = [
      "Kit,Group,Description,Material",
      "Back yard,Turf,By the area,Sand",
      "back  YARD,,,Rock",
      "Front,,,Sand",
      "Back yard,Other,Ignored,Gravel",
    ].join("\n");
    const r = kitsFromCsv(text);
    expect(r.headerProblem).toBeNull();
    expect(r.rowsRead).toBe(4);
    expect(r.kits).toEqual([
      { name: "Back yard", group: "Turf", description: "By the area", lines: [{ line: 2, material: "Sand" }, { line: 3, material: "Rock" }, { line: 5, material: "Gravel" }] },
      { name: "Front", group: "", description: "", lines: [{ line: 4, material: "Sand" }] },
    ]);
  });

  it("needs Kit and Material columns, and reports rows with no kit, no material or a material twice", () => {
    expect(kitsFromCsv("Name,Group\nA,B").headerProblem).toMatch(/"Kit" and "Material"/);
    const r = kitsFromCsv("Kit,Material\n,Sand\nA,\nA,Sand\nA,sand\n");
    expect(r.kits).toEqual([{ name: "A", group: "", description: "", lines: [{ line: 4, material: "Sand" }] }]);
    expect(r.problems.map((p) => [p.line, p.message])).toEqual([[2, "Give the kit a name."], [3, "Give the material."], [5, "sand is listed twice in this kit."]]);
  });

  it("writes an export (and a sample) the import reads back", () => {
    const kits = [{ name: "Back yard", group: "Turf", description: "By the area, in sq ft", items: [{ name: "Sand" }, { name: "Rock" }] }];
    expect(kitsFromCsv(kitsToCsv(kits)).kits).toEqual([{ name: "Back yard", group: "Turf", description: "By the area, in sq ft", lines: [{ line: 2, material: "Sand" }, { line: 3, material: "Rock" }] }]);
    expect(kitsFromCsv(KIT_SAMPLE_CSV).kits).toHaveLength(1);
  });
});
