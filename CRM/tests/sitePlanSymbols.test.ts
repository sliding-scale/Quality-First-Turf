import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ASSET_SYMBOLS, STARTER_ASSETS, SYMBOL_COLOR_KEYS } from "../../convex/crm/lib/sitePlanAssetStarter";
import { PlanSymbol } from "../components/site-plan-symbols";
import { SYMBOL_COLORS, symbolColor } from "../lib/site-plan-symbol-colors";

/* The site plan item symbols (D-220): our own SVG drawings in the manner of the client's Orange PDF, one per symbol name, in a fixed palette. */

const draw = (props: Partial<Parameters<typeof PlanSymbol>[0]> = {}) =>
  renderToStaticMarkup(createElement("svg", null, createElement(PlanSymbol, { symbol: "round", color: "green", size: 10, x: 5, y: 6, ...props })));

describe("PlanSymbol", () => {
  it.each(ASSET_SYMBOLS.map((s) => [s]))("draws %s as a group with shapes", (symbol) => {
    const html = draw({ symbol });
    expect(html).toMatch(/<g[^>]*data-symbol="[^"]+"/);
    expect(html).toMatch(/<(path|circle|rect|ellipse|line|polygon)/);
  });

  it("places, turns and scales the drawing in the caller's units", () => {
    const html = draw({ x: 12, y: 34, rotation: 30, size: 8 });
    expect(html).toContain("translate(12 34)");
    expect(html).toContain("rotate(30)");
    expect(html).toContain("scale(4)");
  });

  it("is faint on request", () => {
    expect(draw({ faint: true })).toMatch(/<g[^>]* opacity="0\.\d+"/);
    expect(draw()).not.toMatch(/<g[^>]* opacity="0\.\d+"/);
  });

  it("falls back to a round shrub for a symbol it does not know", () => {
    expect(draw({ symbol: "nothing" })).toContain('data-symbol="round"');
  });

  it("colours the drawing from the palette", () => {
    expect(draw({ symbol: "pathLight", color: "red" })).toContain(SYMBOL_COLORS.red);
  });
});

describe("symbol colours", () => {
  it("has a colour for every palette key", () => {
    for (const k of SYMBOL_COLOR_KEYS) expect(SYMBOL_COLORS[k]).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it("has every starter item's colour", () => {
    for (const a of STARTER_ASSETS) expect(SYMBOL_COLORS[a.color]).toBeTruthy();
  });
  it("falls back to grey for an unknown key", () => {
    expect(symbolColor("blue")).toBe(SYMBOL_COLORS.blue);
    expect(symbolColor("chartreuse")).toBe(SYMBOL_COLORS.grey);
  });
});
