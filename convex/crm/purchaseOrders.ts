import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireModule, requireProject } from "./lib/access";
import { allows, canSeeRecord } from "./lib/permissions";
import { factsOf, nextStatusProblem, readinessOf, remainingToOrder, type PoStatus } from "./lib/purchaseOrders";
import { materialsShortfall } from "./lib/readiness";
import { freeStockFor, qtyOf, setStock } from "./lib/stock";
import { nameKeyOf } from "./lib/catalogue";
import { pickSupplier, suppliersMap } from "./lib/supplierData";
import { carriersOf, expectedFrom, minimumCheck, supplierResolver, termsFor } from "./lib/suppliers";

/** A project's purchase orders and material readiness (PRD 4.4, plan 2026-11-20-purchase-orders). Preplanning work, so it follows the Preplanning
 *  module. Unit costs are prices and show only with the Prices module. Readiness is worked out here from the takeoff and the live orders, never stored. */

async function projectOf(ctx: QueryCtx, id: Id<"opportunities">, need: "view" | "edit") {
  const p = await ctx.db.get(id);
  if (p === null || p.outcome !== "won") throw new ConvexError("Purchase orders start once the project is Closed Won.");
  const staff = await requireProject(ctx, p, "pipelinePreplanning", need);
  return { p, staff };
}

const ordersOf = (ctx: QueryCtx, id: Id<"opportunities">) => ctx.db.query("purchaseOrders").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(300);
const takeoffOf = (ctx: QueryCtx, id: Id<"opportunities">) => ctx.db.query("takeoffLines").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(500);
/** Each takeoff line with its quantity and the yard stock free for it (D-138). */
async function needsOf(ctx: QueryCtx, id: Id<"opportunities">, lines: Doc<"takeoffLines">[]) {
  const stock = await freeStockFor(ctx, id, lines);
  return lines.map((l) => ({ id: l._id as string, qty: qtyOf(l), inStock: stock.get(l._id)!.free }));
}
const MAX_ORDER_LINES = 100;

type Line = Doc<"purchaseOrders">["lines"][number];
type Known = Map<string, Doc<"suppliers">>;

/** The material a line is for; a line made before orders kept it says which through its takeoff line. */
const materialOf = async (ctx: QueryCtx, l: Line) => l.materialId ?? (l.takeoffLineId ? (await ctx.db.get(l.takeoffLineId))?.materialId : undefined);

/** Reads the materials and takeoff lines behind order lines, each once however many lines share it. */
function orderReader(ctx: QueryCtx, loaded: Doc<"materials">[] = []) {
  const materials = new Map<Id<"materials">, Promise<Doc<"materials"> | null>>(loaded.map((m) => [m._id, Promise.resolve(m)]));
  const takeoffLines = new Map<Id<"takeoffLines">, Promise<Doc<"takeoffLines"> | null>>();
  return {
    materialId: async (l: Line) => {
      if (l.materialId || !l.takeoffLineId) return l.materialId;
      if (!takeoffLines.has(l.takeoffLineId)) takeoffLines.set(l.takeoffLineId, ctx.db.get(l.takeoffLineId));
      return (await takeoffLines.get(l.takeoffLineId))?.materialId;
    },
    material: (id: Id<"materials">) => {
      if (!materials.has(id)) materials.set(id, ctx.db.get(id));
      return materials.get(id)!;
    },
  };
}

/** An order as the screens show it. An order still open says which suppliers carry its materials, for its supplier box. A draft also says whether it is under the supplier's minimum and which items that supplier often runs out of
 *  (D-139); once placed there is nothing left to warn about. */
