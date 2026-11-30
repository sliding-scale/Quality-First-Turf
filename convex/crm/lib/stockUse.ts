/* A job's materials leave the yard when it goes to Construction (user, 2026-11-30): what its takeoff needs is taken out of stock, no more than
   the yard holds, once. Anything delivered straight to the job before D-141 was never in stock, so it is left out. Leftovers and differences
   are put right by counting. */

import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { onHandOf, orderedFor, qtyOf, setStock } from "./stock";

export async function takeJobStock(ctx: MutationCtx, p: Doc<"opportunities">, byName: string, now: number) {
  const takeoff = await ctx.db.query("takeoffs").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).unique();
  if (takeoff?.stockUsedAt !== undefined) return;
  const lines = await ctx.db.query("takeoffLines").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(500);
  if (lines.length === 0) return;
  const orders = await ctx.db.query("purchaseOrders").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).take(300);
  const outside = orders.filter((o) => o.status === "delivered" && o.received === undefined);
  const needed = new Map<Id<"materials">, number>();
  for (const l of lines) {
    if (!l.materialId) continue;
    needed.set(l.materialId, (needed.get(l.materialId) ?? 0) + Math.max(0, qtyOf(l) - orderedFor(l._id, outside)));
  }
  for (const [id, qty] of needed) {
    const m = await ctx.db.get(id);
    if (!m || m.businessId !== p.businessId) continue;
    const used = Math.round(Math.min(qty, onHandOf(m)) * 100) / 100;
    if (used > 0) await setStock(ctx, m, onHandOf(m) - used, { reason: "used", byName, now, opportunityId: p._id, note: `Taken for the job: ${used}` });
  }
  const stamp = { stockUsedAt: now, stockUsedByName: byName };
  if (takeoff) await ctx.db.patch(takeoff._id, stamp);
  else await ctx.db.insert("takeoffs", { businessId: p.businessId, opportunityId: p._id, inputs: {}, updatedAt: now, updatedByName: byName, ...stamp });
}
