# Visit worksheet by service, with areas A, B, C: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Visit tab's worksheet groups work by service; each location of a service holds areas A, B, C with their own size and photos; Add a service is limited to the salesperson and Admins and logged.

**Architecture:** Additive `sections` on the existing work-area objects (one area object = one location of one service). The server writes each location's total into its existing `quantity` so the quote, takeoff and work package read it unchanged, and every place that reads `photoIds` also reads the sections' photos through one helper. The UI regroups the flat list by service in a new `visit-services.tsx`.

**Tech Stack:** Next.js 16 / React 19 (CRM), Convex (`convex/crm`), vitest + convex-test (`CRM/tests`).

**Spec:** `CRM/docs/superpowers/specs/2026-12-02-visit-services-design.md`

## Global Constraints
- Schema changes are additive only (`v.optional`); no forms table or forms code is touched.
- Copy: field "Location" (was "Name"); button "Add a service"; refusal "Only the assigned salesperson or an Admin can add a service."; Activity title "Service added on site: <service>".
- Areas are lettered by position: A = first; at most 26 per location; area names up to 80 characters; up to `MAX_PHOTOS` (20) photos per area.
- Size = L × W rounded to a whole foot when both are given, else the typed size.
- CRM UI rules: tokens only (D-117), hover states (D-035), red fields on submit (D-035), motion 120–260 ms (D-037), skeleton (D-034), phone at 390 and 360 px.
- Run Convex from the repo root; push to **dev** only (`npx convex dev --once`). Never deploy.

## Review Focus
- An old row with no `sections` but a length × width: shown as area A with that size, and saving it unchanged keeps the same quantity. (Task 1 test `old row reads as area A`.)
- A photo moved from the location to an area, or an area removed: its photo is not deleted while a section still uses it. (Task 1 test `section photos count as in use`.)
- The office correcting a completed visit with a service already there is not refused. (Task 2 test.)
- A location whose areas all have no size: quantity stays null, not 0. (Task 1 test.)
- A count-measured service (lighting, grass repair/replacement): no areas, Quantity field kept. (Task 3 manual check.)

---

### Task 1: Sections in the data, totals and photos on save

**Files:**
- Modify: `convex/schema.ts` (`visitSheets`, `visitSheetSaves`, `opportunityVisits` area objects)
- Modify: `convex/crm/lib/visitData.ts`
- Modify: `convex/crm/opportunityVisit.ts` (`areaV`, `withPhotoUrls`, `photosInUse`, photo checks, `dropped`, normalise before saving)
- Modify: `convex/crm/lib/draftFromVisit.ts` / `visitQuote.ts` only if they read `area.photoIds` without `readAreas`
- Test: `CRM/tests/visitSections.test.ts`

**Interfaces:**
- Produces (in `visitData.ts`):
  - `type VisitSection = { id: string; name: string; length: number | null; width: number | null; size: number | null; photoIds: Id<"_storage">[] }`
  - `VisitAreaInput.sections?: VisitSection[]`
  - `MAX_SECTIONS = 26`
  - `areaLetter(index: number): string` ("A" for 0)
  - `sectionSize(s: { length: number | null; width: number | null; size: number | null }): number | null`
  - `withSectionTotals(a: VisitAreaInput): VisitAreaInput`: with sections, sets `quantity` = sum of sizes (null if none), `length` = `width` = null; without, unchanged.
  - `allPhotoIds(a: { photoIds: Id<"_storage">[]; sections?: { photoIds: Id<"_storage">[] }[] }): Id<"_storage">[]` (own first, no duplicates)
  - `sectionsOf(a: VisitAreaInput): VisitSection[]`: the sections, or for an old row one section `{ id: "A", name: "", length, width, size: quantity, photoIds }`.
- `tab` and `saves` return each area with `sections: { id, name, length, width, size, photos: { id, url }[] }[]` (from `sectionsOf`), and the area's own `photos` as today.

- [ ] **Step 1: Write failing tests** in `visitSections.test.ts`:
  - `withSectionTotals` sums `[20×16, 40×4, size 160]` to quantity 640 with length/width null; all-empty sections give quantity null.
  - `checkVisit` refuses 27 sections ("A location can have up to 26 areas."), a section name over 80 characters, a section with only length, and over 20 photos in a section.
  - `saveSheet` with sections stores quantity 640 and `tab` returns three sections with sizes 320, 160, 160.
  - `old row reads as area A`: an area saved with length 10, width 12, no sections → `tab` shows one section, size null from quantity null but length 10 and width 12; saving it back as that section stores quantity 120.
  - `section photos count as in use`: a photo in a section survives a save that removes it from the location's own photos; removing the section deletes it.
  - Approving a visit with section photos gives the drafted quote line `visitPhotoIds` containing them.
