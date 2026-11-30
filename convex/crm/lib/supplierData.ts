/* Reading the supplier list (D-139). The rules themselves are in lib/suppliers.ts. */

import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { termsFor } from "./suppliers";

export const SUPPLIER_CAP = 1000;

/** Every supplier of a business, by id: what `termsFor` needs. */
export async function suppliersMap(ctx: QueryCtx, businessId: Id<"businesses">): Promise<Map<string, Doc<"suppliers">>> {
  const all = await ctx.db.query("suppliers").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", businessId)).take(SUPPLIER_CAP);
  return new Map(all.map((s) => [s._id as string, s]));
}

/** What a takeoff line copies from its material, with the supplier, price and lead time the material suggests. */
export function materialSnapshot(m: Doc<"materials">, known: Map<string, Doc<"suppliers">>) {
  const t = termsFor(m, known);
  return {
    materialId: m._id, name: m.name, category: m.category, sku: m.sku, unit: m.unit, formula: m.formula, wastagePercent: m.wastagePercent, rounding: m.rounding,
    unitCostCents: t.costCents, leadTimeDays: t.leadTimeDays, supplier: t.supplier, supplierId: (t.supplierId ?? undefined) as Id<"suppliers"> | undefined,
  };
}

/** The supplier a save names: an id picks from the list (a switched-off one only if it is already the record's), `null` is a typed name, and
 *  leaving the id out keeps the record's link while the name is unchanged. */
export async function pickSupplier(
  ctx: QueryCtx,
  businessId: Id<"businesses">,
  have: { supplier: string; supplierId?: Id<"suppliers"> },
  pick: { supplier: string; supplierId?: Id<"suppliers"> | null },
): Promise<{ supplier: string; supplierId: Id<"suppliers"> | undefined }> {
  const typed = pick.supplier.trim().slice(0, 100);
  if (pick.supplierId) {
    if (pick.supplierId === have.supplierId) {
      const s = await ctx.db.get(pick.supplierId);
      // Kept as it was written, even if the supplier has since been renamed.
      return { supplier: have.supplier || s?.name || typed, supplierId: have.supplierId };
    }
    const s = await ownSupplier(ctx, businessId, pick.supplierId);
    if (!s.active) throw new ConvexError(`${s.name} is switched off.`);
    return { supplier: s.name, supplierId: s._id };
  }
  const same = pick.supplierId === undefined && typed === have.supplier;
  return { supplier: typed, supplierId: same ? have.supplierId : undefined };
}

/** A supplier of this business, or a refusal. */
export async function ownSupplier(ctx: QueryCtx, businessId: Id<"businesses">, id: Id<"suppliers">): Promise<Doc<"suppliers">> {
  const s = await ctx.db.get(id);
  if (s === null || s.businessId !== businessId) throw new ConvexError("That supplier no longer exists.");
  return s;
}
