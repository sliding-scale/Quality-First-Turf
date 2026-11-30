# Suppliers (D-139) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace typed supplier names with a supplier list per business, a preference list per material, and orders that suggest, switch and warn.

**Architecture:** Pure rules in `convex/crm/lib/suppliers.ts`; a new `suppliers` table written only by `convex/crm/suppliers.ts`. Materials hold an ordered `suppliers` array; takeoff lines and orders gain an optional `supplierId` beside the existing `supplier` text, which stays as the name written at the time. Every place that read `material.supplier` now asks `termsFor`.

**Tech Stack:** Convex, Next.js 16, React 19, plain CSS, Vitest with convex-test.

**Spec:** `CRM/docs/superpowers/specs/2026-11-27-suppliers-design.md`

## Global Constraints

- Read `convex/_generated/ai/guidelines.md` before Convex code, and the Next guide in `node_modules/next/dist/docs/` before Next code.
- Schema changes additive only. No forms table, function, route or cron is touched. CRM backend in `convex/crm/`. File names under `convex/`: letters, digits, underscores, periods only.
- Dev deployment only. Never `convex deploy`, never `--prod`.
- **Do not commit or push** unless the user asks. Each task ends with its tests passing instead of a commit.
- Every function starts with `requireModule`/`requireProject` on `pipelinePreplanning`: view to read, `edit` to add and change, `full` to delete. Supplier prices and minimum orders are null for someone without the `prices` module, and their saves keep the stored values.
- No distance, ZIP or maps logic. Warnings never block. No bulk "set supplier". No Export change.
- Limits: lead time whole days 0 to 365; money integer cents 0 to `100_000_000_00`; name required, 100 characters; up to 20 suppliers on a material.
- UI: D-034 skeletons and `loading.tsx`, D-035 hover, fixed `<colgroup>`, red on submit, D-037 motion, D-038 input filtering, D-117 tokens, `.sc-switch` for Active.
- Tests run from `CRM/`: `npx vitest run tests/<file>`. After adding a Convex module run `npx convex dev --once` from the repo root so `api.d.ts` is regenerated.

## Review Focus

1. Every supplier on a material is switched off: lines and orders get no supplier and nothing fails; an order already naming a switched-off supplier can still be saved (Tasks 1, 5).
2. A person without price access saves a material, a supplier, or switches an order: stored prices and minimums survive and are never returned (Tasks 2, 3, 5).
3. A supplier id from another business is passed to any save: refused (Tasks 2 to 5).
4. A renamed supplier: past lines and orders keep the old text, lines before and after the rename still make one order under the current name (Task 5).
5. A save that omits `supplierId` while the name is unchanged keeps the link and the prices (Tasks 4, 5).

---

### Task 1: Supplier rules

**Files:**
- Create: `convex/crm/lib/suppliers.ts` (pure TypeScript, no Convex or React imports)
- Test: `CRM/tests/suppliers.test.ts`

**Interfaces (produces):**

```ts
export const ORDER_METHODS = ["phone", "email", "portal", "inPerson"] as const;
export type OrderMethod = (typeof ORDER_METHODS)[number];
export const ORDER_METHOD_LABEL: Record<OrderMethod, string>; // Phone, Email, Portal, In person
export const MAX_MATERIAL_SUPPLIERS = 20;
export type SupplierRow = { supplierId: string; costCents?: number; leadTimeDays?: number; oftenOut?: boolean };
export type SupplierFacts = { name: string; active: boolean; leadTimeDays?: number };
export type MaterialFacts = { supplier: string; costCents?: number; leadTimeDays?: number; suppliers?: SupplierRow[] };
export type Terms = { supplierId: string | null; supplier: string; costCents: number | undefined; leadTimeDays: number | undefined; oftenOut: boolean };
export function suggestedRow(rows: SupplierRow[], known: Map<string, SupplierFacts>): SupplierRow | undefined;
/** `supplierId` omitted: the suggestion. Given: that supplier, listed on the material or not. */
export function termsFor(m: MaterialFacts, known: Map<string, SupplierFacts>, supplierId?: string): Terms;
export type Minimum = { state: "under"; minCents: number; totalCents: number; shortCents: number } | { state: "unpriced"; minCents: number };
export function minimumCheck(minCents: number | undefined, lines: { qty: number; unitCostCents?: number }[]): Minimum | null;
/** `today` plus the longest known lead time, in days; undefined when none is known. */
export function expectedFrom(today: number, leadDays: (number | undefined)[]): number | undefined;
```

