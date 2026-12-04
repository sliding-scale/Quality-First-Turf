import { describe, expect, it } from "vitest";
import { asInput, locationTotal, measureOf, sectionFaults, toDrafts, unitOf, withTimeout, type Draft } from "../lib/visit-drafts";

/* What the worksheet by service sends when saved (D-172): the hidden fields of counted and linear services do not lose a size or a photo. */

const p = (id: string) => ({ id: id as never, url: `blob:${id}` });
const draft = (over: Partial<Draft>): Draft => ({
  id: "a1", label: "Front", service: "Artificial Grass", installType: "Standard", product: "", length: "", width: "", quantity: "", notes: "", photos: [],
  sections: [{ id: "s1", name: " Lawn ", length: "20", width: "16", size: "999", photos: [p("x")] }], ...over,
});

describe("saving the worksheet", () => {
  it("sends an L x W area with no typed size and a trimmed name, as the server stores it", () => {
    expect(asInput(draft({})).sections).toEqual([{ id: "s1", name: "Lawn", length: 20, width: 16, size: null, photoIds: ["x"] }]);
  });

  it("measures a length run with one number", () => {
    const run = asInput(draft({ service: "Underground", installType: "", sections: [{ id: "s1", name: "", length: "", width: "", size: "50", photos: [] }] }));
    expect(run.sections).toEqual([{ id: "s1", name: "", length: null, width: null, size: 50, photoIds: [] }]);
  });

  it("keeps the areas' photos and total when the service becomes one measured by count", () => {
    const counted = asInput(draft({ installType: "Artificial Grass Repair", photos: [p("own")] }));
    expect(counted).toMatchObject({ quantity: 320, length: null, width: null, photoIds: ["own", "x"] });
    expect(counted.sections).toBeUndefined();
  });

  it("shows a counted location saved with only L x W with that size as its quantity", () => {
    const [d] = toDrafts([{ id: "a1", label: "Back", service: "Artificial Grass", installType: "Artificial Grass Replacement", product: "", length: 10, width: 12, quantity: null, notes: "", photos: [], sections: [] }]);
    expect(d.quantity).toBe("120");
  });
});

describe("each service measured its own way (user, 2026-12-04)", () => {
  const one = (service: string, size: string) => draft({ service, installType: "", sections: [{ id: "s1", name: "", length: "", width: "", size, photos: [] }] });

  it("knows each service's measure", () => {
    for (const s of ["Artificial Grass", "Putting Green", "Demo", "SOD", "Concrete", "Pavers", "Patio Covers", "Decomposite Granite", "Decorative Rock"]) expect(measureOf({ service: s, installType: "", product: "" })).toBe("area");
    for (const s of ["Underground", "Retaining Walls", "Planter Walls"]) expect(measureOf({ service: s, installType: "", product: "" })).toBe("length");
    for (const s of ["Fire Pits", "Bar & Bbq", "Irrigation", "Planting"]) expect(measureOf({ service: s, installType: "", product: "" })).toBe("count");
    expect(measureOf({ service: "Low Voltage Lighting", installType: "", product: "" })).toBe("location");
    expect(measureOf({ service: "Artificial Grass", installType: "Artificial Grass Repair", product: "" })).toBe("location");
  });

  it("sends a counted area's quantity as its size, with no L x W", () => {
    expect(asInput(one("Fire Pits", "2")).sections).toEqual([{ id: "s1", name: "", length: null, width: null, size: 2, photoIds: [] }]);
    // An older area measured L x W sends only what is shown: its quantity, none typed yet.
    const old = draft({ service: "Fire Pits", installType: "" });
    expect(asInput(old).sections?.[0]).toMatchObject({ length: null, width: null, size: 999 });
  });

  it("measures a wall along its length", () => {
    expect(asInput(one("Retaining Walls", "45")).sections?.[0]).toMatchObject({ length: null, width: null, size: 45 });
    expect(unitOf(one("Planter Walls", "1"))).toBe("lin ft");
  });

  it("totals a counted location in items, with no unit, and flags a 0", () => {
    const pits = draft({ service: "Fire Pits", installType: "", sections: [{ id: "s1", name: "", length: "", width: "", size: "2", photos: [] }, { id: "s2", name: "", length: "", width: "", size: "1", photos: [] }] });
    expect(locationTotal(pits)).toBe(3);
    expect(unitOf(pits)).toBe("");
    expect(sectionFaults(one("Planting", "0"), one("Planting", "0").sections[0])).toEqual({ length: false, width: false, size: true });
  });
});

describe("an upload with no connection", () => {
  it("gives up with a message instead of waiting for ever", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "No connection.")).rejects.toThrow("No connection.");
  });
  it("passes the answer through when it arrives in time", async () => {
    await expect(withTimeout(Promise.resolve(5), 1000, "No connection.")).resolves.toBe(5);
  });
});