async function orderView(read: ReturnType<typeof orderReader>, o: Doc<"purchaseOrders">, costs: boolean, known: Known) {
  const supplier = o.status === "draft" && o.supplierId ? known.get(o.supplierId) : undefined;
  const open = o.status === "draft" || o.status === "ordered";
  const lines = [];
  const carried: string[][] = [];
  for (const l of o.lines) {
    const materialId = await read.materialId(l);
    const m = open && materialId ? await read.material(materialId) : null;
    if (m) carried.push((m.suppliers ?? []).map((r) => r.supplierId as string));
    lines.push({
      name: l.name, unit: l.unit, qty: l.qty, unitCostCents: costs ? l.unitCostCents ?? null : null, materialId: materialId ?? null, takeoffLineId: l.takeoffLineId ?? null,
      oftenOut: (supplier && m?.suppliers?.find((r) => r.supplierId === supplier._id)?.oftenOut) ?? false,
    });
  }
  return {
    id: o._id, businessId: o.businessId, number: o.number, supplier: o.supplier, supplierId: o.supplierId ?? null, status: o.status, notes: o.notes, expectedDate: o.expectedDate ?? null, orderedAt: o.orderedAt ?? null,
    deliveredAt: o.deliveredAt ?? null, createdByName: o.createdByName, createdAt: o.createdAt, forStock: o.opportunityId === undefined, lines, carriers: carriersOf(carried),
    totalCents: costs ? o.lines.reduce((s, l) => s + Math.round(l.qty * (l.unitCostCents ?? 0)), 0) : null,
    minimum: costs && supplier ? minimumCheck(supplier.minOrderCents, o.lines) : null,
  };
}

/** A line bought from a supplier: its price and lead time there. A typed supplier, or none, has the material's own. */
function pricedLine(l: Line, m: Doc<"materials">, known: Known, supplierId: Id<"suppliers"> | undefined): Line {
  const t = supplierId ? termsFor(m, known, supplierId) : { costCents: m.costCents, leadTimeDays: m.leadTimeDays };
  const { unitCostCents: _cost, leadTimeDays: _lead, ...rest } = l;
  return { ...rest, ...(t.costCents === undefined ? {} : { unitCostCents: t.costCents }), ...(t.leadTimeDays === undefined ? {} : { leadTimeDays: t.leadTimeDays }) };
}

export const list = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, args) => {
    const p = await ctx.db.get(args.id);
    if (p === null || p.outcome !== "won") return null;
    const staff = await requireProject(ctx, p, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const orders = await ordersOf(ctx, p._id);
    const lines = await takeoffOf(ctx, p._id);
    const known = await suppliersMap(ctx, p.businessId);
    const read = orderReader(ctx);
    const needs = await needsOf(ctx, p._id, lines);
    const r = readinessOf(needs, orders.map(factsOf));
    const remaining = remainingToOrder(needs, orders.map(factsOf));
    return {
      canSeeCosts: costs,
      orders: await Promise.all([...orders].sort((a, b) => b.createdAt - a.createdAt).map((o) => orderView(read, o, costs, known))),
      readiness: {
        ready: r.ready, open: r.open, onTheWay: r.onTheWay, latestExpected: r.latestExpected,
        lines: lines.map((l, i) => ({ name: l.name, unit: l.unit, supplier: l.supplier, ...r.lines[i], id: l._id })),
      },
      toOrderCount: remaining.size,
      /** What "Order what's short" would order, for its quantities to be checked first. */
      toOrder: lines.filter((l) => remaining.has(l._id)).map((l) => ({ id: l._id, name: l.name, unit: l.unit, supplier: l.supplier, qty: remaining.get(l._id)! })),
    };
  },
});

/** What is still missing, asked before a project is moved to Construction (D-136). null: nothing to warn about. */
export const handoffWarning = query({
  args: { id: v.id("opportunities") },
  handler: async (ctx, args) => {
    const p = await ctx.db.get(args.id);
    if (p === null) return null;
    await requireProject(ctx, p, "pipelinePreplanning", "view");
    return materialsShortfall(ctx, p._id);
  },
});

