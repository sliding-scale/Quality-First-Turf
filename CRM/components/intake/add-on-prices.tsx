"use client";

/* Each add-on's extra price per unit, from the business's Products & Services (D-259: Sal asked to see "how much more per UOM"). The
   flows that ask the questions provide it; an add-on no item prices shows no price. */

import { useQuery } from "convex/react";
import { createContext, useContext, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { moneyCents } from "@/lib/format";

const Prices = createContext<Record<string, number | null> | undefined>(undefined);

export function AddOnPricesProvider({ businessId, children }: { businessId: Id<"businesses">; children: ReactNode }) {
  const prices = useQuery(api.crm.addOnPrices.forAddOns, { businessId });
  return <Prices.Provider value={prices}>{children}</Prices.Provider>;
}

/** "+$0.35 / sq ft", or null while loading or when no item prices the add-on. */
export function useAddOnPrice(addOn: string, unit: string): string | null {
  const prices = useContext(Prices);
  const cents = prices?.[addOn];
  if (cents === null || cents === undefined) return null;
  return `+${moneyCents(cents)} / ${unit}`;
}