`termsFor` rules: no list → typed `supplier`, id null, material's cost and lead. List with no active supplier → `supplier: ""`, id null, material's cost and lead. Cost: row's, else material's. Lead: row's, else supplier's, else material's. `minimumCheck`: null when no minimum (undefined or 0) or the priced lines already reach it; else "unpriced" if any line has no price; else "under". Line totals round per line (`Math.round(qty * unitCostCents)`).

- [ ] **Step 1: Write the failing tests**

```ts
const known = new Map<string, SupplierFacts>([["a", { name: "Sunburst", active: false }], ["b", { name: "Southeast", active: true, leadTimeDays: 4 }], ["c", { name: "Ontario", active: true }]]);
const m = { supplier: "typed", costCents: 1000, leadTimeDays: 9, suppliers: [{ supplierId: "a" }, { supplierId: "b", costCents: 1200 }, { supplierId: "c", leadTimeDays: 2, oftenOut: true }] };

it("suggests the first active supplier with its price and lead time", () =>
  expect(termsFor(m, known)).toEqual({ supplierId: "b", supplier: "Southeast", costCents: 1200, leadTimeDays: 4, oftenOut: false }));
it("takes the row's lead time first and the material's price when the row has none", () =>
  expect(termsFor(m, known, "c")).toEqual({ supplierId: "c", supplier: "Ontario", costCents: 1000, leadTimeDays: 2, oftenOut: true }));
it("gives a supplier that is not listed the material's price", () =>
  expect(termsFor({ ...m, suppliers: [] }, known, "b")).toMatchObject({ supplier: "Southeast", costCents: 1000, leadTimeDays: 4 }));
it("keeps the typed name for a material with no list", () =>
  expect(termsFor({ supplier: "TurfCo" }, known)).toMatchObject({ supplierId: null, supplier: "TurfCo" }));
it("has no supplier when every listed one is off", () =>
  expect(termsFor({ ...m, suppliers: [{ supplierId: "a" }] }, known)).toMatchObject({ supplierId: null, supplier: "", costCents: 1000, leadTimeDays: 9 }));
it("warns about a minimum", () => {
  expect(minimumCheck(25000, [{ qty: 2, unitCostCents: 7000 }])).toEqual({ state: "under", minCents: 25000, totalCents: 14000, shortCents: 11000 });
  expect(minimumCheck(25000, [{ qty: 2 }])).toEqual({ state: "unpriced", minCents: 25000 });
  expect(minimumCheck(100, [{ qty: 1, unitCostCents: 100 }, { qty: 1 }])).toBeNull();
  expect(minimumCheck(undefined, [{ qty: 1 }])).toBeNull();
});
it("adds the longest lead time", () => {
  expect(expectedFrom(Date.UTC(2026, 11, 1), [2, undefined, 7])).toBe(Date.UTC(2026, 11, 8));
  expect(expectedFrom(Date.UTC(2026, 11, 1), [undefined])).toBeUndefined();
});
```

- [ ] **Step 2:** `npx vitest run tests/suppliers.test.ts` — FAIL, module not found.
- [ ] **Step 3:** Implement the interfaces above.
- [ ] **Step 4:** Run again — PASS.

---

### Task 2: Suppliers table and API

**Files:**
- Modify: `convex/schema.ts` (new `suppliers` table; `materials.suppliers`; `supplierId` on `takeoffLines` and `purchaseOrders` with index `by_supplier`; `leadTimeDays` on each `purchaseOrders.lines` item)
- Create: `convex/crm/suppliers.ts`, `convex/crm/lib/supplierData.ts`
- Test: `CRM/tests/suppliersApi.test.ts`

