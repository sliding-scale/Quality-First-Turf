import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { requireModule } from "./lib/access";
import { nameKeyOf } from "./lib/catalogue";
import { formulaProblem } from "./lib/formula";
import { materialProblem } from "./lib/materialCsv";
import { setStock } from "./lib/stock";
import { allows } from "./lib/permissions";
import { ownSupplier, suppliersMap } from "./lib/supplierData";
import { MAX_MATERIAL_SUPPLIERS, termsFor } from "./lib/suppliers";
import { ROUNDINGS } from "./lib/takeoff";

/** The business's materials (PRD 4.2, plan 2026-11-19-takeoff): editable data, the catalogue and formulas the client supplies. They are managed by
 *  whoever works on Preplanning (Admin, Office, Project Manager); Sales can look. Costs show only to someone who can see prices. */

const MAX_CENTS = 100_000_000_00;
const PAGE_SIZE = 25;
const LIST_CAP = 3000;

const roundingV = v.union(v.literal("up"), v.literal("nearest"), v.literal("none"));
const supplierRowV = v.object({ supplierId: v.id("suppliers"), costCents: v.optional(v.number()), leadTimeDays: v.optional(v.number()), oftenOut: v.optional(v.boolean()) });
const fields = {
  name: v.string(),
  sku: v.string(),
  category: v.string(),
  unit: v.string(),
  costCents: v.optional(v.number()),
  supplier: v.string(),
  leadTimeDays: v.optional(v.number()),
  inStock: v.optional(v.number()),
  sizeDetails: v.string(),
  formula: v.string(),
  wastagePercent: v.number(),
  rounding: roundingV,
};

/** `supplier` is the one the material suggests (D-139), or the name typed on it; `typed` is that stored name. */
const view = (m: Doc<"materials">, costs: boolean, known: Map<string, Doc<"suppliers">>) => ({
  id: m._id, name: m.name, sku: m.sku, category: m.category, unit: m.unit, costCents: costs ? m.costCents ?? null : null, supplier: termsFor(m, known).supplier, typed: m.supplier,
  leadTimeDays: m.leadTimeDays ?? null, inStock: m.inStock ?? null, sizeDetails: m.sizeDetails, formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding,
  suppliers: (m.suppliers ?? []).map((r) => ({
    supplierId: r.supplierId, name: known.get(r.supplierId)?.name ?? "", active: known.get(r.supplierId)?.active ?? false, costCents: costs ? r.costCents ?? null : null,
    leadTimeDays: r.leadTimeDays ?? null, oftenOut: r.oftenOut ?? false,
  })),
});

export const list = query({
  args: { businessId: v.id("businesses"), search: v.string(), page: v.number() },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const all = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(LIST_CAP);
    const known = await suppliersMap(ctx, args.businessId);
    const term = args.search.trim().toLowerCase();
    const found = term ? all.filter((m) => `${m.name} ${m.sku} ${m.category} ${termsFor(m, known).supplier}`.toLowerCase().includes(term)) : all;
    const page = Math.max(1, Math.floor(args.page));
    return { rows: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((m) => view(m, costs, known)), total: found.length, pageSize: PAGE_SIZE };
  },
});

/** Every material, for the takeoff's "add a material" picker. */
export const options = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const all = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(LIST_CAP);
    const known = await suppliersMap(ctx, args.businessId);
    return all.map((m) => ({ id: m._id, name: m.name, sku: m.sku, unit: m.unit, supplier: termsFor(m, known).supplier, category: m.category }));
  },
});

function check(a: { name: string; unit: string; formula: string; wastagePercent: number; rounding: string; costCents?: number; leadTimeDays?: number; inStock?: number }) {
  const name = a.name.trim().replace(/\s+/g, " ");
  if (!name) throw new ConvexError("Give the material a name.");
  if (name.length > 200) throw new ConvexError("The name is too long.");
  if (!a.unit.trim()) throw new ConvexError("Say what it is ordered in (roll, bag, ton...).");
  const why = formulaProblem(a.formula);
  if (why) throw new ConvexError(`Formula: ${why}`);
  if (!Number.isFinite(a.wastagePercent) || a.wastagePercent < 0 || a.wastagePercent > 100) throw new ConvexError("Wastage is between 0 and 100 percent.");
  if (!(ROUNDINGS as readonly string[]).includes(a.rounding)) throw new ConvexError("Pick how to round.");
  if (a.costCents !== undefined && (!Number.isInteger(a.costCents) || a.costCents < 0 || a.costCents > MAX_CENTS)) throw new ConvexError("Check the cost.");
  if (a.leadTimeDays !== undefined && (!Number.isInteger(a.leadTimeDays) || a.leadTimeDays < 0 || a.leadTimeDays > 365)) throw new ConvexError("The lead time is between 0 and 365 days.");
  if (a.inStock !== undefined && (!Number.isFinite(a.inStock) || a.inStock < 0)) throw new ConvexError("Check the amount in stock.");
  return name;
}

