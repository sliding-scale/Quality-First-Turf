import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, query } from "../_generated/server";
import { requireModule } from "./lib/access";
import { nameKeyOf } from "./lib/catalogue";
import { formatPhone, isValidEmail, phoneDigits } from "./lib/fields";
import { allows } from "./lib/permissions";
import { SUPPLIER_CAP, ownSupplier, suppliersMap } from "./lib/supplierData";
import { STARTER_SUPPLIERS } from "./lib/supplierStarter";
import { arrangeChoices, carriersOf, termsFor } from "./lib/suppliers";

/** The business's suppliers (D-139, design 2026-11-27-suppliers). Managed like materials, by whoever works on Preplanning. A minimum order is a
 *  price and shows only to someone who can see prices. */

const MAX_CENTS = 100_000_000_00;
const PAGE_SIZE = 25;

const orderMethodV = v.union(v.literal("phone"), v.literal("email"), v.literal("portal"), v.literal("inPerson"));

const view = (s: Doc<"suppliers">, costs: boolean) => ({
  id: s._id, name: s.name, contactName: s.contactName, phone: s.phone, email: s.email, website: s.website, address: s.address, supplies: s.supplies,
  orderMethod: s.orderMethod ?? null, portalUrl: s.portalUrl, minOrderCents: costs ? s.minOrderCents ?? null : null, leadTimeDays: s.leadTimeDays ?? null, notes: s.notes, active: s.active,
});

export const list = query({
  args: { businessId: v.id("businesses"), search: v.string(), page: v.number() },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const all = await ctx.db.query("suppliers").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(SUPPLIER_CAP);
    const term = args.search.trim().toLowerCase();
    const found = term ? all.filter((s) => `${s.name} ${s.contactName} ${s.supplies} ${s.address}`.toLowerCase().includes(term)) : all;
    const page = Math.max(1, Math.floor(args.page));
    return { rows: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((s) => view(s, costs)), total: found.length, pageSize: PAGE_SIZE, anyAtAll: all.length > 0 };
  },
});

export const save = mutation({
  args: {
    id: v.optional(v.id("suppliers")), businessId: v.id("businesses"), name: v.string(), contactName: v.string(), phone: v.string(), email: v.string(), website: v.string(),
    address: v.string(), supplies: v.string(), orderMethod: v.optional(orderMethodV), portalUrl: v.string(), minOrderCents: v.optional(v.number()), leadTimeDays: v.optional(v.number()),
    notes: v.string(), active: v.boolean(), now: v.number(),
  },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "edit");
    const existing = args.id ? await ownSupplier(ctx, args.businessId, args.id) : null;
    const name = args.name.trim().replace(/\s+/g, " ");
    if (!name) throw new ConvexError("Give the supplier a name.");
    if (name.length > 100) throw new ConvexError("The name is too long (100 characters at most).");
    const nameKey = nameKeyOf(name);
    const same = await ctx.db.query("suppliers").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId).eq("nameKey", nameKey)).first();
    if (same && same._id !== args.id) throw new ConvexError("A supplier with that name already exists.");
    const typedPhone = args.phone.replace(/\D/g, "");
    if (args.phone.trim() && !(typedPhone.length === 10 || (typedPhone.length === 11 && typedPhone[0] === "1"))) throw new ConvexError("A phone number has 10 digits.");
    const phone = typedPhone ? formatPhone(typedPhone) : "";
    const email = args.email.trim();
    if (email && !isValidEmail(email)) throw new ConvexError("Check the email address.");
    if (args.leadTimeDays !== undefined && (!Number.isInteger(args.leadTimeDays) || args.leadTimeDays < 0 || args.leadTimeDays > 365)) throw new ConvexError("The lead time is between 0 and 365 days.");
    if (args.minOrderCents !== undefined && (!Number.isInteger(args.minOrderCents) || args.minOrderCents < 0 || args.minOrderCents > MAX_CENTS)) throw new ConvexError("Check the minimum order.");
    // Someone who cannot see prices cannot change one: the minimum on the supplier stays.
    const costs = allows(staff.levels.prices, "view");
    const row = {
      name, nameKey, contactName: args.contactName.trim().slice(0, 100), phone, email: email.slice(0, 200), website: args.website.trim().slice(0, 300), address: args.address.trim().slice(0, 300),
      supplies: args.supplies.trim().slice(0, 500), orderMethod: args.orderMethod, portalUrl: args.portalUrl.trim().slice(0, 300), minOrderCents: costs ? args.minOrderCents : existing?.minOrderCents,
      leadTimeDays: args.leadTimeDays, notes: args.notes.trim().slice(0, 3000), active: args.active, updatedAt: args.now,
    };
    if (existing) {
      await ctx.db.patch(existing._id, row);
      return existing._id;
    }
    return ctx.db.insert("suppliers", { businessId: args.businessId, createdAt: args.now, ...row });
  },
});