**Interfaces:**
- Schema `suppliers`: `businessId, name, nameKey, contactName, phone, email, website, address, supplies, orderMethod?, portalUrl, minOrderCents?, leadTimeDays?, notes, active, createdAt, updatedAt`; index `by_business_and_nameKey`.
- `materials.suppliers`: `v.optional(v.array(v.object({ supplierId: v.id("suppliers"), costCents: v.optional(v.number()), leadTimeDays: v.optional(v.number()), oftenOut: v.optional(v.boolean()) })))`.
- `supplierData.ts`: `suppliersMap(ctx: QueryCtx, businessId): Promise<Map<string, Doc<"suppliers">>>` and `ownSupplier(ctx, businessId, id): Promise<Doc<"suppliers">>` (throws "That supplier no longer exists.").
- `suppliers.list({ businessId, search, page })` → `{ rows, total, pageSize: 25, anyAtAll }`, rows sorted by name with every field, `id`, `minOrderCents: number | null`; search covers name, contact, supplies, address.
- `suppliers.save({ id?, businessId, name, contactName, phone, email, website, address, supplies, orderMethod?, portalUrl, minOrderCents?, leadTimeDays?, notes, active, now })` → id. Uses `nameKeyOf`, `formatPhone`, `isValidEmail` (empty phone and email allowed; a phone must have 10 digits).
- `suppliers.remove({ id })`: refused when on any material list, takeoff line or order.

- [ ] **Step 1: Write the failing tests** (use `seeded()` from `pipelineSeed`)
  - "office adds a supplier, pm sees it, sales cannot add": sales `save` rejects `/can view/`; installer `list` rejects.
  - "names are unique ignoring case and spaces": second `"  sunburst   BUILDING "` rejects `/already exists/`.
  - "checks phone, email, lead time and minimum": `phone: "951"` rejects `/10 digits/`; `email: "x"` rejects `/email/`; `leadTimeDays: 400` and `minOrderCents: -1` reject.
  - "hides the minimum without price access and keeps it on save": blind PM (as in `purchaseOrders.test.ts` `blindPm`) sees `minOrderCents: null`; after their save the pm still reads `25000`.
  - "refuses another business's supplier": saving with `businessId: w.other` and a `qft` id rejects `/no longer exists/` (as admin).
  - "deletes only an unused supplier": used on a material list, then on a takeoff line, then on an order → each rejects `/switch it off/`; unused deletes; office (edit, not full) is refused.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement. The in-use message: "This supplier is used on materials, takeoffs or orders, so switch it off instead."
- [ ] **Step 4:** `npx convex dev --once` (root), run both supplier test files — PASS.

---

### Task 3: A material's supplier list

**Files:**
- Modify: `convex/crm/materials.ts`, `convex/crm/stock.ts:34`, `convex/crm/purchaseOrders.ts:184` (material names only), `convex/crm/suppliers.ts`
- Test: `CRM/tests/suppliersApi.test.ts`

**Interfaces:**
- Consumes: `termsFor`, `suppliersMap`, `ownSupplier`.
- `materials.save` gains `suppliers: v.optional(...)`. Omitted → stored list kept. Given → replaces it; empty clears it. A non-empty list sets `supplier: ""`. Duplicate id, more than 20, foreign id, bad cost or lead → rejected. Without price access each row's cost is taken from the stored row with the same supplier.
- `materials.list` rows: `supplier` = suggested name or typed text; `suppliers: { supplierId, name, active, costCents: number | null, leadTimeDays: number | null, oftenOut: boolean }[]`; `typed: string` (stored text). Search matches the shown name.
- `materials.options`, `stock.list`, `purchaseOrders.all` materials: `supplier` = shown name; the last two also keep working with no list. `purchaseOrders.all` materials add `supplierId: string | null`.
- New query `suppliers.choices({ businessId, materialIds })` → `{ id, name, listed: boolean, carriesAll: boolean, costCents: number | null, leadTimeDays: number | null, orderMethod: OrderMethod | null, phone, email, portalUrl }[]`, active suppliers only. `listed`: on any given material. `carriesAll`: on every one (false for an empty list of materials). `costCents` and `leadTimeDays`: `termsFor` for the single material, null when several or none are given. Order: carriesAll, then position on the first material's list, then listed, then name.

- [ ] **Step 1: Failing tests**
  - "a material shows its first active supplier": list `[off, second]` → row `supplier` is the second's name; `stock.list` item the same.
  - "saving without a list keeps it; an empty list clears it".
  - "a blind save keeps row prices" (blind PM sends rows without costs; pm still reads them).
  - "refuses a duplicate or foreign supplier".
  - "choices put carriers of everything first": materials X `[a, b]`, Y `[b]` → ids start `b`, then `a`; `b.carriesAll === true`, `a.carriesAll === false`.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, plus `tests/takeoffApi.test.ts tests/stock.test.ts tests/materialKitsApi.test.ts` — PASS.

---

### Task 4: Takeoff lines

