import { describe, expect, it } from "vitest";
import { expectedFrom, minimumCheck, suggestedRow, termsFor, type SupplierFacts } from "../../convex/crm/lib/suppliers";

const known = new Map<string, SupplierFacts>([
  ["a", { name: "Sunburst", active: false }],
  ["b", { name: "Southeast", active: true, leadTimeDays: 4 }],
  ["c", { name: "Ontario", active: true }],
]);
const m = { supplier: "typed", costCents: 1000, leadTimeDays: 9, suppliers: [{ supplierId: "a" }, { supplierId: "b", costCents: 1200 }, { supplierId: "c", leadTimeDays: 2, oftenOut: true }] };

describe("supplier rules (D-139)", () => {
  it("suggests the first active supplier with its price and lead time", () => {
    expect(suggestedRow(m.suppliers, known)?.supplierId).toBe("b");
    expect(termsFor(m, known)).toEqual({ supplierId: "b", supplier: "Southeast", costCents: 1200, leadTimeDays: 4, oftenOut: false });
  });
  it("takes the row's lead time first and the material's price when the row has none", () => {
    expect(termsFor(m, known, "c")).toEqual({ supplierId: "c", supplier: "Ontario", costCents: 1000, leadTimeDays: 2, oftenOut: true });
  });
  it("gives a supplier that is not listed the material's price", () => {
    expect(termsFor({ ...m, suppliers: [] }, known, "b")).toMatchObject({ supplierId: "b", supplier: "Southeast", costCents: 1000, leadTimeDays: 4 });
  });
  it("keeps the typed name for a material with no list", () => {
    expect(termsFor({ supplier: "TurfCo" }, known)).toEqual({ supplierId: null, supplier: "TurfCo", costCents: undefined, leadTimeDays: undefined, oftenOut: false });
  });
  it("has no supplier when every listed one is off", () => {
    expect(termsFor({ ...m, suppliers: [{ supplierId: "a" }] }, known)).toMatchObject({ supplierId: null, supplier: "", costCents: 1000, leadTimeDays: 9 });
  });
  it("falls back to the material when the asked supplier is unknown", () => {
    expect(termsFor(m, known, "gone")).toMatchObject({ supplierId: null, supplier: "", costCents: 1000, leadTimeDays: 9 });
  });
  it("warns about a minimum order", () => {
    expect(minimumCheck(25000, [{ qty: 2, unitCostCents: 7000 }])).toEqual({ state: "under", minCents: 25000, totalCents: 14000, shortCents: 11000 });
    expect(minimumCheck(25000, [{ qty: 2 }])).toEqual({ state: "unpriced", minCents: 25000 });
    expect(minimumCheck(100, [{ qty: 1, unitCostCents: 100 }, { qty: 1 }])).toBeNull();
    expect(minimumCheck(undefined, [{ qty: 1 }])).toBeNull();
    expect(minimumCheck(0, [{ qty: 1 }])).toBeNull();
  });
  it("adds the longest lead time to today", () => {
    const today = Date.UTC(2026, 11, 1);
    expect(expectedFrom(today, [2, undefined, 7])).toBe(Date.UTC(2026, 11, 8));
    expect(expectedFrom(today, [0])).toBe(today);
    expect(expectedFrom(today, [undefined])).toBeUndefined();
    expect(expectedFrom(today, [])).toBeUndefined();
  });
});