/** The suppliers a picker offers (active ones): those that carry every given material first, then in the first material's order of preference,
 *  then any that carry some, then the rest by name. A price and lead time are given when it is about one material. */
export const choices = query({
  args: { businessId: v.id("businesses"), materialIds: v.array(v.id("materials")) },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const known = await suppliersMap(ctx, args.businessId);
    const materials: Doc<"materials">[] = [];
    for (const id of [...new Set(args.materialIds)].slice(0, 100)) {
      const m = await ctx.db.get(id);
      if (m && m.businessId === args.businessId) materials.push(m);
    }
    const one = materials.length === 1 ? materials[0] : null;
    const offered = [...known.values()]
      .filter((s) => s.active)
      .map((s) => {
        const terms = one ? termsFor(one, known, s._id) : null;
        return {
          id: s._id, name: s.name, costCents: costs ? terms?.costCents ?? null : null, leadTimeDays: terms?.leadTimeDays ?? null, forMaterial: terms !== null,
          orderMethod: s.orderMethod ?? null, phone: s.phone, email: s.email, portalUrl: s.portalUrl,
        };
      });
    return arrangeChoices(offered, carriersOf(materials.map((m) => (m.suppliers ?? []).map((r) => r.supplierId as string))));
  },
});

/** Loads the client's suppliers from Bigin (lib/supplierStarter.ts): each one not already there by name; those already there are not edited.
 *  Materials, takeoff lines and orders whose typed name is a supplier's are then linked to it, so running it again only fills in what is new. */
export const loadStarter = mutation({
  args: { businessId: v.id("businesses"), now: v.number() },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "pipelinePreplanning", "full");
    const byName = new Map([...(await suppliersMap(ctx, args.businessId)).values()].map((s) => [s.nameKey, s._id]));
    let added = 0;
    let kept = 0;
    for (const s of STARTER_SUPPLIERS) {
      const nameKey = nameKeyOf(s.name);
      if (byName.has(nameKey)) {
        kept += 1;
        continue;
      }
      byName.set(nameKey, await ctx.db.insert("suppliers", { businessId: args.businessId, ...s, nameKey, website: "", portalUrl: "", notes: "", active: true, createdAt: args.now, updatedAt: args.now }));
      added += 1;
    }
    let linked = 0;
    const materials = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(3000);
    for (const m of materials) {
      const id = m.suppliers?.length ? undefined : byName.get(nameKeyOf(m.supplier));
      if (!id) continue;
      await ctx.db.patch(m._id, { supplier: "", suppliers: [{ supplierId: id }] });
      linked += 1;
    }
    // Only the rows with no link yet.
    const unlinkedLines = await ctx.db.query("takeoffLines").withIndex("by_business_and_supplier", (q) => q.eq("businessId", args.businessId).eq("supplierId", undefined)).take(5000);
    const orders = await ctx.db.query("purchaseOrders").withIndex("by_business", (q) => q.eq("businessId", args.businessId)).take(3000);
    for (const row of [...unlinkedLines, ...orders]) {
      if (row.supplierId) continue;
      const id = byName.get(nameKeyOf(row.supplier));
      if (!id) continue;
      await ctx.db.patch(row._id, { supplierId: id });
      linked += 1;
    }
    return { added, kept, linked };
  },
});

/** Only a supplier nothing refers to can be deleted; one with history is switched off instead. */
export const remove = mutation({
  args: { id: v.id("suppliers") },
  handler: async (ctx, args) => {
    const s = await ctx.db.get(args.id);
    if (s === null) return;
    await requireModule(ctx, s.businessId, "pipelinePreplanning", "full");
    const materials = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", s.businessId)).take(3000);
    const used =
      materials.some((m) => m.suppliers?.some((r) => r.supplierId === s._id)) ||
      (await ctx.db.query("takeoffLines").withIndex("by_supplier", (q) => q.eq("supplierId", s._id)).first()) !== null ||
      (await ctx.db.query("purchaseOrders").withIndex("by_supplier", (q) => q.eq("supplierId", s._id)).first()) !== null;
    if (used) throw new ConvexError("This supplier is used on materials, takeoffs or orders, so switch it off instead.");
    await ctx.db.delete(s._id);
  },
});