**Files:**
- Modify: `convex/crm/takeoff.ts` (`snapshot`, `addLine`, `addKit`, `updateLine`, `refreshLine`, `get`), `convex/crm/lib/takeoffFill.ts:~100`
- Test: `CRM/tests/suppliersApi.test.ts`

**Interfaces:**
- Move `snapshot` to `convex/crm/lib/supplierData.ts` as `materialSnapshot(m: Doc<"materials">, known)`, used by all four ways of adding or refreshing a line; `unitCostCents`, `supplier`, `leadTimeDays`, `supplierId` come from `termsFor`.
- `updateLine` gains `supplierId: v.optional(v.union(v.id("suppliers"), v.null()))`. An id: store it and the supplier's current name. `null`: typed name from `supplier`. Omitted: keep the stored id if `supplier` equals the stored text, else drop it. A switched-off supplier is refused unless it is already the line's.
- `get` lines add `supplierId`.

- [ ] **Step 1: Failing tests**
  - "adding a line, a kit, a refresh and the quote fill all take the suggested supplier, price and lead time".
  - "choosing another supplier stores its name; an omitted id with the same name keeps the link".
  - "refuses a switched-off or foreign supplier".
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS, including `tests/takeoffApi.test.ts`.

---

### Task 5: Orders

**Files:**
- Modify: `convex/crm/purchaseOrders.ts`
- Test: `CRM/tests/suppliersApi.test.ts`

**Interfaces:**
- `createFromTakeoff`: group key `l.supplierId ?? nameKeyOf(l.supplier)`; the order's name is the supplier's current name when linked; order lines carry `leadTimeDays`.
- `save` gains `supplierId` (same three meanings as Task 4). When the order is a draft and the supplier changes (different id, or different typed name), each line with a material takes `unitCostCents` and `leadTimeDays` from `termsFor(material, known, newId)`; a typed or empty name uses `termsFor({ ...material, suppliers: undefined }, known)`. Not a draft: prices untouched. Changing to a switched-off supplier is refused.
- `setStatus` gains `today: v.optional(v.number())` (UTC midnight). Placing with no `expectedDate`: set `expectedFrom(today, line lead days)`.
- `create` gains `supplierId`; with it, line costs and lead come from `termsFor(m, known, supplierId)`. Without a date and `state: "ordered"`, the expected date is filled the same way from a new `today` arg.
- Order view adds `supplierId`, `minimum: Minimum | null` (drafts only, null without price access) and `lines[].oftenOut` (drafts only, from the material's row for the order's supplier).

- [ ] **Step 1: Failing tests**
  - "groups linked lines into one order under the current name after a rename" (two lines, one stored with the old text).
  - "switching a draft takes the new supplier's prices and lead times; an unlisted line takes the material's".
  - "switching an ordered order changes only the name".
  - "a save without supplierId and the same name keeps the link and prices".
  - "an order naming a switched-off supplier still saves; switching to one is refused".
  - "placing fills the expected date from the longest lead, keeps a typed date, and leaves it empty with no lead".
  - "a draft warns about the minimum and often-out lines; a blind person gets no minimum; an ordered order has neither".
  - "Add order prices by the chosen supplier".
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS, including `tests/purchaseOrders.test.ts tests/stock.test.ts tests/crewScheduling.test.ts`.

---

### Task 6: The Bigin starting list

