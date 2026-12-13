# Site plan grid canvas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Site plan tab's map Sketch with a grid canvas of the property in feet, where counted items are placed with snapping and nudging, keep the old Sketch as a fallback, and have the plan sheet draw and count the items.

**Architecture:** Plans stay stored in lat/lng; the grid canvas converts to feet around a local origin with pure helpers. Placed items are an extra optional field on `sitePlans` that only the grid sends, so the old Sketch's save keeps them. Items come from a per-business list (`sitePlanAssets`); one SVG symbol set draws them on the canvas, the old Sketch (faint) and the sheet.

**Tech Stack:** Next.js 16 / React 19, our own SVG, Convex, vitest + convex-test.

**Spec:** `CRM/docs/superpowers/specs/2026-12-11-site-plan-grid-canvas-design.md` (D-220). Builds on `2026-12-09-site-plan-sheet-design.md` (D-218, D-219).

## Global Constraints
- Dev deployment only; push with `npx convex dev --once` from the repo root. Never `npx convex deploy`.
- Additive schema only, CRM tables only. File names under `convex/` have no hyphens.
- Every new CRM function starts with `requireModule` / `requireProject` / `requireAdmin` (CRM/CLAUDE.md).
- No new npm packages (approach 1, D-220).
- Stored coordinates stay `{lat, lng}`. The grid's view (zoom, pan, rotation) is kept in the browser, never on the plan; `sitePlan.save`'s `zoom` stays one of 18–21.
- The sheet never prints a drawn size: AREA labels come from the visit worksheet (D-173, D-218). Drawn lengths/areas on the canvas are labelled "≈ drawn".
- Items do not resize: each draws at its list spread; lights, transformers draw at a fixed 1 ft symbol.
- Snap: grid 1 ft (1 in once inches are ≥ 6 screen px apart); corners/edges within 8 screen px win over the grid; Alt/Option skips snapping. Nudge: arrow 1 ft, Shift+arrow 5 ft, Alt/Option+arrow 1 in. Rotation handle snaps to 15° unless Alt/Option.
- Grid lines: 1 ft, 5 ft (stronger), 10 ft (darkest); lines closer than 6 screen px are not drawn.
- Limits: 2,000 items per plan; item list 200 entries per business.
- UI rules (CRM/CLAUDE.md): skeleton + `loading.tsx` for new pages; tokens not hex (symbol colours are a deliberate palette in one file); `<table class="table">` with `<colgroup>`; hover feedback; `ConfirmDelete` for deletes; red-on-submit validation; 44 px touch targets on a phone.
- Record decisions in `CRM/docs/decisions.md` (D-220) as built; tick `CRM/docs/phases.md`.
- Tests: `cd CRM && npx vitest run <files>`; the 27 known failures in `access.test.ts` and `invitations.test.ts` are unrelated.

## Review Focus
1. A plan last saved by the old Sketch, opened in the grid, and saved again: items, house and shapes all survive (and the reverse). → Task 3 test `old sketch save keeps items`.
2. A plan with no lot line (parcel absent) or with nothing drawn: the grid still fits a view and the reference corner falls back to the origin. → Task 1 test `referenceCorner without a lot`.
3. An item deleted from the list while plans use it: refused with the count; an inactive item still draws and counts on old plans. → Task 2 tests.
4. An item standing on the border of two areas, or in overlapping areas: it belongs to the first area in drawing order that contains it, every time. → Task 1 test `itemPlace overlapping areas`.
5. Row tool asked for a count of 1, a spacing larger than the line, or a zero-length line: no items or one item at the start, never NaN positions. → Task 1 tests `rowPositions edge cases`.

---

### Task 1: Feet geometry, snapping, rows and places (pure)

**Files:**
- Create: `convex/crm/lib/sitePlanFeet.ts` (used by the backend and the UI)
- Create: `CRM/lib/site-plan-snap.ts`
- Test: `CRM/tests/sitePlanFeet.test.ts`, `CRM/tests/sitePlanSnap.test.ts`

