/* Bulk add materials and kits from a CSV file, the way Products & Services does it (client feedback, 2026-12-29). Pure TypeScript with no Convex
   or React imports, so the backend, the import screens and the tests share one set of rules. Every row that cannot be used is returned with its
   line, its name, the reason and its own cells, so nothing is dropped silently (CRM rule 6). Line numbers are the file's own, the header being 1. */

import { centsFromText, nameKeyOf, parseCsv, type ImportProblem } from "./catalogue";
import { formulaProblem } from "./formula";
import { ROUNDINGS, type Rounding } from "./takeoff";

export type { ImportProblem };

const csvCell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const dollars = (cents: number) => (cents / 100).toFixed(2);
const toLines = (header: readonly string[], rows: string[][]) => [header.join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n") + "\r\n";

/** Finds each field's column by any of its spellings (lower case). */
function columns<F extends string>(header: string[], spellings: Record<F, string[]>): Record<F, number> {
  const h = header.map((x) => x.trim().toLowerCase());
  return Object.fromEntries((Object.keys(spellings) as F[]).map((f) => [f, h.findIndex((x) => spellings[f].includes(x))])) as Record<F, number>;
}

/* ---- Materials: one row per material ---- */

/** One material as the import sends it. `inStock` left out: the amount in stock is not changed. */
export type MaterialRow = {
  line: number;
  name: string;
  sku: string;
  category: string;
  unit: string;
  costCents?: number;
  supplier: string;
  leadTimeDays?: number;
  inStock?: number;
  sizeDetails: string;
  formula: string;
  wastagePercent: number;
  rounding: Rounding;
};

/** The columns of our own materials file (the export and the sample), in order. */
export const MATERIAL_COLUMNS = ["Name", "SKU", "Category", "Unit", "Cost", "Supplier", "Lead Time (days)", "In Stock", "Size Details", "Formula", "Wastage (%)", "Rounding"] as const;

/** The words the file uses for each rounding, as the material dialog shows them. */
export const ROUNDING_TEXT: Record<Rounding, string> = { up: "Up to a whole unit", nearest: "To the nearest unit", none: "Keep decimals" };
const ROUNDING_WORDS: Record<string, Rounding> = {
  up: "up", "round up": "up", "up to a whole unit": "up", ceil: "up", ceiling: "up",
  nearest: "nearest", "to the nearest unit": "nearest", "round to nearest": "nearest", round: "nearest",
  none: "none", "keep decimals": "none", decimals: "none", "no rounding": "none",
};

type MaterialField = "name" | "sku" | "category" | "unit" | "cost" | "supplier" | "lead" | "stock" | "size" | "formula" | "waste" | "rounding";
const MATERIAL_HEADERS: Record<MaterialField, string[]> = {
  name: ["name", "material", "material name"],
  sku: ["sku", "sku / code", "code", "item code"],
  category: ["category", "group"],
  unit: ["unit", "ordered in", "ordered in (unit)", "uom", "unit of measure"],
  cost: ["cost", "cost ($)", "cost per unit", "cost per unit ($)", "unit cost", "unit cost ($)"],
  supplier: ["supplier", "vendor"],
  lead: ["lead time (days)", "lead time", "lead time days", "lead days"],
  stock: ["in stock", "in stock (units)", "stock", "on hand"],
  size: ["size details", "size", "size detail"],
  formula: ["formula", "quantity formula"],
  waste: ["wastage (%)", "wastage", "wastage %", "waste", "waste (%)", "waste %"],
  rounding: ["rounding", "round"],
};

/** The reason a material cannot be saved, or null. The same rules as the material dialog and `materials.save`. */
export function materialProblem(m: Omit<MaterialRow, "line">): string | null {
  const name = m.name.trim();
  if (!name) return "Give the material a name.";
  if (name.length > 200) return "The name is longer than 200 characters.";
  if (!m.unit.trim()) return "Say what it is ordered in (roll, bag, ton...).";
  if (!m.formula.trim()) return "Give the formula.";
  const why = formulaProblem(m.formula);
  if (why) return `Formula: ${why}`;
  if (!Number.isFinite(m.wastagePercent) || m.wastagePercent < 0 || m.wastagePercent > 100) return "Wastage is between 0 and 100 percent.";
  if (!(ROUNDINGS as readonly string[]).includes(m.rounding)) return "Pick how to round.";
  if (m.costCents !== undefined && (!Number.isInteger(m.costCents) || m.costCents < 0 || m.costCents > 100_000_000_00)) return "Check the cost.";
  if (m.leadTimeDays !== undefined && (!Number.isInteger(m.leadTimeDays) || m.leadTimeDays < 0 || m.leadTimeDays > 365)) return "The lead time is between 0 and 365 days.";
  if (m.inStock !== undefined && (!Number.isFinite(m.inStock) || m.inStock < 0)) return "Check the amount in stock.";
  return null;
}

export type MaterialOut = { name: string; sku: string; category: string; unit: string; costCents: number | null; supplier: string; leadTimeDays: number | null; inStock: number | null; sizeDetails: string; formula: string; wastagePercent: number; rounding: Rounding };

export function materialsToCsv(items: MaterialOut[]): string {
  return toLines(MATERIAL_COLUMNS, items.map((m) => [
    m.name, m.sku, m.category, m.unit, m.costCents === null ? "" : dollars(m.costCents), m.supplier, m.leadTimeDays === null ? "" : String(m.leadTimeDays),
    m.inStock === null ? "" : String(m.inStock), m.sizeDetails, m.formula, String(m.wastagePercent), ROUNDING_TEXT[m.rounding],
  ]));
}

/** One example row, so a file can be made in the right shape. */
export const MATERIAL_SAMPLE_CSV = materialsToCsv([
  { name: "Artificial Grass Roll", sku: "AG-15", category: "Turf installation", unit: "roll", costCents: 120000, supplier: "", leadTimeDays: 3, inStock: null, sizeDetails: "15 ft wide, 100 ft long", formula: "ceil(area / 1500)", wastagePercent: 10, rounding: "up" },
  { name: "Class II Road Base", sku: "", category: "Turf installation", unit: "ton", costCents: 4500, supplier: "", leadTimeDays: null, inStock: null, sizeDetails: "", formula: "area * 3 / 12 / 27 * 1.4", wastagePercent: 0, rounding: "nearest" },
]);

/** Reads a materials CSV. Name, Unit and Formula are needed; a blank Wastage is 0 and a blank Rounding rounds up. A blank In Stock leaves the amount
 *  in stock as it is. */
export function materialsFromCsv(text: string): { rows: MaterialRow[]; problems: ImportProblem[]; headerProblem: string | null } {
  const table = parseCsv(text);
  if (table.length === 0) return { rows: [], problems: [], headerProblem: "The file is empty." };
  const col = columns(table[0], MATERIAL_HEADERS);
  const missing = (["name", "unit", "formula"] as const).filter((f) => col[f] < 0).map((f) => `"${f === "name" ? "Name" : f === "unit" ? "Unit" : "Formula"}"`);
  if (missing.length) return { rows: [], problems: [], headerProblem: `The first row needs ${missing.length === 1 ? "a column" : "columns"} named ${missing.join(" and ")}.` };
  const rows: MaterialRow[] = [];
  const problems: ImportProblem[] = [];
  for (let r = 1; r < table.length; r += 1) {
    const cells = table[r];
    const get = (f: MaterialField) => (col[f] >= 0 ? (cells[col[f]] ?? "").trim() : "");
    const name = get("name").replace(/\s+/g, " ");
    const fail = (message: string) => problems.push({ line: r + 1, name, message, raw: cells });
    const cost = get("cost");
    const costCents = cost ? centsFromText(cost) : undefined;
    if (costCents === null) { fail(`"${cost}" is not a cost.`); continue; }
    const lead = get("lead");
    if (lead && !/^\d+$/.test(lead)) { fail(`"${lead}" is not a number of days.`); continue; }
    const stock = get("stock").replace(/,/g, "");
    if (stock && !/^\d+(\.\d+)?$/.test(stock)) { fail(`"${stock}" is not an amount in stock.`); continue; }
    const waste = get("waste").replace(/%/g, "").trim();
    if (waste && !/^\d+(\.\d+)?$/.test(waste)) { fail(`"${get("waste")}" is not a wastage percent.`); continue; }
    const roundText = get("rounding").toLowerCase();
    const rounding = roundText ? ROUNDING_WORDS[roundText] : "up";
    if (!rounding) { fail(`"${get("rounding")}" is not a rounding. Use Up to a whole unit, To the nearest unit or Keep decimals.`); continue; }
    const row: MaterialRow = {
      line: r + 1, name, sku: get("sku").slice(0, 60), category: get("category").slice(0, 60), unit: get("unit").slice(0, 30), supplier: get("supplier").slice(0, 100),
      sizeDetails: get("size").slice(0, 300), formula: get("formula"), wastagePercent: waste ? Number(waste) : 0, rounding,
      ...(costCents !== undefined ? { costCents } : {}), ...(lead ? { leadTimeDays: Number(lead) } : {}), ...(stock ? { inStock: Number(stock) } : {}),
    };
    const why = materialProblem(row);
    if (why) { fail(why); continue; }
    rows.push(row);
  }
  return { rows, problems, headerProblem: null };
}

/* ---- Kits: one row per kit line ---- */

/** A kit as the import sends it: the rows that shared its name, in file order. */
export type KitImport = { name: string; group: string; description: string; lines: { line: number; material: string }[] };

export const KIT_COLUMNS = ["Kit", "Group", "Description", "Material"] as const;
export const KIT_NAME_MAX = 120;
export const KIT_MAX_ITEMS = 60;

type KitField = "kit" | "group" | "description" | "material";
const KIT_HEADERS: Record<KitField, string[]> = {
  kit: ["kit", "kit name", "name"],
  group: ["group", "kit group"],
  description: ["description", "what it is measured by", "measured by"],
  material: ["material", "material name", "materials"],
};

export type KitOut = { name: string; group: string; description: string; items: { name: string }[] };

/** One row per material in each kit; the kit's group and description are on every row. */
export function kitsToCsv(kits: KitOut[]): string {
  return toLines(KIT_COLUMNS, kits.flatMap((k) => k.items.map((i) => [k.name, k.group, k.description, i.name])));
}

export const KIT_SAMPLE_CSV = kitsToCsv([
  { name: "Turf: Standard install", group: "Turf installation", description: "Measured by the area in square feet.", items: [{ name: "Artificial Grass Roll" }, { name: "Class II Road Base" }] },
]);

/** Reads a kits CSV: rows with the same Kit name (in any capitals) make one kit. Its group and description are the first ones given. A material
 *  listed twice in one kit, or a row with no kit or material, is a problem; whether each material exists is checked against the business. */
export function kitsFromCsv(text: string): { kits: KitImport[]; problems: ImportProblem[]; headerProblem: string | null; rowsRead: number } {
  const table = parseCsv(text);
  if (table.length === 0) return { kits: [], problems: [], headerProblem: "The file is empty.", rowsRead: 0 };
  const col = columns(table[0], KIT_HEADERS);
  if (col.kit < 0 || col.material < 0) return { kits: [], problems: [], headerProblem: 'The first row needs columns named "Kit" and "Material".', rowsRead: 0 };
  const byKey = new Map<string, KitImport & { seen: Set<string> }>();
  const problems: ImportProblem[] = [];
  for (let r = 1; r < table.length; r += 1) {
    const cells = table[r];
    const get = (f: KitField) => (col[f] >= 0 ? (cells[col[f]] ?? "").trim().replace(/\s+/g, " ") : "");
    const name = get("kit");
    const material = get("material");
    const fail = (message: string) => problems.push({ line: r + 1, name, message, raw: cells });
    if (!name) { fail("Give the kit a name."); continue; }
    if (name.length > KIT_NAME_MAX) { fail(`The kit name is longer than ${KIT_NAME_MAX} characters.`); continue; }
    if (!material) { fail("Give the material."); continue; }
    const key = nameKeyOf(name);
    let kit = byKey.get(key);
    if (!kit) {
      kit = { name, group: "", description: "", lines: [], seen: new Set() };
      byKey.set(key, kit);
    }
    if (!kit.group) kit.group = get("group").slice(0, 60);
    if (!kit.description) kit.description = get("description").slice(0, 300);
    const mKey = nameKeyOf(material);
    if (kit.seen.has(mKey)) { fail(`${material} is listed twice in this kit.`); continue; }
    if (kit.lines.length >= KIT_MAX_ITEMS) { fail(`A kit has up to ${KIT_MAX_ITEMS} materials.`); continue; }
    kit.seen.add(mKey);
    kit.lines.push({ line: r + 1, material });
  }
  const kits = [...byKey.values()].map((k) => ({ name: k.name, group: k.group, description: k.description, lines: k.lines }));
  return { kits, problems, headerProblem: null, rowsRead: table.length - 1 };
}