/** One draft order per supplier for whatever the takeoff still needs to buy and the live orders do not already cover. */
export const createFromTakeoff = mutation({
  args: {
    id: v.id("opportunities"), now: v.number(),
    /** The quantities to order instead of what is short; 0 leaves the line out. Lines not named are ordered as short. */
    qtys: v.optional(v.array(v.object({ takeoffLineId: v.id("takeoffLines"), qty: v.number() }))),
  },
  handler: async (ctx, args) => {
    const { p, staff } = await projectOf(ctx, args.id, "edit");
    const lines = await takeoffOf(ctx, p._id);
    const orders = await ordersOf(ctx, p._id);
    const remaining = remainingToOrder(await needsOf(ctx, p._id, lines), orders.map(factsOf));
    for (const q of args.qtys ?? []) {
      if (!remaining.has(q.takeoffLineId)) continue;
      if (!Number.isFinite(q.qty) || q.qty < 0 || q.qty > 10_000_000) throw new ConvexError("Check the quantities.");
      if (q.qty === 0) remaining.delete(q.takeoffLineId);
      else remaining.set(q.takeoffLineId, Math.round(q.qty * 100) / 100);
    }
    if (remaining.size === 0 && args.qtys?.length) throw new ConvexError("Every quantity is 0, so there is nothing to order.");
    if (remaining.size === 0) throw new ConvexError(lines.length === 0 ? "Add materials to the takeoff first." : "Everything on the takeoff is in stock or already on an order.");
    const known = await suppliersMap(ctx, p.businessId);
    // One order per supplier: those on the list by their record (under its current name), also when only their name was typed; others by that name.
    const supplierOf = supplierResolver(known);
    const groups = new Map<string, { supplier: string; supplierId: Id<"suppliers"> | undefined; lines: Doc<"takeoffLines">[] }>();
    for (const l of lines) {
      if (!remaining.has(l._id)) continue;
      const from = supplierOf(l);
      const key = from.id ?? `typed:${nameKeyOf(from.name)}`;
      let g = groups.get(key);
      if (!g) {
        g = { supplier: from.name, supplierId: from.id, lines: [] };
        groups.set(key, g);
      }
      g.lines.push(l);
    }
    let count = orders.length;
    let made = 0;
    for (const { supplier, supplierId, lines: group } of [...groups.values()].sort((a, b) => a.supplier.localeCompare(b.supplier))) {
      await ctx.db.insert("purchaseOrders", {
        businessId: p.businessId, opportunityId: p._id, number: `PO-${p.code}-${++count}`, supplier, supplierId, status: "draft", notes: "", createdByName: staff.name, createdAt: args.now,
        lines: group.map((l) => ({ takeoffLineId: l._id, materialId: l.materialId, name: l.name, unit: l.unit, qty: remaining.get(l._id)!, unitCostCents: l.unitCostCents, leadTimeDays: l.leadTimeDays })),
      });
      made++;
    }
    return made;
  },
});

async function orderOf(ctx: QueryCtx, id: Id<"purchaseOrders">) {
  const o = await ctx.db.get(id);
  if (o === null) throw new ConvexError("That order no longer exists.");
  const staff = o.opportunityId ? (await projectOf(ctx, o.opportunityId, "edit")).staff : await requireModule(ctx, o.businessId, "pipelinePreplanning", "edit");
  return { o, staff };
}

