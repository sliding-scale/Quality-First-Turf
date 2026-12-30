import { describe, expect, it } from "vitest";
import { priceForAddOn } from "../../convex/crm/lib/addOnPrices";

/* D-259: an add-on's extra price per unit comes from the Products & Services item that names it ("97.01 RP - Add Ons - ... Installed"). */
const item = (name: string, cents: number, available = true) => ({ name, unitPriceCents: cents, available });

describe("priceForAddOn", () => {
  const list = [
    item("97.01 RP - Add Ons - #16 / #20 Silica Sand Installed", 35),
    item("97.02 RP - Add Ons - #60 Silica Sand Installed", 30),
    item("97.03 RP - Add Ons - Pet Deodorizer [Zeolite] Installed", 80),
    item("97.06 RP - Add Ons - 3 Oz. Weed Cloth Installed", 155),
    item("97.10 RP - Add Ons - Black Aluminium Border Installed", 1200),
    item("7.06 RP - Concrete / Rock Demo & Regrade [2000 + SF]", 275),
  ];
  it("finds the Add Ons item holding the add-on's words, leaving out Additional", () => {
    expect(priceForAddOn("Additional #16 / #20 Silica Sand", list)?.unitPriceCents).toBe(35);
    expect(priceForAddOn("Additional #60 Silica Sand", list)?.unitPriceCents).toBe(30);
    expect(priceForAddOn("Additional Pet Deodorizer", list)?.unitPriceCents).toBe(80);
    expect(priceForAddOn("Additional Weed Cloth", list)?.unitPriceCents).toBe(155);
  });
  it("reads Aluminium as Aluminum", () => {
    expect(priceForAddOn("Black Aluminum Border", list)?.unitPriceCents).toBe(1200);
  });
  it("does not take a service that only shares words, which is not an add-on", () => {
    expect(priceForAddOn("Concrete / Rock", list)).toBeNull();
  });
  it("takes an item named exactly like the add-on, and prefers one offered on quotes, then the shortest name", () => {
    expect(priceForAddOn("Concrete / Rock", [...list, item("Concrete / Rock", 25)])?.unitPriceCents).toBe(25);
    expect(priceForAddOn("Gopher Wire", [item("A Add Ons Gopher Wire", 1, false), item("B Add Ons Gopher Wire", 2)])?.unitPriceCents).toBe(2);
    expect(priceForAddOn("Gopher Wire", [item("Long name Add Ons Gopher Wire", 1), item("Add Ons Gopher Wire", 2)])?.unitPriceCents).toBe(2);
  });
  it("gives nothing when no item names it", () => {
    expect(priceForAddOn("Additional Seam Tape", [item("Add Ons - Gopher Wire", 225)])).toBeNull();
    expect(priceForAddOn("", list)).toBeNull();
  });
});
