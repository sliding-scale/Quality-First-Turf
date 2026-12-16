/* The site plan items' symbols (D-220): our own SVG drawings in the manner of the client's Orange PDF (leafy round shrubs, star palms, a
   branching olive canopy, a red path light, a blue bullet light, a magenta transformer). Each symbol is drawn once in a unit circle
   (radius 1, centred on 0,0) and placed with one transform, so the sheet, the grid canvas and the Settings list all share it. */

import { memo, type ReactNode } from "react";
import { ASSET_SYMBOLS, type AssetSymbol } from "../../convex/crm/lib/sitePlanAssetStarter";
import { SYMBOL_INK as INK, SYMBOL_PAPER as PAPER, symbolColor } from "../lib/site-plan-symbol-colors";

export type PlanSymbolProps = {
  /** A symbol name from the item list; an unknown name draws a round shrub. */
  symbol: string;
  /** A palette key (`SYMBOL_COLORS`); an unknown key draws grey. */
  color: string;
  /** The item's spread (its width across), in the caller's units. */
  size: number;
  /** Degrees clockwise. */
  rotation?: number;
  /** The centre, in the caller's units. */
  x: number;
  y: number;
  /** Drawn faded: an item off this page's place, or a plant on the lighting page. */
  faint?: boolean;
};

const FAINT = 0.3;
const r2 = (n: number) => Number(n.toFixed(2));
const pt = (r: number, a: number) => `${r2(r * Math.cos(a))} ${r2(r * Math.sin(a))}`;
const TAU = Math.PI * 2;

/** A leafy outline: `n` bulges around a circle of radius `r`, each bulging out by `depth`. */
function scallop(r: number, n: number, depth: number, turn = 0): string {
  let d = `M${pt(r, turn)}`;
  for (let i = 0; i < n; i++) {
    const a = turn + (i * TAU) / n;
    const b = turn + ((i + 1) * TAU) / n;
    d += ` Q${pt(r * (1 + depth) / Math.cos(Math.PI / n), (a + b) / 2)} ${pt(r, b)}`;
  }
  return `${d} Z`;
}

/** A star of `n` points between radius `outer` and `inner`. */
function star(n: number, outer: number, inner: number, turn = -Math.PI / 2): string {
  const ps: string[] = [];
  for (let i = 0; i < n * 2; i++) ps.push(pt(i % 2 ? inner : outer, turn + (i * Math.PI) / n));
  return `M${ps.join(" L")} Z`;
}

/** `n` spokes from radius `from` to `to`. */
function spokes(n: number, from: number, to: number, turn = 0): string {
  let d = "";
  for (let i = 0; i < n; i++) { const a = turn + (i * TAU) / n; d += `M${pt(from, a)} L${pt(to, a)} `; }
  return d.trim();
}

/* The fixed geometry, worked out once. */
const ROUND = { edge: scallop(0.9, 11, 0.1), heart: scallop(0.48, 7, 0.14, 0.3), veins: spokes(7, 0.12, 0.62, 0.3) };
const SPIKY = { outer: star(14, 1, 0.2), inner: star(14, 0.72, 0.16, -Math.PI / 2 + Math.PI / 14) };
const FLOWER = { edge: scallop(0.88, 10, 0.14), spots: Array.from({ length: 6 }, (_, i) => ({ x: r2(0.52 * Math.cos((i * TAU) / 6 + 0.4)), y: r2(0.52 * Math.sin((i * TAU) / 6 + 0.4)) })) };
const HEDGE = { leaves: Array.from({ length: 10 }, (_, i) => ({ x: r2(0.66 * Math.cos((i * TAU) / 10)), y: r2(0.66 * Math.sin((i * TAU) / 10)) })) };
const VINE = {
  stem: "M-1 0.05 Q-0.75 -0.15 -0.5 0.05 T0 0.05 T0.5 0.05 T1 0.05",
  leaves: [-0.85, -0.6, -0.35, -0.1, 0.15, 0.4, 0.65, 0.9].map((x, i) => ({ x, y: i % 2 ? 0.2 : -0.18, a: i % 2 ? 35 : -35 })),
};
const CANOPY = { edge: scallop(0.94, 16, 0.06), limbs: spokes(6, 0.1, 0.8, 0.25) };
const OLIVE = (() => {
  let limbs = "";
  for (let i = 0; i < 7; i++) {
    const a = (i * TAU) / 7 + 0.2;
    limbs += `M0 0 L${pt(0.5, a)} L${pt(0.88, a - 0.22)} M${pt(0.5, a)} L${pt(0.88, a + 0.22)} M${pt(0.3, a)} L${pt(0.6, a + 0.42)} `;
  }
  return { edge: scallop(0.92, 20, 0.07), limbs: limbs.trim() };
})();
const FAN = (() => {
  let d = "";
  for (let i = 0; i < 9; i++) {
    const a = (i * TAU) / 9;
    d += `M0 0 L${pt(0.95, a - 0.2)} Q${pt(1.12, a)} ${pt(0.95, a + 0.2)} Z `;
  }
  return { fronds: d.trim(), ribs: spokes(9, 0.15, 0.95) };
})();
const STAR_PALM = { fronds: star(16, 1, 0.38), ribs: spokes(16, 0.1, 0.95, -Math.PI / 2) };
const BOULDER = "M-0.85 -0.2 L-0.55 -0.75 L0.1 -0.88 L0.72 -0.55 L0.9 0.1 L0.6 0.72 L-0.1 0.86 L-0.72 0.5 Z";