/** Changes an order's supplier, expected date, notes and (while it is a draft) its quantities, one per line in order. */
export const save = mutation({
  args: {
    id: v.id("purchaseOrders"), supplier: v.string(),
    /** A supplier from the list; `null`: the typed name; left out: the order's link stays while the name does (D-139). */
    supplierId: v.optional(v.union(v.id("suppliers"), v.null())),
    expectedDate: v.optional(v.number()), notes: v.string(), qtys: v.optional(v.array(v.number())),
  },
  handler: async (ctx, args) => {
    const { o } = await orderOf(ctx, args.id);
    if (o.status === "delivered" || o.status === "cancelled") throw new ConvexError("A delivered or cancelled order cannot change.");
    if (args.expectedDate !== undefined && (!Number.isFinite(args.expectedDate) || args.expectedDate < 0)) throw new ConvexError("Check the expected date.");
    const notes = args.notes.trim();
    if (notes.length > 3000) throw new ConvexError("The notes are too long (3,000 characters at most).");
    const picked = await pickSupplier(ctx, o.businessId, o, args);
    const patch: Partial<Doc<"purchaseOrders">> = { ...picked, expectedDate: args.expectedDate, notes };
    // A draft bought somewhere else takes that supplier's prices and lead times; a placed order keeps what was agreed.
    if (o.status === "draft" && (picked.supplierId !== o.supplierId || (!picked.supplierId && nameKeyOf(picked.supplier) !== nameKeyOf(o.supplier)))) {
      const known = await suppliersMap(ctx, o.businessId);
      patch.lines = await Promise.all(o.lines.map(async (l) => {
        const materialId = await materialOf(ctx, l);
        const m = materialId ? await ctx.db.get(materialId) : null;
        return m ? pricedLine(l, m, known, picked.supplierId) : l;
      }));
    }
    if (args.qtys !== undefined) {
      if (o.status !== "draft") throw new ConvexError("Quantities can change only while the order is a draft.");
      if (args.qtys.length !== o.lines.length) throw new ConvexError("The quantities do not match the order's lines.");
      for (const q of args.qtys) if (!Number.isFinite(q) || q <= 0 || q > 10_000_000) throw new ConvexError("Every quantity must be more than zero.");
      patch.lines = (patch.lines ?? o.lines).map((l, i) => ({ ...l, qty: Math.round(args.qtys![i] * 100) / 100 }));
    }
    await ctx.db.patch(o._id, patch);
  },
});

/** Adds what arrived (or part of it) to the yard stock, and says what went in. A material deleted since is left out. */
async function addToStock(ctx: MutationCtx, o: Pick<Doc<"purchaseOrders">, "_id" | "businessId" | "opportunityId" | "number">, rows: { materialId: Id<"materials">; qty: number }[], reason: "delivery" | "bought", byName: string, now: number) {
  const added: typeof rows = [];
  for (const row of rows) {
    if (!Number.isFinite(row.qty) || row.qty < 0 || row.qty > 10_000_000) throw new ConvexError("Check the amount going into stock.");
    if (row.qty === 0) continue;
    const m = await ctx.db.get(row.materialId);
    if (m === null) continue;
    if (m.businessId !== o.businessId) throw new ConvexError("That material no longer exists.");
    await setStock(ctx, m, (m.inStock ?? 0) + row.qty, { reason, byName, now, note: o.number, purchaseOrderId: o._id, ...(o.opportunityId ? { opportunityId: o.opportunityId } : {}) });
    added.push({ materialId: row.materialId, qty: Math.round(row.qty * 100) / 100 });
  }
  return added;
}

const stockRow = v.object({ materialId: v.id("materials"), qty: v.number() });

export const setStatus = mutation({
  args: {
    id: v.id("purchaseOrders"), status: v.union(v.literal("ordered"), v.literal("delivered"), v.literal("cancelled")), now: v.number(),
    /** On delivery: what actually arrived and goes into stock (D-141). Left out: everything on the order. */
    toStock: v.optional(v.array(stockRow)),
    /** The day it is for whoever places the order (UTC midnight), to work out when it should arrive. */
    today: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { o, staff } = await orderOf(ctx, args.id);
    const why = nextStatusProblem(o.status as PoStatus, args.status);
    if (why) throw new ConvexError(why);
    const expected = args.status === "ordered" && o.expectedDate === undefined && args.today !== undefined ? expectedFrom(args.today, o.lines.map((l) => l.leadTimeDays)) : undefined;
    await ctx.db.patch(o._id, {
      status: args.status, ...(args.status === "ordered" ? { orderedAt: args.now } : {}), ...(args.status === "delivered" ? { deliveredAt: args.now } : {}),
      ...(expected === undefined ? {} : { expectedDate: expected }),
    });
    if (args.status === "delivered") {
      const onOrder = await Promise.all(o.lines.map(async (l) => ({ materialId: await materialOf(ctx, l), qty: l.qty })));
      const ordered = new Set(onOrder.map((r) => r.materialId));
      if (args.toStock?.some((r) => !ordered.has(r.materialId))) throw new ConvexError("Only what is on the order can go into stock from it.");
      const arrived = args.toStock ?? onOrder.flatMap((r) => (r.materialId ? [{ materialId: r.materialId, qty: r.qty }] : []));
      const received = await addToStock(ctx, o, arrived, "delivery", staff.name, args.now);
      // A line made before orders kept its material says which here, so what arrived can be matched to it.
      const lines = o.lines.map((l, i) => (l.materialId || !onOrder[i].materialId ? l : { ...l, materialId: onOrder[i].materialId }));
      await ctx.db.patch(o._id, { received, lines });
    }
  },
});

