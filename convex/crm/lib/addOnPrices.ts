/* Which Products & Services item prices an add-on (D-259: New Request shows each add-on's extra price per unit). The price list names
   them "97.01 RP - Add Ons - #16 / #20 Silica Sand Installed" while the form says "Additional #16 / #20 Silica Sand", so an item prices an
   add-on when it is named exactly like it, or when it is an "Add Ons" item holding every word of the add-on's name (leaving out
   "Additional", and reading "Aluminium" as "Aluminum"). Among several, an exact name wins, then an item offered on quotes, then the shortest
   name. Pure, so the query and the tests share it. */

export type PricedItem = { name: string; unitPriceCents: number; available: boolean };

const SPELLING: Record<string, string> = { aluminium: "aluminum" };
const SKIP = new Set(["additional"]);

/** Lower case, letters and digits only, so "#16 / #20" and "16/20" read alike. */
export const addOnKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (s: string) => addOnKey(s).split(" ").filter(Boolean).map((w) => SPELLING[w] ?? w);

export function priceForAddOn<T extends PricedItem>(addOn: string, items: T[]): T | null {
  const key = addOnKey(addOn);
  const wanted = words(addOn).filter((w) => !SKIP.has(w));
  if (!key || wanted.length === 0) return null;
  const exact = (i: T) => addOnKey(i.name) === key;
  const holds = (i: T) => {
    const name = ` ${words(i.name).join(" ")} `;
    return / add ?ons? /.test(name) && wanted.every((w) => new Set(words(i.name)).has(w));
  };
  const rank = (i: T) => [exact(i) ? 0 : 1, i.available ? 0 : 1, i.name.length] as const;
  return [...items.filter((i) => exact(i) || holds(i))].sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  })[0] ?? null;
}
