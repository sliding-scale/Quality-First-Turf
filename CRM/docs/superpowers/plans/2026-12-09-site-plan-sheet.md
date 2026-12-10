# Site plan, Part 3: plan sheet and final design — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn each project's site plan sketch into a finished, printable plan sheet (title block, material fills, measured sizes, schedules from the quote), shown on the Site plan tab, on its own customer link and in the work package, plus a Final design upload for the office's own PDF.

**Architecture:** One backend helper (`convex/crm/lib/sitePlanSheet.ts`) builds the sheet's data from `sitePlans`, the visit worksheet and the quote; pure parts (quote choice, sizes, schedule groups) are separate functions with unit tests. Three readers use it: the staff query `sitePlan.get`, a new public query `clientSitePlan.get` (by token) and `clientWorkPackage.get`. One React component (`components/site-plan-sheet.tsx`) draws the sheet everywhere, reusing `SitePlanCanvas` read-only with fills.

**Tech Stack:** Next.js 16, React 19, TypeScript, Convex (convex-test + vitest), plain CSS.

**Spec:** `CRM/docs/superpowers/specs/2026-12-09-site-plan-sheet-design.md` (D-209).

## Global Constraints
- Dev deployment only. Never `npx convex deploy`. Push with `npx convex dev --once` from the repo root.
- Schema changes additive: `opportunityFiles.design?: boolean`, `sitePlans.shareToken?: string` with index `by_shareToken`. No other table changes.
- The customer's quote page (`/q/`, `clientQuote.get`, `estimate-document.tsx`) is **not changed**.
- No prices anywhere in the sheet's data (no field ending `Cents`).
- Every size shown comes from a worksheet section linked by `planShapeId` with `size > 0`; none is computed from the drawing.
- Copy, verbatim: sheet title "SITE PLAN"; note "Approximate layout, not a survey"; size label `AREA = 692 SF` (number with thousands separator); staff-only note "Sizes appear once the areas are measured on the visit worksheet."; card title "Final design"; button labels "Sketch", "Sheet", "Print", "Copy customer link"; unknown group "Other items"; bad link "This link is not valid."
- Every new CRM function starts with `requireProject` (staff) or a token lookup (public). Uploading or removing a final design uses the same check as `opportunityPage.addFile` / `removeFile`.
- D-034 skeletons, D-035 hover, D-037 motion, D-117 tokens, D-121 shared pieces apply to every new screen part.
- No commits: the user commits only when asked. Where a task ends, run the checks instead.
- File names under `convex/` use no hyphens.

## Review Focus
1. **A plan with no visit or no quote** (sketch drawn, nothing measured, no quote yet): the sheet shows the map with no sizes and no schedule, never an error. → Task 2 test `sheet without visit or quote`.
2. **An unknown, old or never-made customer link** (`/plan/abc`): the page says "This link is not valid." → Task 2 test `unknown token returns null`, Task 5 UI.
3. **A final design deleted from the Files tab, or an ordinary plan file**: neither reaches the customer or the crew. → Task 2 test `only design files are public`.
4. **A phone at 393 px**: title block above the map, schedule below, nothing overflowing sideways. → Task 3 browser check.
5. **A long schedule (30+ lines) printed**: continues on a second page; the app chrome is not printed. → Task 4 browser check.

---

### Task 1: Pure sheet rules

**Files:**
- Create: `convex/crm/lib/sitePlanSheet.ts` (pure part only in this task)
- Test: `CRM/tests/sitePlanSheet.test.ts`

**Interfaces:**
- Produces (exported from `convex/crm/lib/sitePlanSheet.ts`):
  - `type ScheduleLine = { name: string; description: string; quantity: number; unit: "SF" | "LF" | "EA" | "" }`
  - `type ScheduleGroup = { service: string; lines: ScheduleLine[] }` (`service` is the label shown, `"Other items"` for unknown)
  - `pickQuote<Q extends { status: string; createdAt: number }>(quotes: Q[]): Q | null`
  - `areaSizes(areas: { sections?: { planShapeId?: string; size: number | null }[] }[]): Record<string, number>` (plan shape id → size)
  - `scheduleGroups(lines: { name: string; description: string; quantity: number; kind?: "item" | "text"; optional: boolean; selected: boolean; catalogueName?: string; position: number }[]): ScheduleGroup[]`