**Interfaces:**
- Produces (`sitePlanFeet.ts`):
  - `type Ft = { x: number; y: number }` (x east, y south, feet)
  - `toFeet(p: LatLng, origin: LatLng): Ft`, `fromFeet(q: Ft, origin: LatLng): LatLng` (local scale: 1° lat = 364,567.2 ft; 1° lng = that × cos(origin.lat))
  - `planOrigin(plan: { parcel?: {points: LatLng[]} | null; center: LatLng }): LatLng` (lot centroid, else center)
  - `referenceCorner(parcel: LatLng[] | null, origin: LatLng): Ft` (the lot corner with the smallest x + y in feet; `{x:0,y:0}` without a lot)
  - `pointInPolygon(p: Ft, poly: Ft[]): boolean`
  - `itemPlace(item: { at: LatLng; place?: string }, areas: { id: string; location?: string; points: LatLng[]; closed: boolean }[]): string | null` (first closed area in array order that contains the item and has a location → its location, trimmed and space-collapsed; else `item.place ?? null`)
- Produces (`site-plan-snap.ts`):
  - `type Target = { corners: Ft[]; edges: [Ft, Ft][]; centres: Ft[] }`
  - `snapPoint(p: Ft, t: Target, o: { tolerance: number; grid: number; on: boolean }): { at: Ft; guide: { from: Ft; to: Ft } | null }` (tolerance and grid in feet; corner → edge → grid; `centres` give an x or y alignment guide within tolerance)
  - `nudgeStep(key: { shift: boolean; alt: boolean }): number` (1, 5, 1/12)
  - `rowPositions(a: Ft, b: Ft, o: { spacing?: number; count?: number }): Ft[]`
  - `rotateSnap(deg: number, free: boolean): number` (15° steps, result in [0, 360))

- [ ] **Step 1: Write the failing tests**
  - `round trip within 0.01 ft`: `toFeet(fromFeet({x: 120.5, y: -80.25}, O), O)` ≈ input for `O = {lat: 33.98, lng: -117.73}`.
  - `one degree of latitude`: `toFeet({lat: O.lat - 0.001, lng: O.lng}, O).y` ≈ 364.567.
  - `referenceCorner without a lot` → `{x:0,y:0}`; with a square lot, the corner with the smallest x+y.
  - `pointInPolygon` inside / outside / concave notch.
  - `itemPlace overlapping areas`: two overlapping areas "Front Yard" (first) and "Back Yard" → "Front Yard"; outside both with `place: "Back Yard"` → "Back Yard"; outside with none → null; area location `"Front  Yard "` → "Front Yard".
  - `snapPoint`: a point 0.2 ft from a lot corner (tolerance 0.5) snaps to it even when the grid is closer; 3 ft from every corner snaps to the nearest 1 ft grid point; `on: false` returns the point unchanged; an item 0.3 ft off another's x gets a vertical guide.
  - `nudgeStep`: 1, 5, 1/12.
  - `rowPositions edge cases`: `{count: 5}` on a 40 ft line → 5 points 10 ft apart, first at a, last at b; `{spacing: 3}` on 10 ft → 4 points (0,3,6,9); `{count: 1}` → [a]; zero-length line → [a]; `{spacing: 50}` on 10 ft → [a]; never NaN.
  - `rotateSnap(52, false)` → 45; `(52, true)` → 52; `(-10, false)` → 345.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlanFeet.test.ts tests/sitePlanSnap.test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement** both files to the signatures above.
- [ ] **Step 4: Run** the same command → PASS.

### Task 2: The item list (Settings > Site plan items), backend

**Files:**
- Modify: `convex/schema.ts` (new table `sitePlanAssets`; `sitePlans.items`; `businesses.sitePlanEditor` is Task 3)
- Create: `convex/crm/sitePlanAssets.ts`, `convex/crm/lib/sitePlanAssetStarter.ts`
- Test: `CRM/tests/sitePlanAssets.test.ts`

