/* Stock in the yard (D-138, D-141). Every material is tracked: `inStock` is everything in the yard (none recorded yet counts as 0), including
   what was delivered for a job and not yet used.
   Jobs that are won and have not recorded what they used each claim what they still need from the yard (their takeoff quantity less what is on
   the way for them). What was delivered for a job is set aside for it first; the rest goes earliest install first, so two jobs never count the
   same stock. Every change is written to `stockMovements`. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { coverage, factsOf } from "./purchaseOrders";

const round = (n: number) => Math.round(n * 100) / 100;
export const qtyOf = (l: Pick<Doc<"takeoffLines">, "qtyOverride" | "calcQty">) => l.qtyOverride ?? l.calcQty ?? 0;

/** `received`: all of this material delivered into stock for the job. */
export type Claim = { opportunityId: Id<"opportunities">; qty: number; start: number; won: number; received: number };
export const onHandOf = (m: Pick<Doc<"materials">, "inStock">) => m.inStock ?? 0;
const before = (a: Claim, b: Claim) => a.start - b.start || a.won - b.won || a.opportunityId.localeCompare(b.opportunityId);

/** A reader of claims that looks each project up once. */
export function claimReader(ctx: QueryCtx) {
  const jobs = new Map<Id<"opportunities">, Promise<{ start: number; won: number; orders: Doc<"purchaseOrders">[] } | null>>();
  const claims = new Map<Id<"materials">, Promise<Claim[]>>();

  async function load(id: Id<"opportunities">) {
    const p = await ctx.db.get(id);
    if (p === null || p.outcome !== "won" || p.archivedAt !== undefined || p.pipeline === "Sales") return null;
    const takeoff = await ctx.db.query("takeoffs").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).unique();
    if (takeoff?.stockUsedAt !== undefined) return null;
    const pkg = await ctx.db.query("workPackages").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).unique();
    const orders = await ctx.db.query("purchaseOrders").withIndex("by_opportunity", (q) => q.eq("opportunityId", id)).take(300);
    return { start: pkg?.startDate ?? Number.MAX_SAFE_INTEGER, won: p.closedAt ?? p._creationTime, orders };
  }
  const job = (id: Id<"opportunities">) => {
    if (!jobs.has(id)) jobs.set(id, load(id));
    return jobs.get(id)!;
  };

  /** What a job still needs from the yard for one of its lines. */
  async function claimOf(line: Doc<"takeoffLines">): Promise<Claim | null> {
    const j = await job(line.opportunityId);
    if (!j) return null;
    const qty = round(Math.max(0, qtyOf(line) - orderedFor(line._id, j.orders)));
    const received = line.materialId ? receivedFor(line.materialId, j.orders) : 0;
    return qty > 0 ? { opportunityId: line.opportunityId, qty, start: j.start, won: j.won, received } : null;
  }

  async function read(materialId: Id<"materials">): Promise<Claim[]> {
    const lines = await ctx.db.query("takeoffLines").withIndex("by_material", (q) => q.eq("materialId", materialId)).take(500);
    const out: Claim[] = [];
    for (const line of lines) {
      const claim = await claimOf(line);
      if (claim) out.push(claim);
    }
    return out.sort(before);
  }
  const of = (materialId: Id<"materials">) => {
    if (!claims.has(materialId)) claims.set(materialId, read(materialId));
    return claims.get(materialId)!;
  };
  return { of, job, claimOf };
}

/** How much of a takeoff line is bought and not in stock: on the way, or delivered to the job before D-141. A draft order is not bought yet,
 *  so it counts for nothing here. */
export function orderedFor(lineId: Id<"takeoffLines">, orders: Doc<"purchaseOrders">[]) {
  return coverage(lineId, orders.filter((o) => o.status === "ordered" || o.status === "delivered").map(factsOf)).covered;
}

const receivedFor = (materialId: Id<"materials">, orders: Doc<"purchaseOrders">[]) =>
  round(orders.reduce((s, o) => s + (o.received ?? []).reduce((n, r) => n + (r.materialId === materialId ? r.qty : 0), 0), 0));

