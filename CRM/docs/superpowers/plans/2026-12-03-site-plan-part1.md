# Site plan, Part 1 (the plan screen) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Site plan" tab on the project page: the property located from its address, a satellite photo with the house outline, areas A, B, C, a driveway and a property line drawn by finger, square feet worked out, saved on dev.

**Architecture:** One new table `sitePlans` (one per project) holding a centre, a zoom and shapes as `{lat,lng}` points; never the imagery. `convex/crm/sitePlan.ts` reads, saves and locates (a public action calling the Census geocoder and Overpass). The browser draws Esri tiles and the shapes in one SVG in Web Mercator pixel space; pure geometry lives in `convex/crm/lib/sitePlanGeo.ts`, shared by the UI and tests.

**Tech Stack:** Next.js 16, React 19, Convex, vitest + convex-test, plain CSS (new `CRM/app/site-plan.css`). No new packages.

**Spec:** `CRM/docs/superpowers/specs/2026-12-03-site-plan-design.md` (D-171, D-173).

## Global Constraints
- Additive only: one new table; `schema.ts` gets an additive edit; no forms table, forms function or `convex/shared/` file changes.
- File names under `convex/` use letters, digits, underscores and periods only (no hyphens).
- Every function starts with `requireProject(ctx, o, pipelineModule(o.pipeline), "view" | "edit")`.
- Never store imagery; store only `center`, `zoom`, `house`, `shapes`.
- Limits: up to 26 areas, 40 shapes, 200 points a shape, closed shape ≥ 3 points, open line ≥ 2, names ≤ 80 characters, coordinates inside lat 18..72, lng −180..−60 (US).
- Square feet: shoelace on points projected around the polygon's centroid, `x = Δlng · cos(lat) · 111320`, `y = Δlat · 110574` metres, × 10.7639, rounded to a whole foot. Lengths in feet the same way (× 3.28084).
- Area letter = order among `kind: "area"` shapes (A = first), never stored.
- Attribution always visible: "Imagery © Esri · Buildings © OpenStreetMap contributors".
- UI rules: tokens only (D-117), hover and press on every control (D-035), 120–260 ms motion with `prefers-reduced-motion` off (D-037), skeleton + `loading` fallback (D-034), works at 390 and 360 px (D-168), 44 px touch targets for corners.
- Outbound requests send only the address (Census) and coordinates (Overpass, Esri); a generic `User-Agent` ("LaunchpadCRM/1.0"), no client name.
- Do not commit unless the user asks; never `git stash` (another session works in this repo). `npx convex dev --once` pushes to **dev** only.

