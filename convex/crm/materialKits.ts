import { CONSTRUCTION_KITS, CONSTRUCTION_MATERIALS } from "./lib/constructionStarter";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "../_generated/server";
import { requireModule } from "./lib/access";
import { nameKeyOf } from "./lib/catalogue";
import { formulaInputs } from "./lib/formula";
import { KIT_MAX_ITEMS, KIT_NAME_MAX } from "./lib/materialCsv";
import { STARTER_KITS, STARTER_MATERIALS } from "./lib/materialStarter";
import { TAKEOFF_INPUTS } from "./lib/takeoff";

/** Kits (D-104): a named list of materials that go on a takeoff together. They follow the same rule as materials: Admin, Office and Project Manager edit,
 *  Sales can look, an Admin deletes. A kit holds no rates; each material has its own formula. */

const LIST_CAP = 300;
const MAX_ITEMS = 60;
const inputOrder = (k: string) => TAKEOFF_INPUTS.findIndex((i) => i.key === k);

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const kits = await ctx.db.query("materialKits").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(LIST_CAP);
    const out = [];
    for (const k of kits) {
      const items: { id: Id<"materials">; name: string; unit: string; formula: string }[] = [];
      for (const id of k.materialIds) {
        const m = await ctx.db.get(id);
        if (m !== null && m.businessId === args.businessId) items.push({ id: m._id, name: m.name, unit: m.unit, formula: m.formula });
      }
      const uses = [...new Set(items.flatMap((i) => formulaInputs(i.formula)))].filter((k2) => inputOrder(k2) >= 0).sort((a, b) => inputOrder(a) - inputOrder(b));
      out.push({ id: k._id, name: k.name, group: k.group, description: k.description, items, missing: k.materialIds.length - items.length, uses });
    }
    return out.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  },
});

export const save = mutation({
  args: { id: v.optional(v.id("materialKits")), businessId: v.id("businesses"), name: v.string(), group: v.string(), description: v.string(), materialIds: v.array(v.id("materials")), now: v.number() },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "pipelinePreplanning", "edit");
    const name = args.name.trim().replace(/\s+/g, " ");
    if (!name) throw new ConvexError("Give the kit a name.");
    if (name.length > 120) throw new ConvexError("The name is too long.");
    if (args.materialIds.length === 0) throw new ConvexError("A kit needs at least one material.");
    if (args.materialIds.length > MAX_ITEMS) throw new ConvexError(`A kit has up to ${MAX_ITEMS} materials.`);
    if (new Set(args.materialIds).size !== args.materialIds.length) throw new ConvexError("A material can be in a kit only once.");
    for (const id of args.materialIds) {
      const m = await ctx.db.get(id);
      if (m === null || m.businessId !== args.businessId) throw new ConvexError("One of the materials no longer exists.");
    }
    const nameKey = nameKeyOf(name);
    const same = await ctx.db.query("materialKits").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId).eq("nameKey", nameKey)).first();
    if (same && same._id !== args.id) throw new ConvexError("A kit with that name already exists.");
    const existing = args.id ? await ctx.db.get(args.id) : null;
    if (args.id && (existing === null || existing.businessId !== args.businessId)) throw new ConvexError("That kit no longer exists.");
    const row = { name, nameKey, group: args.group.trim().slice(0, 60), description: args.description.trim().slice(0, 300), materialIds: args.materialIds, updatedAt: args.now };
    if (existing) {
      await ctx.db.patch(existing._id, row);
      return existing._id;
    }
    return ctx.db.insert("materialKits", { businessId: args.businessId, createdAt: args.now, ...row });
  },
});

export const remove = mutation({
  args: { id: v.id("materialKits") },
  handler: async (ctx, args) => {
    const k = await ctx.db.get(args.id);
    if (k === null) return;
    await requireModule(ctx, k.businessId, "pipelinePreplanning", "full");
    await ctx.db.delete(k._id);
  },
});

const importKitV = v.object({ name: v.string(), group: v.string(), description: v.string(), lines: v.array(v.object({ line: v.number(), material: v.string() })) });
const MAX_IMPORT_KITS = 25;

/** Imports one batch of kits from a file the screen has already read and grouped by kit name (client feedback, 2026-12-29): a dry run first,
 *  per-row errors (CRM rule 6). A kit whose name is already in the list gets the file's materials in place of its own; its group and description
 *  change only where the file gives them. A material not in this business is reported on its row and the kit is made from the rest. */