- [ ] **Step 1: Write the failing tests** in `CRM/tests/sitePlanSheet.test.ts` (plain vitest, no convex-test):
  - `pickQuote prefers the newest approved`: `[{status:"Approved",createdAt:1},{status:"Draft",createdAt:2}]` → the createdAt 1 quote; `Converted` counts as approved.
  - `pickQuote falls back to the newest open`: `[{status:"Awaiting response",createdAt:1},{status:"Draft",createdAt:2}]` → createdAt 2.
  - `pickQuote ignores rejected and archived`: `[{status:"Rejected",createdAt:1},{status:"Archived",createdAt:2}]` → `null`; `[]` → `null`.
  - `areaSizes reads linked sections only`: sections `{planShapeId:"a",size:692}`, `{planShapeId:"b",size:0}`, `{planShapeId:"c",size:null}`, `{size:50}` → `{ a: 692 }`.
  - `scheduleGroups groups by catalogue service`: a line whose `catalogueName` is a real name from `catalogue` with service "Low Voltage Lighting" (pick one with `catalogue.find(c => c.service === "Low Voltage Lighting")`) lands in group `"Low Voltage Lighting"` with `unit` equal to `priceUnit(thatItem)`; a line with `catalogueName: "Nope"` lands in `"Other items"` with `unit: ""`.
  - `scheduleGroups drops text and unselected optional lines`: `kind:"text"` and `{optional:true,selected:false}` are absent; `{optional:true,selected:true}` is present.
  - `scheduleGroups order`: groups follow `services` order from `convex/shared/discovery.ts`, "Other items" last; lines in `position` order; `description` is only the first line of a multi-line description, trimmed.
  - `no prices`: `JSON.stringify(scheduleGroups(...))` does not contain `"Cents"`.

- [ ] **Step 2: Run them to see them fail**
  Run: `cd CRM && npx vitest run tests/sitePlanSheet.test.ts`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement the three functions.** A line's catalogue item is `catalogue.find(c => c.name === (line.catalogueName ?? line.name))` from `convex/shared/catalogue.ts`; its group label is `serviceLabel(item.service)` from `convex/shared/discovery.ts`; its unit is `priceUnit(item)` from `convex/shared/priceList.ts`. Keep the file free of `ctx` in this task.

- [ ] **Step 4: Run the tests**
  Run: `cd CRM && npx vitest run tests/sitePlanSheet.test.ts`
  Expected: PASS.

---

### Task 2: Backend: sheet data, customer link, final designs

**Files:**
- Modify: `convex/schema.ts` (`opportunityFiles`: `design: v.optional(v.boolean())`; `sitePlans`: `shareToken: v.optional(v.string())`, `.index("by_shareToken", ["shareToken"])`)
- Modify: `convex/crm/lib/sitePlanSheet.ts` (add `sheetData`)
- Modify: `convex/crm/sitePlan.ts` (`get` returns `sheet` and `designs`; new `shareLink`)
- Modify: `convex/crm/opportunityPage.ts` (`addFile` takes `design: v.optional(v.boolean())`)
- Create: `convex/crm/clientSitePlan.ts` (public `get`)
- Modify: `convex/crm/clientWorkPackage.ts` (`sitePlan` becomes the sheet; adds `designs`)
- Test: `CRM/tests/sitePlanSheet.test.ts` (convex-test part, using `seeded`, `giveQuote` from `./pipelineSeed`)