type SupplierRowArg = { supplierId: Id<"suppliers">; costCents?: number; leadTimeDays?: number; oftenOut?: boolean };

/** A material's supplier list as it will be stored. Without price access each price stays as it was for that supplier. */
async function supplierRows(ctx: MutationCtx, businessId: Id<"businesses">, rows: SupplierRowArg[], existing: Doc<"materials"> | null, costs: boolean) {
  if (rows.length > MAX_MATERIAL_SUPPLIERS) throw new ConvexError(`A material can have up to ${MAX_MATERIAL_SUPPLIERS} suppliers.`);
  if (new Set(rows.map((r) => r.supplierId)).size !== rows.length) throw new ConvexError("Each supplier can be on a material once.");
  const out: SupplierRowArg[] = [];
  for (const r of rows) {
    await ownSupplier(ctx, businessId, r.supplierId);
    if (r.leadTimeDays !== undefined && (!Number.isInteger(r.leadTimeDays) || r.leadTimeDays < 0 || r.leadTimeDays > 365)) throw new ConvexError("The lead time is between 0 and 365 days.");
    if (r.costCents !== undefined && (!Number.isInteger(r.costCents) || r.costCents < 0 || r.costCents > MAX_CENTS)) throw new ConvexError("Check the supplier's cost.");
    const costCents = costs ? r.costCents : existing?.suppliers?.find((x) => x.supplierId === r.supplierId)?.costCents;
    out.push({ supplierId: r.supplierId, ...(costCents === undefined ? {} : { costCents }), ...(r.leadTimeDays === undefined ? {} : { leadTimeDays: r.leadTimeDays }), ...(r.oftenOut ? { oftenOut: true } : {}) });
  }
  return out;
}

export const save = mutation({
  args: { id: v.optional(v.id("materials")), businessId: v.id("businesses"), ...fields, suppliers: v.optional(v.array(supplierRowV)), now: v.number() },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "edit");
    const name = check(args);
    const nameKey = nameKeyOf(name);
    const same = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId).eq("nameKey", nameKey)).first();
    if (same && same._id !== args.id) throw new ConvexError("A material with that name already exists.");
    const existing = args.id ? await ctx.db.get(args.id) : null;
    if (args.id && (existing === null || existing.businessId !== args.businessId)) throw new ConvexError("That material no longer exists.");
    // Someone who cannot see prices cannot change a cost: the one on the material stays.
    const costs = allows(staff.levels.prices, "view");
    const costCents = costs ? args.costCents : existing?.costCents;
    // A list left out of the save stays as it is; once there is a list, the typed name is no longer used.
    const suppliers = args.suppliers === undefined ? existing?.suppliers : await supplierRows(ctx, args.businessId, args.suppliers, existing, costs);
    const row = {
      name, nameKey, sku: args.sku.trim().slice(0, 60), category: args.category.trim().slice(0, 60), unit: args.unit.trim().slice(0, 30), costCents,
      supplier: suppliers?.length ? "" : args.supplier.trim().slice(0, 100), suppliers: suppliers?.length ? suppliers : undefined,
      leadTimeDays: args.leadTimeDays, sizeDetails: args.sizeDetails.trim().slice(0, 300), formula: args.formula.trim(), wastagePercent: args.wastagePercent,
      rounding: args.rounding, updatedAt: args.now,
    };
    let id = existing?._id;
    if (id) await ctx.db.patch(id, row);
    else id = await ctx.db.insert("materials", { businessId: args.businessId, createdAt: args.now, ...row });
    // An amount typed here is a count (D-138); an emptied one stops tracking.
    if (args.inStock !== existing?.inStock) {
      const m = (await ctx.db.get(id))!;
      if (args.inStock === undefined) await ctx.db.patch(id, { inStock: undefined, stockCountedAt: undefined, stockCountedBy: undefined });
      else await setStock(ctx, m, args.inStock, { reason: "count", byName: staff.name, now: args.now });
    }
    return id;
  },
});

/** One material with its supplier list, for linking and unlinking from the Stock page. */
export const one = query({
  args: { id: v.id("materials") },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.id);
    if (m === null) return null;
    const staff = await requireModule(ctx, m.businessId, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    return { material: view(m, costs, await suppliersMap(ctx, m.businessId)), canSeeCosts: costs, canEdit: allows(staff.levels.pipelinePreplanning, "edit") };
  },
});