**Interfaces:**
- Produces:
  - Kinds: `"shrub" | "tree" | "palm" | "groundcover" | "path light" | "bullet light" | "well light" | "transformer" | "feature"`; `isLight(kind)` true for the three lights and transformer (export from `sitePlanAssetStarter.ts`).
  - Symbols: `"round" | "spiky" | "flowering" | "hedge" | "vine" | "canopy" | "olive" | "fanPalm" | "starPalm" | "pathLight" | "bulletLight" | "wellLight" | "transformer" | "fountain" | "boulder"`.
  - Table `sitePlanAssets`: `{ businessId, name, botanical?: string, size: string, kind, symbol, color: string (a palette key), spread: number (ft, 0.5–60), photoId?: Id<"_storage">, active: boolean, position: number, updatedAt, updatedByName }`, index `by_business_and_position`.
  - `sitePlans.items?: { id: string; assetId: Id<"sitePlanAssets">; at: {lat, lng}; rotation: number; place?: string }[]` (validator `sitePlanItem` in `sitePlanValidators.ts`).
  - `api.crm.sitePlanAssets.list({ businessId })` → rows sorted by position with `photoUrl: string | null` (any staff of the business: `requireBusiness`).
  - `api.crm.sitePlanAssets.ensureStarter({ businessId, now })` (adds `STARTER_ASSETS` once; seeded flag on `quoteDefaults` like disclaimers: `sitePlanAssetsSeededAt`).
  - `api.crm.sitePlanAssets.save({ businessId, id?, name, botanical, size, kind, symbol, color, spread, photoId?, active })` and `remove({ id })` — `requireModule(ctx, businessId, "settings", "edit")`. `remove` throws `ConvexError("Used on N site plans. Make it inactive instead.")` when any plan of the business has an item with that `assetId` (scan `sitePlans` of the business, bounded `.take(2000)`; add index `sitePlans.by_business` if absent).
  - `STARTER_ASSETS`: exactly the 14 rows of the spec's table, with `color` keys from `SYMBOL_COLORS` (Task 5).
- [ ] **Step 1: Write the failing tests**: `starter list is added once` (14 rows, names in spec order, second call adds none, deleting all does not bring them back); `list is open to staff of the business, closed to another business`; `save needs settings edit` (sales rejected, admin accepted); `save checks name (1–80 chars), size (≤ 40), spread (0.5–60), 200-row limit`; `remove refuses an item in use with the count`; `remove deletes an unused item`; `an inactive item still lists with active: false`.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlanAssets.test.ts` → FAIL.
- [ ] **Step 3: Implement** schema, validators, the module and the starter list.
- [ ] **Step 4: Run** → PASS; then `cd .. && npx convex dev --once` → "Convex functions ready".

### Task 3: Saving items, and the editor setting

**Files:**
- Modify: `convex/crm/sitePlan.ts` (`save`, `get`), `convex/crm/businesses.ts`, `convex/schema.ts` (`businesses.sitePlanEditor`)
- Test: `CRM/tests/sitePlan.test.ts`

**Interfaces:**
- Consumes: `sitePlanItem` validator (Task 2).
- Produces:
  - `sitePlan.save` gains `items?: SitePlanItem[]`; absent = keep the stored items. Checks: ≤ 2,000, unique ids, every `assetId` belongs to the plan's business, `rotation` finite in [0, 360), points finite (existing `checkPoints`).
  - `sitePlan.get` returns `items` (array, `[]` when absent) and `editor: "grid" | "sketch"` (the business setting, default `"grid"`).
  - `api.crm.businesses.setSitePlanEditor({ businessId, editor: "grid" | "sketch" })`, `requireAdmin`.
- [ ] **Step 1: Write the failing tests**: `old sketch save keeps items` (save with items, then save without `items` → items unchanged; house and shapes updated); `items from another business are refused`; `2,001 items refused`; `duplicate item ids refused`; `get returns items and editor`; `only an Admin sets the editor`.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlan.test.ts` → the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; push to dev.