**Differences from the spec (planner's calls):** the geometry module is `convex/crm/lib/sitePlanGeo.ts`, not `CRM/lib/`, so Part 2's server code can use the same maths; the "place the pin by tapping" fallback is **Move the pin** after a nearby address is found (a map needs a starting point).

## Review Focus
1. **Address the geocoder cannot find** (new build, rural, typo): the tab must say so and let the person type a nearby address, then Move the pin onto the lot, not show a blank map. Test: `locate` with an empty Census result returns `{ ok: false, reason: "not_found" }` and writes nothing (Task 3).
2. **Overpass down or slow** (it often is): the plan still locates and saves without a house; reason reported. Test: `locate` with a failing Overpass fetch writes the plan with no `house` and `houseError: "unavailable"` in the result (Task 3).
3. **Locate again on a plan with drawn areas** must keep every shape. Test in Task 3.
4. **A self-crossing or tiny area** (a finger slip): area must not go negative or NaN. Test: bow-tie polygon gives a non-negative whole number; two identical points give 0 (Task 1).
5. **Two people editing at once / autosave after leaving the tab:** last save wins and a save in flight when the tab unmounts still completes. Test: none automated; checked in Task 7's browser pass (open in two tabs, draw in both, the later one stands with no error).

---

### Task 1: Geometry module

**Files:**
- Create: `convex/crm/lib/sitePlanGeo.ts`
- Test: `CRM/tests/sitePlanGeo.test.ts`

**Interfaces:**
- Produces:
  - `type LatLng = { lat: number; lng: number }`
  - `TILE = 256`
  - `worldPx(p: LatLng, zoom: number): { x: number; y: number }` (Web Mercator, world size `TILE · 2^zoom`)
  - `fromWorldPx(pt: { x: number; y: number }, zoom: number): LatLng`
  - `areaSqFt(points: LatLng[]): number` (closed polygon; < 3 points → 0)
  - `lengthFt(points: LatLng[], closed: boolean): number`
  - `centroid(points: LatLng[]): LatLng` (vertex mean; used for labels)
  - `letter(i: number): string` (0 → "A", 25 → "Z")

- [ ] **Step 1: Write the failing tests**

```ts
const LA = { lat: 34.05, lng: -118.25 };
const ft = (dx: number, dy: number) => ({ lat: LA.lat + (dy / 3.28084) / 110574, lng: LA.lng + (dx / 3.28084) / (111320 * Math.cos(LA.lat * Math.PI / 180)) });
it("a 20 × 16 ft rectangle is 320 sq ft", () => expect(areaSqFt([ft(0,0), ft(20,0), ft(20,16), ft(0,16)])).toBe(320));
it("winding order does not matter", () => expect(areaSqFt([ft(0,16), ft(20,16), ft(20,0), ft(0,0)])).toBe(320));
it("a bow-tie is never negative, fewer than 3 points is 0", () => { expect(areaSqFt([ft(0,0), ft(10,10), ft(10,0), ft(0,10)])).toBeGreaterThanOrEqual(0); expect(areaSqFt([ft(0,0), ft(0,0)])).toBe(0); });
it("length of an open 30 ft line and a closed 20 × 16 ring", () => { expect(Math.round(lengthFt([ft(0,0), ft(30,0)], false))).toBe(30); expect(Math.round(lengthFt([ft(0,0), ft(20,0), ft(20,16), ft(0,16)], true))).toBe(72); });
it("world pixels round-trip to within 1e-7 degrees at zoom 20", () => { const back = fromWorldPx(worldPx(LA, 20), 20); expect(Math.abs(back.lat - LA.lat)).toBeLessThan(1e-7); expect(Math.abs(back.lng - LA.lng)).toBeLessThan(1e-7); });
it("letters", () => { expect(letter(0)).toBe("A"); expect(letter(25)).toBe("Z"); });
```

- [ ] **Step 2: Run to see it fail** — `cd CRM; npx vitest run tests/sitePlanGeo.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** the signatures above with the formulas in Global Constraints (`areaSqFt` takes `Math.abs` of the shoelace sum).
- [ ] **Step 4: Run** — same command → 6 passing.
- [ ] **Step 5: Checkpoint** (commit only if the user asked).

---

### Task 2: Source parsers (Census and Overpass)

**Files:**
- Create: `convex/crm/lib/sitePlanSources.ts`
- Test: `CRM/tests/sitePlanSources.test.ts`

**Interfaces:**
- Consumes: `LatLng` from Task 1.
- Produces:
  - `censusUrl(address: string): string` → `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=<enc>&benchmark=Public_AR_Current&format=json`
  - `parseCensus(json: unknown): LatLng | null` (first `result.addressMatches[0].coordinates`, where `x` = lng, `y` = lat; anything malformed → null)
  - `overpassBody(p: LatLng, radiusM = 40): string` → `data=` + encoded `[out:json][timeout:10];way[building](around:40,<lat>,<lng>);out geom;`
  - `OVERPASS_URL = "https://overpass-api.de/api/interpreter"`
  - `pickBuilding(json: unknown, p: LatLng): LatLng[] | null` — among `elements` with `type: "way"` and `geometry`, the one containing `p` (ray casting), else the one whose centroid is nearest; drops a closing point equal to the first; null if none.

- [ ] **Step 1: Write the failing tests** with small inline fixtures:
  - `parseCensus({ result: { addressMatches: [{ coordinates: { x: -118.25, y: 34.05 } }] } })` → `{ lat: 34.05, lng: -118.25 }`; `{ result: { addressMatches: [] } }` → null; `"oops"` → null.
  - `pickBuilding` with two square ways, the point inside the second → the second's 4 points (closing point dropped); point inside neither → the nearer; `{ elements: [] }` → null; a `node` element is ignored.
  - `censusUrl("1 Main St, Irvine, CA 92618")` contains `onelineaddress?address=1%20Main%20St%2C%20Irvine` and `format=json`.
- [ ] **Step 2: Run to see it fail** — `npx vitest run tests/sitePlanSources.test.ts` → FAIL.
- [ ] **Step 3: Implement** the signatures above.
- [ ] **Step 4: Run** → passing.
- [ ] **Step 5: Checkpoint.**

---

### Task 3: Table and backend

**Files:**
- Modify: `convex/schema.ts` (add `sitePlans` after the last CRM table; additive)
- Create: `convex/crm/sitePlan.ts`
- Modify: `convex/README.md` (list the table, module and the three outside services)
- Test: `CRM/tests/sitePlan.test.ts` (uses `seeded()` from `tests/pipelineSeed.ts`)

**Interfaces:**
- Consumes: Tasks 1 and 2; `requireProject`, `requireStaff` (`lib/access`), `pipelineModule` (`lib/permissions`), `logActivity` (`lib/activity`).
- Produces (table exactly as the spec's Data section; `point = v.object({ lat: v.number(), lng: v.number() })`; shape validator exported as `shapeV`):
  - `api.crm.sitePlan.get({ id: Id<"opportunities"> })` → `null` (no project) or `{ address: string; canEdit: boolean; plan: null | { center: LatLng; zoom: number; locatedBy: "census" | "manual"; house: { points: LatLng[]; source: "osm" | "drawn" } | null; shapes: Shape[]; updatedAt: number; updatedByName: string } }`. Address by the Visit tab's rule (the customer form's `street1, city, state zip` when the form has `street1`, else the client's), written as `projectAddress(ctx, o): Promise<string>` inside `sitePlan.ts`. **Do not refactor `opportunityVisit.ts`:** the worksheet redesign is being built in it in another session.
  - `api.crm.sitePlan.save({ id, shapes: Shape[], house: {points, source} | null, zoom: number })` → `null`. Refuses without a plan ("Locate the property first."). Limits from Global Constraints with plain messages. Logs Activity "Site plan drawn" only when the stored plan had no shapes and no house before and the new one has one.
  - `api.crm.sitePlan.place({ id, center: LatLng })` → `null`; creates or updates the plan with `locatedBy: "manual"`, zoom 20, keeps shapes.
  - `api.crm.sitePlan.locate({ id, address?: string })` (action) → `{ ok: true; houseError?: "none_found" | "unavailable" } | { ok: false; reason: "no_address" | "not_found" | "unavailable" }`. Uses `address` if given (the "nearby address" box), else `projectAddress`. Access via `internal.crm.sitePlan.forLocate` (internalQuery: edit check + address). Writes via `internal.crm.sitePlan.writeLocated` (internalMutation: sets `center`, `zoom: 20`, `locatedBy: "census"`, `address`, and `house` only when Overpass found one and the stored house is not `"drawn"`; keeps `shapes`). Each fetch has an 8 s `AbortSignal.timeout`.

- [ ] **Step 1: Write the failing tests**
  - `get` as sales returns `{ plan: null, canEdit: true }` and an address; as `outsider` throws.
  - `place` then `save` with one area (4 points) and one property line: `get` returns them; `installer` (not assigned) and `outsider` are refused on `save`.
  - Limits: 27 areas → throws `/26 areas/`; a 2-point area → throws; a name of 81 chars → throws; a point at lat 51.5, lng −0.1 → throws.
  - Activity: first `save` with shapes writes one `activities` row titled "Site plan drawn"; a second `save` writes none.
  - `locate` with `vi.stubGlobal("fetch", …)`: Census match + Overpass square → plan has `center` and `house.source === "osm"`; Census empty → `{ ok: false, reason: "not_found" }` and no plan row; Overpass rejecting → `{ ok: true, houseError: "unavailable" }` and plan saved without house; after `save` with 2 areas, `locate` again keeps both areas.
- [ ] **Step 2: Run to see it fail** — `npx vitest run tests/sitePlan.test.ts`.
- [ ] **Step 3: Add the table, `projectAddress`, and the functions.**
- [ ] **Step 4: Run** the new test → passing. Then `npx convex dev --once` from the repo root → pushes to dev with no error.
- [ ] **Step 5: Checkpoint.**

---

### Task 4: The tab, its skeleton and the empty states

**Files:**
- Modify: `CRM/components/opportunity-page.tsx` (`TABS`: insert `"siteplan"` after `"visit"`; `TAB_LABEL.siteplan = "Site plan"`; shown wherever Visit is; render `<SitePlanTab id={o.id} />`)
- Create: `CRM/components/site-plan-tab.tsx` (data, header, empty states, list; hosts the canvas from Task 5)
- Create: `CRM/app/site-plan.css`; import it in `CRM/app/layout.tsx` after `pipeline.css`
- Modify: `CRM/components/skeletons.tsx` (`SitePlanSkeleton`)

**Interfaces:**
- Consumes: `api.crm.sitePlan.get/locate/place` (Task 3).
- Produces: `SitePlanTab({ id }: { id: Id<"opportunities"> })`; `SitePlanSkeleton()`; class prefix `sp-` for all new CSS.

- [ ] **Step 1: Build the states** (no canvas yet): loading → `SitePlanSkeleton` (header bar, a square block for the map, three list rows, built from the same `sp-` classes); no address → "No property address. Add one on the client to make a site plan."; no plan + `canEdit` → a **Locate the property** button that calls `locate` (busy state on the button); `not_found` → "We couldn't find this address on the map." with a text field "Nearby address" + **Try this address** (calls `locate` with `address`); `unavailable` → "The map service didn't answer. Try again." with Retry; read-only and no plan → "No site plan yet."
- [ ] **Step 2: Verify** — `cd CRM; npx tsc --noEmit` clean; open a project on dev (`npm run dev`), the Site plan tab appears after Visit, `?tab=siteplan` deep-links, the skeleton shows on a throttled load, Locate on a seeded project with a real address writes a plan (check in the Convex dashboard).
- [ ] **Step 3: Checkpoint.**

---

### Task 5: The map: imagery, house, shapes, pan and zoom (view only)

**Files:**
- Create: `CRM/components/site-plan-canvas.tsx`
- Modify: `CRM/app/site-plan.css`

**Interfaces:**
- Consumes: Task 1 (`worldPx`, `fromWorldPx`, `centroid`, `areaSqFt`, `letter`), the `plan` from `get`.
- Produces: `SitePlanCanvas(props: { center: LatLng; zoom: number; house: LatLng[] | null; shapes: Shape[]; selected: string | null; draft: LatLng[] | null; tool: Tool; onTap(p: LatLng): void; onDragCorner(shapeId: string, index: number, p: LatLng): void; onSelect(id: string | null): void; onZoom(z: number): void })` with `type Tool = "move" | "area" | "driveway" | "property" | "house"`. Tasks 6 drive it.

- [ ] **Step 1: Render.** One `<svg>` square (width 100%, `aspect-ratio: 1`), `viewBox` in world pixels at `zoom`, 768 × 768 world px around the centre plus the pan offset. Tiles: Esri at tile zoom `min(zoom, 19)`, each `<image>` placed at its world position scaled by `2^(zoom − tileZoom)`; only tiles that intersect the view. House: grey translucent polygon. Areas: accent green, translucent, label "A · 320 sq ft" at `centroid`. Driveway: grey fill. Property line: dashed, no fill. Selected shape: corners as 22 px-radius (44 px target) circles. Zoom buttons +/− (19..21). Attribution line under the SVG.
- [ ] **Step 2: Pan.** In `move` tool, pointer-drag on empty map pans (pointer events with `setPointerCapture`, `touch-action: none` on the SVG); pan is view state only, not saved. Tap on a shape selects it; tap on empty clears selection.
- [ ] **Step 3: Move the pin.** A **Move the pin** button in the header (edit users, plan exists): the next tap on the map calls `place` with that point and re-centres. This is how a pin found from a nearby address is corrected onto the right lot.
- [ ] **Step 4: Verify** in the browser at 1280, 390 and 360 px: imagery lines up with the house outline from OSM, zoom keeps the centre, panning by touch emulation works, labels readable.
- [ ] **Step 5: Checkpoint.**

---

### Task 6: Drawing, editing, the area list and autosave

**Files:**
- Modify: `CRM/components/site-plan-tab.tsx`, `CRM/components/site-plan-canvas.tsx`, `CRM/app/site-plan.css`

**Interfaces:**
- Consumes: Task 5's canvas, `api.crm.sitePlan.save`.

- [ ] **Step 1: Toolbar** (edit users only): Move, Area, Driveway, Property line, House, then Undo, Delete (enabled with a selection), and **Finish** while drawing. Active tool is visibly pressed (`aria-pressed`). Phone: the toolbar wraps under the map, buttons at `--control-lg`.
- [ ] **Step 2: Drawing.** With a drawing tool, each tap adds a corner to `draft`; tapping the first corner (within 22 px) or Finish closes it (area, driveway, house need ≥ 3; property line may finish open with ≥ 2, closed if the first corner is tapped). House replaces the outline and sets `source: "drawn"`. After finishing, the tool returns to Move and the new shape is selected.
- [ ] **Step 3: Editing.** Dragging a selected shape's corner moves it (`onDragCorner`). Delete removes the selected shape. Undo is a stack of previous `{ shapes, house }` states (max 50): undoes the last corner while drafting, else the last change.
- [ ] **Step 4: Area list** under the toolbar: one row per area — letter, a name field (≤ 80, typed text saved on blur), square feet — and a Total row. Driveway and property line rows show length in feet. Tapping a row selects its shape.
- [ ] **Step 5: Autosave.** 800 ms after the last change, call `save` with the current shapes, house and zoom; header shows "Saving…", "Saved" or "Not saved · Retry" (`.linkbtn`). A pending save is flushed on unmount. Incoming `get` updates replace local state only when there is no unsaved local change.
- [ ] **Step 6: Verify** on dev: draw A, B, C over a real lot; their square feet match a hand measurement from the imagery within a few percent; rename B; delete C and Undo brings it back; reload: everything is back; a view-only user sees the plan and list with no toolbar. `npx tsc --noEmit` and `npm run lint` in `CRM/` clean.
- [ ] **Step 7: Checkpoint.**

---

### Task 7: Polish pass and docs

**Files:**
- Modify: `CRM/app/site-plan.css`, `CRM/docs/phases.md`, `CRM/docs/architecture.md`, `CRM/docs/decisions.md` (D-173: "Part 1 built on dev" + what was checked), `CRM/docs/next-steps.md` (item 1 state)

- [ ] **Step 1: Browser pass** at 1280, 390 and 360 px: hover and press on every tool and button (D-035), the tab content and the "Saved" note fade in (D-037), no horizontal scroll, corners easy to grab with touch emulation. Two tabs editing the same plan: the later save stands, no error.
- [ ] **Step 2: Full checks** — in `CRM/`: `npx tsc --noEmit`, `npm run lint`, `npm test` (only the 27 older failures in `access` and `invitations` allowed), `npm run build`; repo root `npx convex dev --once`.
- [ ] **Step 3: Docs** updated as listed; tell the user "Run `npx convex deploy` so production gets the change" (schema and backend changed).
- [ ] **Step 4: Checkpoint.**