const DRAW: Record<AssetSymbol, (c: string) => ReactNode> = {
  round: (c) => (<>
    <path d={ROUND.edge} fill={c} stroke={INK} strokeWidth={0.05} strokeLinejoin="round" />
    <path d={ROUND.heart} fill={PAPER} fillOpacity={0.18} />
    <path d={ROUND.veins} stroke={INK} strokeOpacity={0.4} strokeWidth={0.05} strokeLinecap="round" />
  </>),
  spiky: (c) => (<>
    <path d={SPIKY.outer} fill={c} stroke={INK} strokeWidth={0.03} strokeLinejoin="round" />
    <path d={SPIKY.inner} fill={INK} fillOpacity={0.3} />
  </>),
  flowering: (c) => (<>
    <path d={FLOWER.edge} fill={c} stroke={INK} strokeWidth={0.05} strokeLinejoin="round" />
    {FLOWER.spots.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={0.14} fill={PAPER} fillOpacity={0.85} stroke={INK} strokeOpacity={0.5} strokeWidth={0.03} />)}
    <circle r={0.16} fill={INK} fillOpacity={0.35} />
  </>),
  hedge: (c) => (<>
    {HEDGE.leaves.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={0.3} fill={c} stroke={INK} strokeWidth={0.04} />)}
    <circle r={0.48} fill={c} stroke={INK} strokeWidth={0.04} />
    <circle r={0.48} fill={INK} fillOpacity={0.25} />
  </>),
  vine: (c) => (<>
    <path d={VINE.stem} fill="none" stroke={c} strokeWidth={0.08} strokeLinecap="round" />
    {VINE.leaves.map((l, i) => <ellipse key={i} cx={l.x} cy={l.y} rx={0.13} ry={0.07} transform={`rotate(${l.a} ${l.x} ${l.y})`} fill={c} stroke={INK} strokeWidth={0.02} />)}
  </>),
  canopy: (c) => (<>
    <path d={CANOPY.edge} fill={c} fillOpacity={0.3} stroke={c} strokeWidth={0.06} strokeLinejoin="round" />
    <path d={CANOPY.limbs} stroke={c} strokeWidth={0.06} strokeLinecap="round" />
    <circle r={0.12} fill={INK} fillOpacity={0.5} />
  </>),
  olive: (c) => (<>
    <path d={OLIVE.edge} fill={c} fillOpacity={0.12} stroke={c} strokeWidth={0.05} strokeLinejoin="round" />
    <path d={OLIVE.limbs} fill="none" stroke={c} strokeWidth={0.05} strokeLinecap="round" strokeLinejoin="round" />
    <circle r={0.14} fill={INK} fillOpacity={0.45} />
  </>),
  fanPalm: (c) => (<>
    <path d={FAN.fronds} fill={c} stroke={INK} strokeWidth={0.03} strokeLinejoin="round" />
    <path d={FAN.ribs} stroke={INK} strokeOpacity={0.35} strokeWidth={0.025} />
    <circle r={0.12} fill={INK} fillOpacity={0.5} />
  </>),
  starPalm: (c) => (<>
    <path d={STAR_PALM.fronds} fill={c} stroke={INK} strokeWidth={0.025} strokeLinejoin="round" />
    <path d={STAR_PALM.ribs} stroke={INK} strokeOpacity={0.3} strokeWidth={0.02} />
    <circle r={0.1} fill={INK} fillOpacity={0.5} />
  </>),
  // The PDF's path light: a red ring with a bar across it.
  pathLight: (c) => (<>
    <circle r={0.82} fill={PAPER} stroke={c} strokeWidth={0.22} />
    <rect x={-0.48} y={-0.11} width={0.96} height={0.22} fill={c} />
  </>),
  // The PDF's bullet light: a blue chevron, pointing where the light aims.
  bulletLight: (c) => <path d="M-0.8 -0.4 L0 0.45 L0.8 -0.4" fill="none" stroke={c} strokeWidth={0.3} strokeLinecap="round" strokeLinejoin="round" />,
  wellLight: (c) => (<>
    <circle r={0.82} fill={PAPER} stroke={c} strokeWidth={0.18} />
    <circle r={0.34} fill={c} />
  </>),
  // The PDF's transformer: a magenta box with an X and two filled wedges.
  transformer: (c) => (<>
    <rect x={-0.95} y={-0.55} width={1.9} height={1.1} fill={PAPER} stroke={c} strokeWidth={0.12} />
    <path d="M-0.95 -0.55 L0 0 L-0.95 0.55 Z M0.95 -0.55 L0 0 L0.95 0.55 Z" fill={c} />
    <path d="M-0.95 -0.55 L0.95 0.55 M-0.95 0.55 L0.95 -0.55" stroke={c} strokeWidth={0.08} />
  </>),
  fountain: (c) => (<>
    <circle r={0.94} fill={c} fillOpacity={0.25} stroke={c} strokeWidth={0.08} />
    <circle r={0.6} fill="none" stroke={c} strokeWidth={0.06} />
    <circle r={0.22} fill={c} />
  </>),
  boulder: (c) => (<>
    <path d={BOULDER} fill={c} stroke={INK} strokeWidth={0.06} strokeLinejoin="round" />
    <path d="M-0.45 -0.35 L0.15 -0.55 M-0.2 0.3 L0.4 0.1" stroke={PAPER} strokeOpacity={0.5} strokeWidth={0.06} strokeLinecap="round" />
  </>),
};