/** Every supplier order of the business, newest first: for jobs and for the yard (the Orders tab of the Stock page). */
export const all = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, args) => {
    const staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "view");
    const costs = allows(staff.levels.prices, "view");
    const rows = await ctx.db.query("purchaseOrders").withIndex("by_business", (q) => q.eq("businessId", args.businessId)).order("desc").take(500);
    const jobs = new Map<Id<"opportunities">, Doc<"opportunities"> | null>();
    const known = await suppliersMap(ctx, args.businessId);
    const materials = await ctx.db.query("materials").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(3000);
    const read = orderReader(ctx, materials);
    const orders = [];
    for (const o of rows) {
      if (o.opportunityId && !jobs.has(o.opportunityId)) jobs.set(o.opportunityId, await ctx.db.get(o.opportunityId));
      const p = o.opportunityId ? jobs.get(o.opportunityId) ?? null : null;
      // Someone limited to their own records sees the orders of their jobs only.
      if (staff.assignedOnly && (!p || !canSeeRecord({ assignedOnly: true, userId: staff.userId }, p))) continue;
      orders.push({ ...(await orderView(read, o, costs, known)), job: p ? { id: p._id, code: p.code, title: p.title } : null });
    }
    const jobOptions = (await ctx.db.query("opportunities").withIndex("by_business_and_requestedAt", (q) => q.eq("businessId", args.businessId)).order("desc").take(300))
      .filter((p) => p.outcome === "won" && p.archivedAt === undefined && p.jobClosedAt === undefined && canSeeRecord({ assignedOnly: staff.assignedOnly, userId: staff.userId }, p))
      .map((p) => ({ id: p._id, code: p.code, title: p.title }));
    return {
      orders, canSeeCosts: costs, jobOptions,
      materials: materials.map((m) => {
        const t = termsFor(m, known);
        return { id: m._id, name: m.name, unit: m.unit, supplier: t.supplier, supplierId: t.supplierId as Id<"suppliers"> | null, category: m.category };
      }),
    };
  },
});

/** An order added on the Orders tab, for the yard or a job, wherever it is up to: still to be ordered (a draft), ordered and on its way, or
 *  already bought and received. Received goods go into stock; those bought for a job are set aside for it (D-141). */