**Files:**
- Create: `convex/crm/lib/supplierStarter.ts` (`STARTER_SUPPLIERS`: the nine rows of the spec's table, exact values)
- Modify: `convex/crm/suppliers.ts`
- Test: `CRM/tests/suppliersApi.test.ts`

**Interfaces:** `suppliers.loadStarter({ businessId, now })` → `{ added, kept, linked }`; level `full`. Adds names not present (by `nameKeyOf`), `active: true`, order method, minimum and lead empty. Then links by exact `nameKeyOf` match: a material with no list and a matching typed `supplier` gets `suppliers: [{ supplierId }]` and `supplier: ""`; takeoff lines and orders of the business without `supplierId` get it, their text unchanged.

- [ ] **Step 1: Failing tests:** first load `{ added: 9, kept: 0 }`, second `{ added: 0, kept: 9, linked: 0 }`; an existing "ontario  building materials" is kept and not edited; typed `"EWING IRRIGATION"` on a material, line and order is linked; `"Home Depot"` is not; office is refused; the other business's records are untouched.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.

---

### Task 7: Settings > Suppliers

**Files:**
- Create: `CRM/app/(app)/settings/suppliers/page.tsx`, `loading.tsx`, `CRM/components/suppliers-page.tsx`
- Modify: `CRM/components/settings-nav.tsx` (link before Materials, same permission), `CRM/components/skeletons.tsx` (`SuppliersSkeleton`)

Build it like `materials-page.tsx`: search, 25 per page, `useKept`. Columns with colgroup: Name 24%, Supplies (rest), Phone 140px, How to order 120px, Lead time 100px, Minimum 110px (only with prices), Active 90px; `single` rows with `title`. Pop-up fields in the spec's order; Phone through `formatPhone`, email through `cleanEmail`; Portal link shows only for Portal; Active is `.sc-switch`; Delete confirms in the footer ("Yes, delete") and shows the backend's refusal. Empty list: "No suppliers yet." with **Load the suppliers from Bigin** (level full) and **Add Supplier** (edit); the toast reports added and linked counts.

- [ ] **Step 1:** Build the files.
- [ ] **Step 2:** `npm run typecheck` and `npm run lint` in `CRM/` — no new errors.

---

### Task 8: Supplier list on the material form

**Files:**
- Create: `CRM/components/material-suppliers.tsx` (`MaterialSuppliers({ businessId, value, onChange, canCost, unit, tried })`, where a row is `{ supplierId: string; cost: string; lead: string; oftenOut: boolean }`)
- Modify: `CRM/components/materials-page.tsx` (replace the Supplier input at line 178)

Rows numbered in preference order with up, down and remove buttons, price per unit (hidden without prices), lead time (digits only), **Often runs out** checkbox; an "Add a supplier" select of active suppliers not yet listed; a switched-off one shows "(off)". With no rows and typed text: "<text> is not on the supplier list." A bad price turns red on submit. The form always sends `suppliers`.

- [ ] **Step 1:** Build. **Step 2:** typecheck and lint.

---

### Task 9: Pickers on takeoff and orders

**Files:**
- Create: `CRM/components/supplier-picker.tsx`
- Modify: `CRM/components/takeoff-tab.tsx` (`LineDialog`), `CRM/components/purchase-orders.tsx` (`OrderCard`), `CRM/components/stock-dialogs.tsx` (`OrderDialog`, replacing the datalist), `CRM/app/stock.css` or the order styles for the warnings

**Interfaces:** `SupplierPicker({ id, businessId, materialIds, supplierId, name, disabled, onPick })` with `onPick({ supplierId: string | null, name: string, choice?: Choice })`. A select fed by `suppliers.choices`: carriers of everything first (group "Carries everything here"; for one material "Carries this material"), then "Other suppliers", then **No supplier** and **Someone else…**, which reveals a text input (100 characters). A current switched-off or typed supplier stays selectable as itself.

- Takeoff line: picking fills the lead and cost fields from the choice; saving sends `supplierId`.
- Order card: sends `supplierId`; shows under it the order method with `tel:`, `mailto:` or the portal link (new tab); the minimum text, exactly "Total $140.00 · $110.00 under their $250.00 minimum" or "Add prices to check their $250.00 minimum" (`moneyCents`); "Often runs out" beside marked lines. **Place order** passes `today: dayFromKey(todayKey(clock()))`. The card's `key` includes `supplierId` so it remounts after a switch.
- Add order: when a material is chosen and the supplier is empty, pick that material's `supplierId` from `data.materials`; never replace a chosen one. Sends `supplierId` and `today`.

- [ ] **Step 1:** Build. **Step 2:** typecheck and lint.

---

### Task 10: Verify and document

**Files:** `CRM/docs/architecture.md`, `convex/README.md`, `CRM/docs/decisions.md` (D-139: built, what was and was not checked), `CRM/docs/phases.md`, `CRM/CLAUDE.md` (supplier item under "Waiting on the user": list loaded from Bigin; still unknown are order method, minimum, lead time, SiteOne)

- [ ] **Step 1:** `npm test` in `CRM/`: only failures that also happen on a clean `git stash` of this work are allowed; list them.
- [ ] **Step 2:** `npx tsc --noEmit` and `npm run build` in `forms/` and `CRM/` — pass.
- [ ] **Step 3:** In the browser on dev: load the list, give a material two suppliers, add it to a takeoff, make orders, switch the draft, check the warning and links, place it, check the expected date; hover, skeleton and 700px width on the new screen. Use throwaway records and remove them.
- [ ] **Step 4:** Update the docs. Remind the user: run `npx convex deploy` so production gets the change.
