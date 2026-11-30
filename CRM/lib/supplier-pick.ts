/* What choosing in a supplier box means (D-139). Pure, used by components/supplier-picker.tsx. */

import type { Id } from "../../convex/_generated/dataModel";

/** The value of the "Someone else…" option. */
export const ELSE = "__else";

export type Held = { supplierId: Id<"suppliers"> | null; name: string };

/** The record's first supplier when it is not offered any more (switched off), so it can still be chosen again. */
export function offOption(first: Held, choices: { id: string }[]): Held | null {
  return first.supplierId !== null && !choices.some((c) => c.id === first.supplierId) ? first : null;
}

/** `first`: what the record had when the box opened. `typed`: the last name typed in it, which "Someone else…" brings back. */
export function pickFor<C extends { id: Id<"suppliers">; name: string }>(value: string, choices: C[], first: Held, typed: string): Held & { choice?: C } {
  const choice = choices.find((c) => c.id === value);
  if (choice) return { supplierId: choice.id, name: choice.name, choice };
  if (value === ELSE) return { supplierId: null, name: typed };
  if (value && value === first.supplierId) return { supplierId: first.supplierId, name: first.name };
  return { supplierId: null, name: "" };
}