### Task 4: The sheet counts and draws items

**Files:**
- Modify: `convex/crm/lib/sitePlanSheet.ts`, `convex/crm/lib/sitePlanView.ts`
- Test: `CRM/tests/sitePlanSheet.test.ts`

**Interfaces:**
- Consumes: `itemPlace`, `isLight`, `sitePlanAssets` rows.
- Produces (added to `SheetData`):
  - `plan.items: { id, assetId, at, rotation }[]` (from `crewPlan`)
  - `assets: Record<string, { name; botanical; size; kind; symbol; color; spread; pending: boolean }>` (only assets the plan uses; `pending` = name is "Pending selection", case-insensitive)
  - `SheetPage` gains `itemIds: string[] | null` (null = all) and `kind: "overview" | "place" | "lighting"`, and `counts: { shrubs: CountRow[]; trees: CountRow[]; lights: CountRow[] }` where `CountRow = { assetId: string; qty: number }` (shrubs = shrub + groundcover kinds; trees = tree + palm; lights = isLight).
  - `sheetPages(areas, sizes, items?, assets?)`: places come from areas (unchanged rule); each place page's `itemIds` are items whose `itemPlace` is that place; page 1 counts every item; a **lighting** page (`title: "LOW VOLTAGE LIGHTING"`, `areaIds: null`, `itemIds: null`, counts only `lights`) is added last when any light is placed.
  - Quote schedule filter: with any shrub/tree/palm/groundcover item placed, quote lines of service "Planting" are dropped; with any light placed, "Low Voltage Lighting" lines are dropped.
  - Photos: the placed items' assets with a photo (in list order) come first, then the quote's, up to `MAX_PHOTOS`.
  - Counts are never hidden on the customer page (spec).
- [ ] **Step 1: Write the failing tests**: `page 1 counts every item by asset`; `a place page counts its own items`; `an item outside areas with a hand-set place counts on that page`; `lighting page appears only with lights, counting lights only`; `quote Planting lines drop once a plant is placed, other services stay`; `quote lighting lines drop once a light is placed`; `item photos come before quote photos`; `customer page shows counts even when the quote hides quantities`; `an inactive asset still counts`.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlanSheet.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; push to dev.

### Task 5: The symbol set, and the sheet drawing items

**Files:**
- Create: `CRM/components/site-plan-symbols.tsx` (`SYMBOL_COLORS` palette lives in `CRM/lib/site-plan-symbol-colors.ts` so the backend starter list can import the keys from `convex/crm/lib/sitePlanAssetStarter.ts` without React: put the key list in the convex file, the hex values in the CRM file)
- Modify: `CRM/components/site-plan-sheet.tsx`, `CRM/app/site-plan-sheet.css`, `CRM/lib/sheet-fit.ts` (fit includes items)
- Test: `CRM/tests/sitePlanSymbols.test.ts`