/** Links and unlinks a material's suppliers, in order of preference; nothing else on the material changes. A name typed on it stays until
 *  `removeTyped`, or until a supplier from the list replaces it. */
export const setSuppliers = mutation({
  args: { id: v.id("materials"), suppliers: v.array(supplierRowV), removeTyped: v.optional(v.boolean()), now: v.number() },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.id);
    if (m === null) throw new ConvexError("That material no longer exists.");
    const staff = await requireModule(ctx, m.businessId, "pipelinePreplanning", "edit");
    const rows = await supplierRows(ctx, m.businessId, args.suppliers, m, allows(staff.levels.prices, "view"));
    await ctx.db.patch(m._id, { suppliers: rows.length ? rows : undefined, supplier: rows.length || args.removeTyped ? "" : m.supplier, updatedAt: args.now });
  },
});

export const remove = mutation({
  args: { id: v.id("materials") },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.id);
    if (m === null) return;
    await requireModule(ctx, m.businessId, "pipelinePreplanning", "full");
    await ctx.db.delete(m._id);
  },
});


/** Every material, for the CSV export (the same columns the import reads). Costs only for someone who can see prices. */
export const all = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const rows = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(LIST_CAP);
    const known = await suppliersMap(ctx, args.businessId);
    return rows.map((m) => ({
      name: m.name, sku: m.sku, category: m.category, unit: m.unit, costCents: costs ? m.costCents ?? null : null, supplier: termsFor(m, known).supplier,
      leadTimeDays: m.leadTimeDays ?? null, inStock: m.inStock ?? null, sizeDetails: m.sizeDetails, formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding,
    }));
  },
});

const importRowV = v.object({ ...fields, line: v.number() });
const MAX_IMPORT_ROWS = 100;

/** Imports one batch of materials from a file the screen has already read (client feedback, 2026-12-29), like Products & Services: a dry run
 *  first, per-row errors, nothing dropped silently (CRM rule 6). A name already in the list updates that material; its supplier list stays, and
 *  the file's supplier is used only on a material that has none. A blank In Stock leaves the stock alone; a number is a count (D-138). */
export const importRows = mutation({
  args: { businessId: v.id("businesses"), rows: v.array(importRowV), dryRun: v.boolean(), now: v.number() },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "edit");
    if (args.rows.length > MAX_IMPORT_ROWS) throw new ConvexError(`Send up to ${MAX_IMPORT_ROWS} rows at a time.`);
    const costs = allows(staff.levels.prices, "view");
    let created = 0;
    let updated = 0;
    const errors: { line: number; name: string; message: string }[] = [];
    const seen = new Set<string>();
    for (const { line, ...row } of args.rows) {
      const name = row.name.trim().replace(/\s+/g, " ");
      const why = materialProblem({ ...row, name });
      if (why) { errors.push({ line, name, message: why }); continue; }
      const nameKey = nameKeyOf(name);
      if (seen.has(nameKey)) { errors.push({ line, name, message: "The same name appears twice in this file." }); continue; }
      seen.add(nameKey);
      const same = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId).eq("nameKey", nameKey)).first();
      if (same) updated += 1;
      else created += 1;
      if (args.dryRun) continue;
      const fieldsOut = {
        sku: row.sku.trim().slice(0, 60), category: row.category.trim().slice(0, 60), unit: row.unit.trim().slice(0, 30),
        costCents: costs ? row.costCents : same?.costCents, leadTimeDays: row.leadTimeDays, sizeDetails: row.sizeDetails.trim().slice(0, 300),
        formula: row.formula.trim(), wastagePercent: row.wastagePercent, rounding: row.rounding, updatedAt: args.now,
      };
      const typed = row.supplier.trim().slice(0, 100);
      let id: Id<"materials">;
      if (same) {
        await ctx.db.patch(same._id, { ...fieldsOut, ...(same.suppliers?.length ? {} : { supplier: typed }) });
        id = same._id;
      } else {
        id = await ctx.db.insert("materials", { businessId: args.businessId, name, nameKey, supplier: typed, createdAt: args.now, ...fieldsOut });
      }
      if (row.inStock !== undefined && row.inStock !== same?.inStock) {
        await setStock(ctx, (await ctx.db.get(id))!, row.inStock, { reason: "count", byName: staff.name, now: args.now, note: "CSV import" });
      }
    }
    return { created, updated, errors };
  },
});
