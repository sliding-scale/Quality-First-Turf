"use client";

/* Choosing who to buy from (D-139), on a takeoff line and on an order: the suppliers that carry the materials first, then the others, then no
   supplier or a name typed for a one-off purchase. A switched-off supplier stays on what already names it but is not offered. */

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ELSE, offOption, pickFor, type Held } from "@/lib/supplier-pick";

export type Choice = FunctionReturnType<typeof api.crm.suppliers.choices>[number];
export type Picked = Held & { choice?: Choice };

export function useSupplierChoices(businessId: Id<"businesses"> | undefined, materialIds: Id<"materials">[]) {
  return useQuery(api.crm.suppliers.choices, businessId ? { businessId, materialIds } : "skip");
}

export function SupplierPicker({ id, choices, several, supplierId, name, disabled, onPick }: {
  id: string; choices: Choice[] | undefined; /** More than one material is being bought. */ several: boolean;
  supplierId: Id<"suppliers"> | null; name: string; disabled?: boolean; onPick: (pick: Picked) => void;
}) {
  const [typing, setTyping] = useState(false);
  // What the record had when the box opened, and the last name typed: both can be picked again.
  const [first] = useState<Held>({ supplierId, name });
  const [lastTyped, setLastTyped] = useState(supplierId === null ? name : "");
  const known = supplierId !== null && (choices ?? []).some((c) => c.id === supplierId);
  const typed = supplierId === null && (typing || name !== "");
  const off = choices ? offOption(first, choices) : null;
  const carriers = (choices ?? []).filter((c) => c.carriesAll);
  const others = (choices ?? []).filter((c) => !c.carriesAll);
  const options = (list: Choice[]) => list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>);

  return (
    <div className="sup-pick">
      <select
        id={id} disabled={disabled} value={supplierId ?? (typed ? ELSE : "")}
        onChange={(e) => {
          const v = e.target.value;
          const remembered = supplierId === null && name ? name : lastTyped;
          setLastTyped(remembered);
          setTyping(v === ELSE);
          onPick(pickFor(v, choices ?? [], first, remembered));
        }}
      >
        <option value="">No supplier</option>
        {supplierId !== null && !known && <option value={supplierId}>{name}{choices ? " (off)" : ""}</option>}
        {off && off.supplierId !== supplierId && <option value={off.supplierId!}>{off.name} (off)</option>}
        {carriers.length > 0 && <optgroup label={several ? "Carries everything here" : "Carries this material"}>{options(carriers)}</optgroup>}
        {others.length > 0 && (carriers.length > 0 ? <optgroup label="Other suppliers">{options(others)}</optgroup> : options(others))}
        <option value={ELSE}>Someone else…</option>
      </select>
      {typed && <input aria-label="Supplier name" maxLength={100} disabled={disabled} placeholder="Who it is bought from" value={name} onChange={(e) => { setTyping(true); onPick({ supplierId: null, name: e.target.value }); }} />}
    </div>
  );
}

/** How to place an order with the chosen supplier. */
export function HowToOrder({ choice }: { choice: Choice | undefined }) {
  if (!choice?.orderMethod) return null;
  const web = /^https?:\/\//i.test(choice.portalUrl) ? choice.portalUrl : choice.portalUrl ? `https://${choice.portalUrl}` : "";
  return (
    <p className="sup-how muted">
      {choice.orderMethod === "phone" && <>Order by phone{choice.phone && <>: <a href={`tel:${choice.phone.replace(/\D/g, "")}`}>{choice.phone}</a></>}</>}
      {choice.orderMethod === "email" && <>Order by email{choice.email && <>: <a href={`mailto:${choice.email}`}>{choice.email}</a></>}</>}
      {choice.orderMethod === "portal" && <>Order through their portal{web && <>: <a href={web} target="_blank" rel="noopener noreferrer">{choice.portalUrl}</a></>}</>}
      {choice.orderMethod === "inPerson" && "Order in person"}
    </p>
  );
}