**Interfaces:**
- Produces: `<PlanSymbol symbol color size rotation x y faint? />` drawing in the caller's units (`size` = spread in those units); `SYMBOL_COLORS: Record<ColorKey, string>`; `symbolColor(key): string`.
- Sheet: each page draws its items (`page.itemIds`, faint for items not on a place page's place, plants faded on the lighting page); right column adds **Shrub schedule**, **Tree schedule**, **Lighting legend** rows: symbol (drawn), name with botanical under it (pending in `var(--error)`), size, qty; Groundcover schedule unchanged.
- [ ] **Step 1: Write the failing tests**: every symbol name renders an SVG `<g>` (render to string with `react-dom/server`); every `STARTER_ASSETS` colour key exists in `SYMBOL_COLORS`; `fitBox` of a place page includes its items.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlanSymbols.test.ts tests/sheetFit.test.ts` → FAIL.
- [ ] **Step 3: Implement** the symbols (in the manner of the Orange PDF: shrubs as leafy circles, palms as stars, olive as a branching canopy, path light a red ⊖, bullet light a blue chevron, transformer a magenta crossed box) and the sheet changes.
- [ ] **Step 4: Run** → PASS; check the Sheet view in Chrome on W6RVSH after placing items by test mutation or the grid (Task 8).

### Task 6: Settings > Site plan items page

**Files:**
- Create: `CRM/app/(app)/settings/site-plan-items/page.tsx`, `loading.tsx`, `CRM/components/site-plan-items-page.tsx`
- Modify: `CRM/components/settings-nav.tsx` (link after Disclaimers), `CRM/components/skeletons.tsx` (`SitePlanItemsSkeleton`)

**Interfaces:**
- Consumes: Task 2 API, `PlanSymbol`.
- Produces: a `.table` list (colgroup: Symbol 64px, Name 34%, Size 14%, Kind 16%, Spread 10%, Active 10%, actions 56px), Add item / Edit in a dialog (fields: Name, Botanical name, Size, Kind dropdown, Symbol picker drawn with `PlanSymbol`, Colour swatches, Spread ft, Photo upload, Active `.sc-switch`), Remove via `ConfirmDelete` (shows the server's "Used on N site plans" message), `ensureStarter` on first open. Read-only for anyone without settings edit.
- [ ] **Step 1:** Build the page; `cd CRM && npx tsc --noEmit -p . && npx eslint <files>` → clean.
- [ ] **Step 2:** In Chrome: the 14 starter rows; add, edit, make inactive, remove an unused item; the in-use refusal; at 393 px no sideways scroll; hover on every control; red-on-submit for an empty name.

### Task 7: The grid canvas (view only)

**Files:**
- Create: `CRM/components/site-plan-grid.tsx`, `CRM/app/site-plan-grid.css` (import in `CRM/app/layout.tsx`)
- Test: `CRM/tests/sitePlanGridView.test.ts` (pure view maths exported from `CRM/lib/site-plan-view.ts`)

**Interfaces:**
- Consumes: Task 1 helpers, `PlanSymbol`, fills from `lib/site-plan-fills.ts`.
- Produces:
  - `CRM/lib/site-plan-view.ts`: `type View = { cx: number; cy: number; scale: number /* screen px per ft */; angle: number /* degrees */ }`; `fitView(points: Ft[], w: number, h: number): View`; `screenToFt(v: View, w, h, sx, sy): Ft`; `ftToScreen(...)`; `zoomAt(v: View, w, h, sx, sy, factor): View` (scale clamped to [0.5, 120]); `squareToLot(parcel: Ft[]): number` (angle that levels the longest side); `gridSteps(scale): number[]` (subset of [1, 5, 10] whose spacing ≥ 6 px).
  - `<GridCanvas plan items assets view onView … />` drawing: grid (rotated with the view), lot with side lengths, house, areas with fills and "≈ drawn" lengths, driveway, property line, items, reference-corner marker, north arrow, scale bar, pointer position; `Neighbours` toggle drawing lots/buildings faintly; pan (drag empty ground in Select, two fingers, space+drag), wheel/pinch zoom at the pointer, + / − / Fit property / Square to lot / North up buttons. View kept per plan in `sessionStorage` via `lib/store.ts`.
- [ ] **Step 1: Write the failing tests**: `fitView` centres and fits a lot; `screenToFt(ftToScreen(p))` round trip with angle 30; `zoomAt` keeps the point under the pointer still; scale clamps; `squareToLot` of a lot whose longest side runs at 30° returns −30 (or 330); `gridSteps(2)` → [10] or [5, 10] per the 6 px rule, `gridSteps(20)` → [1, 5, 10].
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlanGridView.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.

### Task 8: Grid editing tools and the item panel

**Files:**
- Create: `CRM/components/site-plan-grid-editor.tsx` (tools, selection, keyboard, autosave), `CRM/components/site-plan-grid-panel.tsx` (areas list as today, placed-item counts, selected item inspector with position/rotation/place/nudge pad)
- Modify: `CRM/components/site-plan-tab.tsx` (the Plan view uses the grid editor; the switch reads **Plan / Sheet**)
- Test: `CRM/tests/sitePlanGridEdit.test.ts` (pure reducer `CRM/lib/site-plan-edit.ts`)

**Interfaces:**
- Consumes: Tasks 1, 3, 5, 7.
- Produces: `CRM/lib/site-plan-edit.ts` with `type EditDoc = { shapes: Shape[]; house: …; items: SitePlanItem[] }` and pure actions `placeItems(doc, assetId, at: LatLng[]) → doc`, `moveSelection(doc, ids, dFt: Ft, origin) → doc`, `rotateItems(doc, ids, deg) → doc`, `deleteSelection(doc, ids) → doc`, `duplicate(doc, ids, offsetFt = {x:1,y:1}, origin, newId) → { doc, ids }`, `setItemPlace(doc, id, place | null) → doc`; undo stack of 50 docs as today. Tools: Select (V), Area (A), Freehand (F), Item, Row (R; box asks spacing ft+in or count), Measure (M), Driveway, Property line; keys from Global Constraints; Ctrl/Cmd+C/V/D/Z, Shift+Ctrl/Cmd+Z, Delete; long-press box select on touch. Autosave calls `sitePlan.save({ id, shapes, house, zoom: plan.zoom, items })` with the existing status line.
- [ ] **Step 1: Write the failing tests**: `placeItems` adds with new ids; `moveSelection` by (1, 0) ft moves an item and an area's corners exactly 1 ft east; `rotateItems` wraps to [0, 360); `deleteSelection` removes items and shapes; `duplicate` offsets 1 ft and returns the new ids; `setItemPlace(null)` clears it.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/sitePlanGridEdit.test.ts` → FAIL.
- [ ] **Step 3: Implement** the reducer, the editor and the panel.
- [ ] **Step 4: Run** → PASS; typecheck and lint clean.
- [ ] **Step 5:** In Chrome on a dev plan: draw an area, place items, row of 12 at 3 ft, snap to a lot corner, nudge with each key, type a position, rotate, copy/paste, undo/redo, box-select; reload and see it saved; at 393 px with touch emulation: place, pinch-zoom, nudge pad, long-press select.

### Task 9: Fallback, Admin setting, old Sketch shows items, docs

**Files:**
- Modify: `CRM/components/site-plan-tab.tsx` (editor choice), `CRM/components/site-plan-canvas.tsx` (faint items), `CRM/components/businesses-settings.tsx` (Site plan editor dropdown), `CRM/docs/decisions.md` (D-220 built), `CRM/docs/phases.md`, `CRM/docs/next-steps.md`, `convex/README.md`, the spec's status line

**Interfaces:**
- Consumes: `get.editor`, `businesses.setSitePlanEditor`, `PlanSymbol`.
- Produces: the tab shows the grid unless `editor === "sketch"` (business) or this browser chose the old Sketch (`useStoredString("sitePlanEditor:" + id, "grid")`); the Plan view's menu has **Use the old sketch** / **Use the grid** (the latter hidden when the business setting is "sketch"); the old Sketch draws items faintly (`faint`), not selectable.
- [ ] **Step 1:** Implement; typecheck, lint.
- [ ] **Step 2:** In Chrome: switch to the old Sketch, move an area, save, switch back: items still there; Admin sets Old sketch: no "Use the grid"; set back.
- [ ] **Step 3:** Full suite `cd CRM && npx vitest run` → only the 27 known failures; push to dev; update the docs listed above.

## Final review
A fresh reviewer on the most capable model reads the whole change against the spec and this plan's Review Focus; Critical and Important findings are fixed with a failing test first.