- [ ] **Step 2:** Run `cd CRM; npx vitest run tests/visitSections.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add the schema field and the `visitData.ts` exports; `checkVisit` checks sections (letters by position, `MAX_SECTIONS`, name length, L/W pair, positive numbers, `MAX_PHOTOS`); `readAreas` uses `allPhotoIds`; `saveSheet` maps areas through `withSectionTotals` before storing and checks every photo in `allPhotoIds`; `photosInUse`, `dropped` and `withPhotoUrls` use `allPhotoIds`/sections.
- [ ] **Step 4:** Run the test file. Expected: PASS. Run `npx vitest run tests/visitFlow.test.ts tests/projectVisit.test.ts`. Expected: PASS.
- [ ] **Step 5:** `npx convex dev --once` from the repo root. Expected: schema pushed to dev with no validation error.
- [ ] **Step 6:** Commit `feat(crm): areas A, B, C inside each work area (sections)`.

### Task 2: Add a service: who, and the log

**Files:**
- Modify: `convex/crm/lib/visitRights.ts`
- Modify: `convex/crm/opportunityVisit.ts` (`saveSheet`, `tab`)
- Test: `CRM/tests/visitSections.test.ts`

**Interfaces:**
- Produces: `ADD_SERVICE_REFUSAL = "Only the assigned salesperson or an Admin can add a service."`; `addedServices(before: { service: string }[], after: { service: string }[]): string[]` (services in `after`, non-empty, not in `before`, in order, no duplicates); `mayAddService(userId: string, roles: readonly string[], visit: { assigneeIds: readonly string[] }, project: { salespersonId?: string } | null): boolean`.
- `tab` visits gain `canAddService: boolean` (= `canSave && mayAddService(...)`).

- [ ] **Step 1: Write failing tests:**
  - `addedServices([{service:"A"}],[{service:"A"},{service:"B"},{service:"B"},{service:""}])` → `["B"]`.
  - On a completed visit the office saving a new service is refused with the refusal text; the office saving a changed size on an existing service is accepted.
  - The assigned salesperson and an Admin (on a completed visit) may add a service; each added service writes one Activity "Service added on site: Pavers" by that person.
  - `tab` gives `canAddService` true for the salesperson, false for the office.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3:** In `saveSheet`, after the existing rights checks: `added = addedServices(before[at].areas, a.areas)`; refuse when `added.length > 0` and not `mayAddService`; after saving, one `logActivity` per added service.
- [ ] **Step 4:** Run the file and `tests/visitRights.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crm): adding a service on a visit is for the salesperson and Admins, and is logged (D-172)`.

### Task 3: The worksheet by service

**Files:**
- Create: `CRM/components/visit-services.tsx` (service cards, locations, areas, Add a service)
- Modify: `CRM/components/visit-card.tsx` (uses it; drafts carry sections; `asInput` sends sections)
- Modify: `CRM/components/visit-saves.tsx` (shows the same grouping read-only)
- Modify: the Visit tab stylesheet holding `vz-*` rules; `CRM/components/skeletons.tsx` (Visit tab skeleton gains service cards)

**Interfaces:**
- Consumes: Task 1's `sectionsOf`, `areaLetter`, `MAX_SECTIONS`, area `sections` from `tab`; Task 2's `canAddService`; `orderServices`, `serviceLabel`, `services`, `installTypes`, `usesAreaList` from `convex/shared/discovery.ts`.
- Produces: `VisitServices({ drafts, editable, canAddService, attempted, busy, onChange, onPhotos })` where a draft area carries `sections: { id; name; length: string; width: string; size: string; photos: Photo[] }[]`.

- [ ] **Step 1:** Build the cards as in the spec's sketch: group drafts by `service` in `orderServices` order (blank service last as "Service not chosen"); each location has Location, Installation type, Product, areas table (letter, name, L, W, Total SF auto when both given else typed, photos), "+ Add area", location total, Notes; "+ Add another location"; card header shows the service total. A location with `usesAreaList(service, installType)` false shows the single Quantity field instead of areas.
- [ ] **Step 2:** "+ Add a service" (shown only when `editable && canAddService`) opens a list of `services` not on the visit; picking one adds a location of that service, open.
- [ ] **Step 3:** Red-on-submit for a section with only L or W and for a location without a name; first bad field focused and its card opened.
- [ ] **Step 4:** Read-only view and `visit-saves.tsx` show the same grouping with photos.
- [ ] **Step 5:** `cd CRM; npx tsc --noEmit; npm run lint`. Expected: no errors.
- [ ] **Step 6:** In the browser on dev (`npm run dev` in `CRM`): add a service, three areas with photos, save, reload: totals and photos stay; the quote drafted on approval has the total and photos; an older visit shows area A. Check 390 and 360 px and hover states.
- [ ] **Step 7:** Commit `feat(crm): the visit worksheet by service with areas A, B, C (D-169)`.

### Task 4: Wrap up

- [ ] **Step 1:** `cd CRM; npm test`. Expected: only the 27 older failures (`access`, `invitations`).
- [ ] **Step 2:** `npm run build` in `CRM`. Expected: success.
- [ ] **Step 3:** Record in `CRM/docs/decisions.md` (D-172 built on dev, what was checked), tick `CRM/docs/phases.md`, update `CRM/docs/next-steps.md` item 2.
- [ ] **Step 4:** Commit `docs(crm): visit by service built on dev`.