/** How much of the stock is set aside for each job out of what was delivered for it; if the yard holds less than that, the earliest first. */
function setAside(claims: Claim[], onHand: number) {
  const aside = new Map<Id<"opportunities">, number>();
  let rest = onHand;
  for (const c of claims) {
    const had = aside.get(c.opportunityId) ?? 0;
    const take = Math.max(0, Math.min(c.qty, c.received - had, rest));
    aside.set(c.opportunityId, had + take);
    rest -= take;
  }
  return { aside, rest };
}

/** Every claim of a business's jobs, by material. Read job by job, so a long list of materials costs nothing extra. */
export async function claimsByMaterial(ctx: QueryCtx, businessId: Id<"businesses">) {
  const reader = claimReader(ctx);
  const won = await ctx.db.query("opportunities").withIndex("by_business_and_jobNumber", (q) => q.eq("businessId", businessId).gt("jobNumber", 0)).order("desc").take(1000);
  const out = new Map<Id<"materials">, Claim[]>();
  for (const p of won) {
    if (!(await reader.job(p._id))) continue;
    for (const line of await ctx.db.query("takeoffLines").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(500)) {
      const claim = line.materialId ? await reader.claimOf(line) : null;
      if (claim) out.set(line.materialId!, [...(out.get(line.materialId!) ?? []), claim]);
    }
  }
  return out;
}

/** For each of a project's takeoff lines, how much of the yard's stock is free for it: what is set aside for the project, plus what is left
 *  after other jobs' deliveries and earlier jobs' claims. null only for a line whose material was deleted. A project that has recorded what it
 *  used is covered. */
export async function freeStockFor(ctx: QueryCtx, opportunityId: Id<"opportunities">, lines: Doc<"takeoffLines">[]) {
  const reader = claimReader(ctx);
  const mine = await reader.job(opportunityId);
  const takeoff = await ctx.db.query("takeoffs").withIndex("by_opportunity", (q) => q.eq("opportunityId", opportunityId)).unique();
  const done = takeoff?.stockUsedAt !== undefined;
  const out = new Map<Id<"takeoffLines">, { free: number | null; onHand: number | null }>();
  for (const l of lines) {
    const m = l.materialId ? await ctx.db.get(l.materialId) : null;
    const onHand = m ? onHandOf(m) : null;
    if (done) { out.set(l._id, { free: qtyOf(l), onHand }); continue; }
    if (!m || onHand === null) { out.set(l._id, { free: null, onHand: null }); continue; }
    const claims = await reader.of(m._id);
    const { aside, rest } = setAside(claims, onHand);
    // What the jobs ahead of this one still need beyond what is already set aside for them.
    const left = new Map(aside);
    let ahead = 0;
    for (const c of claims) {
      if (!mine || before(c, { opportunityId, qty: 0, received: 0, start: mine.start, won: mine.won }) >= 0) continue;
      const covered = Math.min(c.qty, left.get(c.opportunityId) ?? 0);
      left.set(c.opportunityId, (left.get(c.opportunityId) ?? 0) - covered);
      ahead += c.qty - covered;
    }
    out.set(l._id, { free: round((aside.get(opportunityId) ?? 0) + Math.max(0, rest - ahead)), onHand });
  }
  return out;
}

export type StockReason = "count" | "delivery" | "used" | "bought";

/** Sets what is in stock for a material and writes the change down. A count also records when and by whom it was last checked. */
export async function setStock(
  ctx: MutationCtx,
  m: Doc<"materials">,
  to: number,
  a: { reason: StockReason; byName: string; now: number; note?: string; opportunityId?: Id<"opportunities">; purchaseOrderId?: Id<"purchaseOrders"> },
) {
  const after = round(Math.max(0, to));
  await ctx.db.patch(m._id, { inStock: after, updatedAt: a.now, ...(a.reason === "count" ? { stockCountedAt: a.now, stockCountedBy: a.byName } : {}) });
  await ctx.db.insert("stockMovements", {
    businessId: m.businessId, materialId: m._id, change: round(after - onHandOf(m)), after, reason: a.reason, byName: a.byName, at: a.now, note: a.note ?? "",
    ...(a.opportunityId ? { opportunityId: a.opportunityId } : {}), ...(a.purchaseOrderId ? { purchaseOrderId: a.purchaseOrderId } : {}),
  });
}
