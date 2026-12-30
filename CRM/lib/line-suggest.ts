/* The Name box's price-list suggestions on a request's or a quote's lines (D-259 item 1). The server finds the matches (its search index, or
   every word for the shared list); this only orders them the way a person reads them and steers the highlighted option. Pure TypeScript. */

export type Suggestion = { name: string; unit: string; priceCents: number | null; description: string; /** "" when the list has no types. */ productType?: string };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Names that start with the text first, then names holding every word, then the rest (matched on the description), each group in the list's
 *  own order. Nothing once the box holds exactly one item's name, so a picked line does not reopen the list. */
export function rankSuggestions<T extends Suggestion>(items: readonly T[], typed: string): T[] {
  const text = norm(typed);
  if (!text) return [...items];
  if (items.some((i) => norm(i.name) === text)) return [];
  const terms = text.split(" ");
  const rank = (i: T) => {
    const name = norm(i.name);
    if (name.startsWith(text)) return 0;
    return terms.every((t) => name.includes(t)) ? 1 : 2;
  };
  return items.map((item, at) => ({ item, at, r: rank(item) })).sort((a, b) => a.r - b.r || a.at - b.at).map((x) => x.item);
}

/** The highlighted option after a key: the arrows wrap, Home and End jump; -1 means none. */
export function moveActive(active: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return active < 0 || active >= count - 1 ? 0 : active + 1;
  if (key === "ArrowUp") return active <= 0 ? count - 1 : active - 1;
  return active;
}

/** How a suggestion's price reads under its name. */
export function suggestionPrice(r: Suggestion, money: (dollars: number) => string): string {
  if (r.priceCents === null) return "No price in the list";
  return r.unit === "each" ? money(r.priceCents / 100) : `${money(r.priceCents / 100)} per ${r.unit}`;
}

/** The ranked items under their product types (D-260): each type's items together, the types in the order their best match comes, with the
 *  type to show above the first item of each. One type, or none, gives no headings. */
export function groupByType<T extends Suggestion>(items: readonly T[]): { item: T; heading: string | null }[] {
  const order: string[] = [];
  const byType = new Map<string, T[]>();
  for (const item of items) {
    const t = item.productType ?? "";
    if (!byType.has(t)) { byType.set(t, []); order.push(t); }
    byType.get(t)!.push(item);
  }
  const headed = order.length > 1;
  return order.flatMap((t) => byType.get(t)!.map((item, i) => ({ item, heading: headed && i === 0 && t ? t : null })));
}