export const importRows = mutation({
  args: { businessId: v.id("businesses"), kits: v.array(importKitV), dryRun: v.boolean(), now: v.number() },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "pipelinePreplanning", "edit");
    if (args.kits.length > MAX_IMPORT_KITS) throw new ConvexError(`Send up to ${MAX_IMPORT_KITS} kits at a time.`);
    let created = 0;
    let updated = 0;
    const errors: { line: number; name: string; message: string }[] = [];
    const materialIds = new Map<string, Id<"materials"> | null>();
    const seen = new Set<string>();
    for (const k of args.kits) {
      const name = k.name.trim().replace(/\s+/g, " ");
      const first = k.lines[0]?.line ?? 0;
      if (!name) { errors.push({ line: first, name, message: "Give the kit a name." }); continue; }
      if (name.length > KIT_NAME_MAX) { errors.push({ line: first, name, message: `The kit name is longer than ${KIT_NAME_MAX} characters.` }); continue; }
      if (k.lines.length > KIT_MAX_ITEMS) { errors.push({ line: first, name, message: `A kit has up to ${KIT_MAX_ITEMS} materials.` }); continue; }
      const nameKey = nameKeyOf(name);
      if (seen.has(nameKey)) { errors.push({ line: first, name, message: "This kit appears twice in the batch." }); continue; }
      seen.add(nameKey);
      const ids: Id<"materials">[] = [];
      for (const l of k.lines) {
        const key = nameKeyOf(l.material);
        if (!materialIds.has(key)) {
          const m = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId).eq("nameKey", key)).first();
          materialIds.set(key, m?._id ?? null);
        }
        const id = materialIds.get(key);
        if (!id) { errors.push({ line: l.line, name, message: `There is no material called "${l.material.trim()}". Add it on the Materials page (or import it) first.` }); continue; }
        if (ids.includes(id)) { errors.push({ line: l.line, name, message: `${l.material.trim()} is listed twice in this kit.` }); continue; }
        ids.push(id);
      }
      if (ids.length === 0) continue;
      const same = await ctx.db.query("materialKits").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId).eq("nameKey", nameKey)).first();
      if (same) updated += 1;
      else created += 1;
      if (args.dryRun) continue;
      const group = k.group.trim().slice(0, 60);
      const description = k.description.trim().slice(0, 300);
      if (same) {
        await ctx.db.patch(same._id, { materialIds: ids, ...(group ? { group } : {}), ...(description ? { description } : {}), updatedAt: args.now });
      } else {
        await ctx.db.insert("materialKits", { businessId: args.businessId, name, nameKey, group, description, materialIds: ids, createdAt: args.now, updatedAt: args.now });
      }
    }
    return { created, updated, errors };
  },
});

/** Loads the client's material calculator (lib/materialStarter.ts): each material and kit that is not already there by name. Anything the team has
 *  already added or edited is kept as it is, so running it again only fills in what is missing. Admin only. */
export const loadStarter = mutation({
  args: { businessId: v.id("businesses"), now: v.number() },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "pipelinePreplanning", "full");
    return await fillFromStarter(ctx, args.businessId, args.now);
  },
});

/** The same load, run from the terminal for one business by its slug (`npx convex run crm/materialKits:loadStarterFor`), for a deployment where no
 *  Admin is signed in to press a button. Adds only what is missing. */
export const loadStarterFor = internalMutation({
  // `set`: the client's landscape calculator (the default), or the Construction demo set (constructionStarter.ts, user 2026-12-14).
  args: { businessSlug: v.string(), set: v.optional(v.union(v.literal("landscape"), v.literal("construction"))) },
  handler: async (ctx, args) => {
    const business = await ctx.db.query("businesses").withIndex("by_slug", (q) => q.eq("slug", args.businessSlug)).unique();
    if (business === null) throw new ConvexError(`No business with the slug ${args.businessSlug}.`);
    return args.set === "construction"
      ? await fillFromStarter(ctx, business._id, Date.now(), CONSTRUCTION_MATERIALS, CONSTRUCTION_KITS)
      : await fillFromStarter(ctx, business._id, Date.now());
  },
});

async function fillFromStarter(ctx: MutationCtx, businessId: Id<"businesses">, now: number, materials = STARTER_MATERIALS, kits = STARTER_KITS) {
  const ids = new Map<string, Id<"materials">>();
  let materialsAdded = 0;
  let materialsKept = 0;
  for (const s of materials) {
    const nameKey = nameKeyOf(s.name);
    const found: Doc<"materials"> | null = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", businessId).eq("nameKey", nameKey)).first();
    if (found) {
      ids.set(s.name, found._id);
      materialsKept += 1;
      continue;
    }
    ids.set(s.name, await ctx.db.insert("materials", {
      businessId: businessId, name: s.name, nameKey, sku: "", category: s.category, unit: s.unit, supplier: "", sizeDetails: s.sizeDetails, formula: s.formula,
      wastagePercent: s.wastagePercent, rounding: s.rounding, createdAt: now, updatedAt: now,
    }));
    materialsAdded += 1;
  }
  let kitsAdded = 0;
  let kitsKept = 0;
  for (const k of kits) {
    const nameKey = nameKeyOf(k.name);
    const found = await ctx.db.query("materialKits").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", businessId).eq("nameKey", nameKey)).first();
    if (found) {
      kitsKept += 1;
      continue;
    }
    await ctx.db.insert("materialKits", {
      businessId: businessId, name: k.name, nameKey, group: k.group, description: k.description, materialIds: k.items.map((n) => ids.get(n)!), createdAt: now, updatedAt: now,
    });
    kitsAdded += 1;
  }
  return { materialsAdded, kitsAdded, materialsKept, kitsKept };
}
