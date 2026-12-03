import { describe, expect, it } from "vitest";
import { sameDrawing } from "../lib/site-plan-same";

const a = { zoom: 20, house: null, shapes: [{ id: "a", kind: "area", name: undefined, points: [{ lat: 1, lng: 2 }], closed: true }] };
describe("sameDrawing", () => {
  it("sees our own save coming back, whatever order the server puts the fields in", () => {
    expect(sameDrawing(a, { shapes: [{ closed: true, id: "a", kind: "area", points: [{ lng: 2, lat: 1 }] }], house: null, zoom: 20 })).toBe(true);
  });
  it("sees a real change", () => {
    expect(sameDrawing(a, { ...a, zoom: 21 })).toBe(false);
    expect(sameDrawing(a, { ...a, shapes: [] })).toBe(false);
  });
});