export const create = mutation({
  args: {
    businessId: v.id("businesses"), opportunityId: v.optional(v.id("opportunities")), supplier: v.string(), supplierId: v.optional(v.union(v.id("suppliers"), v.null())), notes: v.string(),
    today: v.optional(v.number()),
    state: v.union(v.literal("draft"), v.literal("ordered"), v.literal("received")),
    /** The expected delivery of a draft or an order; the day something received was bought. */
    date: v.optional(v.number()),
    lines: v.array(v.object({ materialId: v.id("materials"), qty: v.number() })),
    now: v.number(),
  },
  handler: async (ctx, args) => {
    let staff = await requireModule(ctx, args.businessId, "pipelinePreplanning", "edit");
    let job: Doc<"opportunities"> | null = null;
    if (args.opportunityId) {
      const found = await projectOf(ctx, args.opportunityId, "edit");
      if (found.p.businessId !== args.businessId) throw new ConvexError("That job is not in this business.");
      job = found.p;
      staff = found.staff;
    } else if (staff.assignedOnly) throw new ConvexError("Your role can order for your own jobs only.");
    if (args.lines.length === 0) throw new ConvexError("Add at least one material.");
    if (args.lines.length > MAX_ORDER_LINES) throw new ConvexError(`An order can have up to ${MAX_ORDER_LINES} lines.`);
    if (new Set(args.lines.map((l) => l.materialId)).size !== args.lines.length) throw new ConvexError("Each material can be on an order once.");
    if (args.date !== undefined && (!Number.isFinite(args.date) || args.date < 0)) throw new ConvexError("Check the date.");
    const received = args.state === "received";
    if (received && args.date === undefined) throw new ConvexError("Pick the day it was bought.");
    const notes = args.notes.trim();
    if (notes.length > 3000) throw new ConvexError("The notes are too long (3,000 characters at most).");
    const picked = await pickSupplier(ctx, args.businessId, { supplier: "" }, args);
    const known = await suppliersMap(ctx, args.businessId);
    const taken = job ? await takeoffOf(ctx, job._id) : [];
    const lines = [];
    for (const l of args.lines) {
      if (!Number.isFinite(l.qty) || l.qty <= 0 || l.qty > 10_000_000) throw new ConvexError("Every quantity must be more than zero.");
      const m = await ctx.db.get(l.materialId);
      if (m === null || m.businessId !== args.businessId) throw new ConvexError("That material no longer exists.");
      const onJob = taken.find((t) => t.materialId === m._id);
      const line = pricedLine({ materialId: m._id, ...(onJob ? { takeoffLineId: onJob._id } : {}), name: m.name, unit: m.unit, qty: Math.round(l.qty * 100) / 100 }, m, known, picked.supplierId);
      lines.push({ ...line, materialId: m._id });
    }
    const siblings = job
      ? (await ordersOf(ctx, job._id)).length
      : (await ctx.db.query("purchaseOrders").withIndex("by_business", (q) => q.eq("businessId", args.businessId)).take(2000)).filter((o) => o.opportunityId === undefined).length;
    const number = `PO-${job ? job.code : "STOCK"}-${siblings + 1}`;
    const date = args.date ?? (args.state === "ordered" && args.today !== undefined ? expectedFrom(args.today, lines.map((l) => l.leadTimeDays)) : undefined);
    const id = await ctx.db.insert("purchaseOrders", {
      businessId: args.businessId, ...(job ? { opportunityId: job._id } : {}), number, ...picked, notes, createdByName: staff.name, createdAt: args.now, lines,
      ...(received
        ? { status: "delivered" as const, orderedAt: args.date, deliveredAt: args.date }
        : { status: args.state === "ordered" ? ("ordered" as const) : ("draft" as const), ...(args.state === "ordered" ? { orderedAt: args.now } : {}), ...(date !== undefined ? { expectedDate: date } : {}) }),
    });
    if (received) {
      const order = { _id: id, businessId: args.businessId, number, ...(job ? { opportunityId: job._id } : {}) };
      await ctx.db.patch(id, { received: await addToStock(ctx, order, lines.map((l) => ({ materialId: l.materialId, qty: l.qty })), "bought", staff.name, args.now) });
    }
    return id;
  },
});

/** Only a draft or a cancelled order can be deleted; one that was placed stays as the record. */
export const remove = mutation({
  args: { id: v.id("purchaseOrders") },
  handler: async (ctx, args) => {
    const { o } = await orderOf(ctx, args.id);
    if (o.status === "ordered" || o.status === "delivered") throw new ConvexError("An order that was placed cannot be deleted. Cancel it instead.");
    await ctx.db.delete(o._id);
  },
});