**Interfaces:**
- Consumes: Task 1's `pickQuote`, `areaSizes`, `scheduleGroups`; `crewPlan` shape from `convex/crm/lib/sitePlanView.ts`; `resolveVisits` from `lib/visitSheets.ts`.
- Produces:
  - `type SheetData = { business: { name: string; slug: string; phone: string; email: string; license: string }; clientName: string; address: string; quote: { number: number; date: number } | null; plan: NonNullable<Awaited<ReturnType<typeof crewPlan>>>; sizes: Record<string, number>; schedule: ScheduleGroup[] }`
  - `sheetData(ctx: QueryCtx, o: Doc<"opportunities">, quoteId?: Id<"quotes">): Promise<SheetData | null>` — `null` when the project has no site plan. Quote: `quoteId` if given, else `pickQuote` over the project's quotes (`by_opportunityId`). Visit for sizes: the resolved visit whose `event._id === quote.visitEventId`, else the newest non-lost visit with a saved sheet. `quote.date` is `sentAt ?? createdAt`. Address is the site plan's `address`.
  - `type DesignFile = { id: Id<"opportunityFiles">; name: string; contentType: string; url: string; by: string; at: number }`
  - `designFiles(ctx: QueryCtx, o: Doc<"opportunities">): Promise<DesignFile[]>` (files with `design === true`, newest first, those with a URL)
  - `api.crm.sitePlan.get` additionally returns `sheet: SheetData | null`, `designs: DesignFile[]`, `shareToken: string | null`.
  - `api.crm.sitePlan.shareLink({ id }) → string`: needs `"edit"`; returns the plan's token, making one first (`crypto.randomUUID()` twice, dashes removed, as `construction.ts newToken`); throws `ConvexError("Draw the site plan first.")` when there is no plan.
  - `api.crm.clientSitePlan.get({ token }) → { sheet: SheetData; designs: DesignFile[] } | null` (no sign-in; `null` for an unknown token or a deleted plan).
  - `api.crm.clientWorkPackage.get` returns `sitePlan: SheetData | null` (still honouring `includeSitePlan === false`) and `designs: DesignFile[]`.
  - `api.crm.opportunityPage.addFile` accepts `design?: boolean`; with `design: true` the `kind` is stored as `"plan"` whatever was sent.

