import { describe, expect, it } from "vitest";
import { asInput, toDrafts, withTimeout, type Draft } from "../lib/visit-drafts";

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

describe("an upload with no connection", () => {
  it("gives up with a message instead of waiting for ever", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "No connection.")).rejects.toThrow("No connection.");
  });
  it("passes the answer through when it arrives in time", async () => {
    await expect(withTimeout(Promise.resolve(5), 1000, "No connection.")).resolves.toBe(5);
  });
});
