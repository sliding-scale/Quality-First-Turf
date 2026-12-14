import { describe, expect, it } from "vitest";
import {
  aiTag, BRUSH, brushPx, gone, leftToday, madeResult, MAX_SIDE, nudgeReveal, orderGrasses, orderPhotos, revealAt, scaleToFit, TINT, toImagePoint,
} from "../lib/ai-picture";

/* The pure parts of "Generate with AI" (D-221): the painted copy's size and tint, the brush, the before/after slider, and the lists' order. */
describe("scaleToFit", () => {
  it("shrinks a landscape photo to the long side", () => expect(scaleToFit(4032, 3024, 1536)).toEqual({ w: 1536, h: 1152 }));
  it("shrinks a portrait photo to the long side", () => expect(scaleToFit(3024, 4032, 1536)).toEqual({ w: 1152, h: 1536 }));
  it("never enlarges a small photo", () => expect(scaleToFit(800, 600, 1536)).toEqual({ w: 800, h: 600 }));
  it("keeps a photo already at the limit", () => expect(scaleToFit(1536, 1000, 1536)).toEqual({ w: 1536, h: 1000 }));
  it("rounds and never goes below 1 px", () => expect(scaleToFit(10000, 3, 1536)).toEqual({ w: 1536, h: 1 }));
  it("gives 0 x 0 for an empty image", () => expect(scaleToFit(0, 0, 1536)).toEqual({ w: 0, h: 0 }));
  it("uses 1536 px by default", () => expect(MAX_SIDE).toBe(1536));
});

describe("the tint", () => {
  it("is magenta at 45%", () => {
    expect(TINT.color).toBe("#ff00ff");
    expect(TINT.alpha).toBe(0.45);
  });
});

describe("the brush", () => {
  it("starts between its smallest and largest size", () => {
    expect(BRUSH.min).toBeLessThan(BRUSH.start);
    expect(BRUSH.start).toBeLessThan(BRUSH.max);
  });
  it("is a share of the photo's shorter side, in its own pixels", () => {
    expect(brushPx(5, 1536, 1152)).toBe(58); // 5% of 1152 = 57.6
    expect(brushPx(5, 1152, 1536)).toBe(58);
  });
  it("is at least 1 px", () => expect(brushPx(1, 10, 10)).toBe(1));
});

describe("toImagePoint", () => {
  const rect = { left: 100, top: 50, width: 400, height: 300 };
  it("turns a screen point into a share of the photo", () => expect(toImagePoint(300, 200, rect)).toEqual({ x: 0.5, y: 0.5 }));
  it("keeps a point dragged outside on the photo's edge", () => expect(toImagePoint(0, 1000, rect)).toEqual({ x: 0, y: 1 }));
  it("gives the corner for an empty box", () => expect(toImagePoint(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 }));
});

describe("the before/after slider", () => {
  const rect = { left: 20, width: 200 };
  it("reads the share across", () => expect(revealAt(70, rect)).toBe(25));
  it("stops at the ends", () => {
    expect(revealAt(0, rect)).toBe(0);
    expect(revealAt(500, rect)).toBe(100);
  });
  it("moves with the keys", () => {
    expect(nudgeReveal(50, "ArrowLeft")).toBe(45);
    expect(nudgeReveal(50, "ArrowRight")).toBe(55);
    expect(nudgeReveal(98, "ArrowRight")).toBe(100);
    expect(nudgeReveal(50, "Home")).toBe(0);
    expect(nudgeReveal(50, "End")).toBe(100);
    expect(nudgeReveal(50, "PageDown")).toBe(40);
    expect(nudgeReveal(50, "a")).toBeNull();
  });
});

describe("orderGrasses", () => {
  const rows = [
    { name: "Budget Friendly", active: true, position: 0 },
    { name: "Pasadena", active: true, position: 1 },
    { name: "Old Grass", active: false, position: 2 },
    { name: "Players Choice", active: true, position: 3 },
  ];
  it("lists only the grasses switched on, in their order", () => expect(orderGrasses(rows, "").map((r) => r.name)).toEqual(["Budget Friendly", "Pasadena", "Players Choice"]));
  it("puts the area's own product first, whatever its case", () => expect(orderGrasses(rows, " players choice ").map((r) => r.name)).toEqual(["Players Choice", "Budget Friendly", "Pasadena"]));
  it("keeps the order when the product has no prompt", () => expect(orderGrasses(rows, "Old Grass").map((r) => r.name)).toEqual(["Budget Friendly", "Pasadena", "Players Choice"]));
  it("sorts by position", () => expect(orderGrasses([rows[3], rows[0]], "").map((r) => r.name)).toEqual(["Budget Friendly", "Players Choice"]));
});

describe("orderPhotos", () => {
  const photos = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("puts the tapped photo first", () => expect(orderPhotos(photos, "c").map((p) => p.id)).toEqual(["c", "a", "b"]));
  it("keeps the order when none was tapped or it is gone", () => {
    expect(orderPhotos(photos, null).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(orderPhotos(photos, "z").map((p) => p.id)).toEqual(["a", "b", "c"]);
  });
});

describe("leftToday", () => {
  it("is the limit less what was used", () => expect(leftToday({ dailyLimit: 50, usedToday: 12 })).toBe(38));
  it("is never below 0", () => expect(leftToday({ dailyLimit: 1, usedToday: 3 })).toBe(0));
  it("is unknown while loading", () => expect(leftToday(undefined)).toBeNull());
});

describe("aiTag", () => {
  it("names the grass", () => expect(aiTag("Pasadena")).toBe("AI · Pasadena"));
  it("is just AI without a name", () => expect(aiTag("  ")).toBe("AI"));
});

describe("gone", () => {
  it("is true once a picture that was listed leaves the list", () => expect(gone("a", ["b"], new Set(["a", "b"]))).toBe(true));
  it("is false for a picture just made that the list has not caught up with", () => expect(gone("a", ["b"], new Set(["b"]))).toBe(false));
  it("is false while it is listed", () => expect(gone("a", ["a"], new Set(["a"]))).toBe(false));
  it("is false with nothing shown", () => expect(gone(null, [], new Set(["a"]))).toBe(false));
});

describe("madeResult", () => {
  const failed = "The picture could not be made. Try again.";
  it("keeps a picture with an address", () => expect(madeResult({ ok: true, id: "x", url: "https://p" }, failed)).toEqual({ ok: true, id: "x", url: "https://p" }));
  it("turns a picture with no address into the failure text", () => expect(madeResult({ ok: true, id: "x", url: "" }, failed)).toEqual({ ok: false, error: failed }));
  it("passes a refusal on word for word", () => expect(madeResult({ ok: false, error: "Today's AI pictures are used up. Ask the office." }, failed)).toEqual({ ok: false, error: "Today's AI pictures are used up. Ask the office." }));
});