- [ ] **Step 1: Write the failing tests** (convex-test, in the same test file, `describe("sheet data")`):
  - `sheet without visit or quote`: insert a site plan with one area (as `sitePlan.test.ts`'s `place` helper does); `sitePlan.get` → `sheet.sizes` is `{}`, `sheet.schedule` is `[]`, `sheet.quote` is `null`.
  - `sizes come from the quote's visit`: give the project a visit sheet whose area has a section `{ planShapeId: "a1", size: 692, ... }` and a quote with `visitEventId` of that visit; `sheet.sizes` is `{ a1: 692 }`.
  - `schedule from the approved quote`: an Approved quote #1142 with one lighting line and a newer Draft #1150 with a different line; `sheet.quote.number === 1142` and only #1142's line is in `schedule`.
  - `shareLink is stable and needs a plan`: two calls return the same 64-character token; on a project with no plan it throws "Draw the site plan first."; an installer (view only) is refused.
  - `unknown token returns null`: `clientSitePlan.get({ token: "nope" })` → `null`.
  - `customer link shows the sheet`: after `shareLink`, `clientSitePlan.get` returns the same `sheet` as `sitePlan.get`.
  - `only design files are public`: `addFile` once with `design: true` and once with `kind: "plan"` alone; `clientSitePlan.get(...).designs` has only the first; after `removeFile` on it, `designs` is `[]`.
  - `no prices`: `JSON.stringify` of `clientSitePlan.get` contains no `"Cents"`.
  - `work package carries the sheet`: `clientWorkPackage.get` for a shared work package returns `sitePlan.schedule` and `designs` like `clientSitePlan.get`.

- [ ] **Step 2: Run them to see them fail**
  Run: `cd CRM && npx vitest run tests/sitePlanSheet.test.ts`
  Expected: FAIL (`sheet` undefined, `clientSitePlan` missing).

- [ ] **Step 3: Schema, `sheetData`, `designFiles`, `shareLink`, `clientSitePlan.get`, the `addFile` arg and the work package change**, with the signatures above. Existing callers of `clientWorkPackage.get`'s `sitePlan` (`client-work-package.tsx` `CrewPlan`) keep compiling: `SheetData.plan` is the old crew plan.

- [ ] **Step 4: Run the tests and the old site plan and work package tests**
  Run: `cd CRM && npx vitest run tests/sitePlanSheet.test.ts tests/sitePlan.test.ts tests/sitePlanLink.test.ts`
  Expected: PASS. Then `npx tsc --noEmit -p convex` from the repo root: no errors.

- [ ] **Step 5: Push to dev**
  Run (repo root): `npx convex dev --once`
  Expected: "Convex functions ready", no file-name error.

---

### Task 3: The sheet component, fills and skeleton

**Files:**
- Create: `CRM/lib/site-plan-fills.ts`
- Create: `CRM/components/site-plan-sheet.tsx`
- Create: `CRM/app/site-plan-sheet.css` (imported by the component's pages, as `site-plan.css` is)
- Modify: `CRM/components/site-plan-canvas.tsx` (optional prop `fills?: Record<string, string>` shape id → SVG pattern id, and `sizes?: Record<string, number>` drawn under the label as `AREA = 692 SF`; the patterns' `<defs>` render when `fills` is given)
- Modify: `CRM/components/skeletons.tsx` (`SitePlanSheetSkeleton`)

**Interfaces:**
- Consumes: `SheetData` (Task 2), via `FunctionReturnType<typeof api.crm.clientSitePlan.get>`.
- Produces:
  - `FILLS: { id: string; label: string; services: string[] }[]` and `fillFor(service: string | undefined): string | null` in `lib/site-plan-fills.ts`. Patterns: grass/sod "short strokes"; Decorative Rock "fine dots"; Decomposite Granite "speckle"; Pavers "brick grid"; Concrete "flat light grey"; Planting "small circles"; any other service "light hatch"; no service → `null` (outline only).
  - `SitePlanSheet(props: { sheet: SheetData; staffNote?: boolean })` in `components/site-plan-sheet.tsx`: title block (logo via `BusinessMark`'s `brandLogo`, name, phone, "Lic #license", client name, address, "SITE PLAN", "Quote #n", date via `lib/format.ts`), map, legend of the fills used, schedule tables (`table` class, `<colgroup>` 55% / 30% / 15%), north arrow, "Approximate layout, not a survey". `staffNote` shows the "Sizes appear once…" note when `sizes` is empty and the plan has areas.
  - `SitePlanSheetSkeleton()`.

- [ ] **Step 1: Write the failing test** `CRM/tests/sitePlanFills.test.ts`: `fillFor("Decorative Rock")` and `fillFor("Artificial Grass")` are different non-null ids; `fillFor(undefined)` is `null`; every `FILLS[i].id` is unique.

- [ ] **Step 2: Run it to see it fail**
  Run: `cd CRM && npx vitest run tests/sitePlanFills.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement fills, the canvas props, the component, its CSS and the skeleton.** Layout: CSS grid, map left and title block in a right column (about 220 px) on desktop; at ≤700 px one column with the title block first and the schedule last. White page, thin `--line` borders, muted fill colours; the area label stays the canvas's existing label.

- [ ] **Step 4: Run the test, typecheck and lint**
  Run: `cd CRM && npx vitest run tests/sitePlanFills.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS, no errors.

---

### Task 4: Site plan tab: Sketch / Sheet, Print, customer link, Final design card

**Files:**
- Modify: `CRM/components/site-plan-tab.tsx`
- Modify: `CRM/app/site-plan-sheet.css` (`@media print`)

**Interfaces:**
- Consumes: `api.crm.sitePlan.get` (`sheet`, `designs`, `shareToken`), `api.crm.sitePlan.shareLink`, `api.crm.opportunityPage.addFile` with `design: true`, `removeFile`, `SitePlanSheet`, `SitePlanSheetSkeleton`, the shared upload flow the Files tab uses (`generateUploadUrl` as there), `components/confirm-delete.tsx`.

- [ ] **Step 1: Sketch / Sheet switch** at the top of the tab (segmented control as used elsewhere in the app). Sheet hides the drawing tools and shows `<SitePlanSheet sheet={data.sheet} staffNote />` with **Print** (`window.print()`) and, for editors, **Copy customer link** (calls `shareLink`, copies `${location.origin}/plan/${token}`, toast "Link copied"). With no plan, the Sheet button is disabled.
- [ ] **Step 2: Final design card** under the plan in both modes: Upload (PDF or image; errors as the Files tab shows them), list of `designs` with name, by, date, View (opens `url`) and Remove (confirm-delete). Viewers see the list without Upload and Remove.
- [ ] **Step 3: Print CSS**: `@page { size: letter landscape; margin: 0.4in }`; under `@media print` hide everything but `.sps` (the sheet root); the schedule may break across pages, the title block repeats only on the first page.
- [ ] **Step 4: Check in the browser** (dev server, a dev project with a plan, a measured visit and a quote, e.g. Pomona Backyard 75VMJ9): Sheet shows fills, `AREA = … SF` on measured areas, schedules; Print preview is one landscape page (add 30 lines to a test quote to see the second page); Copy customer link copies a `/plan/` address; upload and remove a PDF in Final design; it appears and disappears on the Files tab as a plan.
- [ ] **Step 5: Typecheck and lint**
  Run: `cd CRM && npx tsc --noEmit && npm run lint`
  Expected: no errors.

---

### Task 5: Customer site plan page and work package

**Files:**
- Create: `CRM/app/(public)/plan/[token]/page.tsx` (metadata `title: "Site plan"`, `robots: { index: false, follow: false }`, `referrer: "no-referrer"`, as `w/[token]/page.tsx`)
- Create: `CRM/app/(public)/plan/[token]/loading.tsx` (renders `SitePlanSheetSkeleton`)
- Create: `CRM/components/client-site-plan.tsx` (`ClientSitePlanApp({ token })`)
- Modify: `CRM/components/client-work-package.tsx` (replace `CrewPlan` with `SitePlanSheet` plus the designs list)
- Modify: `CRM/components/skeletons.tsx` (work package skeleton's plan block becomes `SitePlanSheetSkeleton`)

**Interfaces:**
- Consumes: `api.crm.clientSitePlan.get`, `api.crm.clientWorkPackage.get` (`sitePlan: SheetData | null`, `designs`), `SitePlanSheet`, `SitePlanSheetSkeleton`.
- Produces: the route `/plan/<token>`.

- [ ] **Step 1: `ClientSitePlanApp`**: loading → skeleton; `null` → "This link is not valid." in the public pages' empty-state style; otherwise the sheet, then "Final design" with each design (image inline, PDF as a link with the file icon, as `estimate-document.tsx` lists attachments), and a Print button hidden in print.
- [ ] **Step 2: Work package**: the "Site plan" card renders `SitePlanSheet` and, under it, the designs the same way; the old `CrewPlan` function is removed.
- [ ] **Step 3: Check in the browser** at desktop and 393 px: `/plan/<token>` from Task 4, `/plan/nope` (shows "This link is not valid."), a work package link of the same project; nothing overflows sideways at 393 px; the quote link `/q/…` of the same project still shows no site plan.
- [ ] **Step 4: Typecheck, lint, all tests**
  Run: `cd CRM && npx tsc --noEmit && npm run lint && npm test`
  Expected: no new failures (the older `access.test.ts` / `invitations.test.ts` failures noted in `CRM/CLAUDE.md` may remain).

---

### Task 6: Records

**Files:**
- Modify: `CRM/docs/decisions.md` (D-209: "built on dev", what was checked)
- Modify: `CRM/docs/phases.md`, `CRM/docs/next-steps.md` section 1 (site plan sheet done; symbols next)
- Modify: `convex/README.md` (`clientSitePlan` module, `sitePlans.shareToken`, `opportunityFiles.design`)
- Modify: the header comments of `site-plan-tab.tsx` and `sitePlanView.ts` (the sheet shows measured sizes; the plan itself still never derives one)

- [ ] **Step 1: Update the four documents and the two comments.**
- [ ] **Step 2: Final message to the user** ends with: Run `npx convex deploy` so production gets the change. Code that is only on the dev deployment is not live.