const isSymbol = (s: string): s is AssetSymbol => (ASSET_SYMBOLS as readonly string[]).includes(s);

/** One placed item, centred on (x, y) and `size` across, in the caller's units. */
export const PlanSymbol = memo(function PlanSymbol({ symbol, color, size, rotation = 0, x, y, faint = false }: PlanSymbolProps) {
  const name = isSymbol(symbol) ? symbol : "round";
  return (
    <g
      className={faint ? "psym faint" : "psym"}
      data-symbol={name}
      transform={`translate(${r2(x)} ${r2(y)}) rotate(${r2(rotation)}) scale(${Number((size / 2).toPrecision(4))})`}
      opacity={faint ? FAINT : undefined}
    >
      {DRAW[name](symbolColor(color))}
    </g>
  );
});

/** A symbol on its own, `px` square, for a schedule row or a list. */
export function SymbolIcon({ symbol, color, px = 28, className }: { symbol: string; color: string; px?: number; className?: string }) {
  return (
    <svg className={className} width={px} height={px} viewBox="-1.1 -1.1 2.2 2.2" aria-hidden="true">
      <PlanSymbol symbol={symbol} color={color} size={2} x={0} y={0} />
    </svg>
  );
}

/** The property's entrance (D-240), drawn in the map's own pixels at (x, y) on the wall: a door across the wall and an arrow coming in from
 *  outside, pointing `angle` degrees (into the house), with "Entrance" beyond its tail, on the street side. `k` is one screen pixel in the map's units. On the
 *  Plan it can be dragged along the outline (`data-entrance`). */
export function EntranceMark({ x, y, angle, k, on = false, label = "Entrance" }: { x: number; y: number; angle: number; k: number; on?: boolean; label?: string }) {
  const t = (angle * Math.PI) / 180;
  const dx = Math.cos(t), dy = Math.sin(t);
  const tail = { x: x - dx * 30 * k, y: y - dy * 30 * k };
  const tip = { x: x - dx * 5 * k, y: y - dy * 5 * k };
  const head = (side: number) => ({ x: tip.x - dx * 7 * k + -dy * side * 5 * k, y: tip.y - dy * 7 * k + dx * side * 5 * k });
  const h1 = head(1), h2 = head(-1);
  const door = (side: number) => ({ x: x + -dy * side * 7 * k, y: y + dx * side * 7 * k });
  const d1 = door(1), d2 = door(-1);
  // Beyond the arrow's tail, on the street side, outside the property, where the areas' own labels are not.
  const text = { x: x - dx * 44 * k, y: y - dy * 44 * k };
  return (
    <g className={`spg-entrance${on ? " on" : ""}`} data-entrance="">
      <line className="spg-entrance-hit" x1={tail.x} y1={tail.y} x2={x} y2={y} stroke="transparent" strokeWidth={22 * k} />
      <line className="spg-entrance-door" x1={d1.x} y1={d1.y} x2={d2.x} y2={d2.y} stroke="#032b3a" strokeLinecap="round" strokeWidth={4 * k} />
      <path className="spg-entrance-arrow" d={`M${tail.x} ${tail.y}L${tip.x} ${tip.y}M${h1.x} ${h1.y}L${tip.x} ${tip.y}L${h2.x} ${h2.y}`} fill="none" stroke="#032b3a" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2 * k} />
      <text className="spg-entrance-label" x={text.x} y={text.y} fontSize={12 * k} fontWeight={700} fill="#032b3a" stroke="#fff" strokeWidth={3 * k} paintOrder="stroke" strokeLinejoin="round" textAnchor="middle" dominantBaseline="middle">{label}</text>
    </g>
  );
}
