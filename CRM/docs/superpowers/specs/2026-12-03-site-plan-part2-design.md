# Site plan, Part 2: plan areas become worksheet areas (design, 2026-12-03)

> **Superseded in part by "phase 1" (user, 2026-12-03, D-173), and built that way.** The plan gives **no size**: there is no satellite photo, the drawing is a rough map for the crew, and every size is measured on site. So a plan area joins the worksheet with its name and location only (`size` null, "from the site plan: measure it here"); `planSize`, "plan said N" and **Use the plan** below were not built. The county's lot lines for the whole neighbourhood, parcel numbers, buildings and street names were added to the plan, on the aerial photo (D-173). Everything else below stands.

Decisions: D-173 (plan areas are the worksheet's areas; copied at save; service and location set on the Site plan tab; a measured number wins). Builds on Part 1 (`2026-12-03-site-plan-design.md`) and the worksheet redesign (D-172, `2026-12-02-visit-services-design.md`, built).

## Why
The salesperson should draw each area once. Today the plan's square feet have to be typed again into the worksheet. The user also wants the plan kept on the project: a follow-up visit must not need it marked again, an edited plan should reach the next visit, and an older visit must keep the numbers it was saved (and quoted) with.

## Goals
- Each plan area can be given a **Service** and a **Location** on the Site plan tab.
- An editable visit's worksheet shows those areas under that location, with the plan's square feet, marked "from the site plan".
- Saving the visit freezes them into that visit (as any worksheet save does today). Approved or lost visits never change.
- A size measured on site (L × W, or a typed size) **wins** over the plan, and the worksheet says "measured · plan said 692".
- The Site plan tab's letters match the worksheet's (A, B, C within each location).
- Remove the unused `sitePlan.place` (Move the pin goes through `locate` since Part 1).

## Non-goals
- No change to the quote planner, takeoff, work package or `workAreasOf`: they read the saved location total, as now.
- No change to who may save, complete, approve or add a service (D-165, D-172). If plan areas bring a service that is not on the visit yet, saving is still refused for the office ("Only the assigned salesperson or an Admin can add a service.").
- Services measured by count (`usesAreaList` false: lighting, grass repair) cannot be picked for a plan area.
- No live link after save: a saved visit is updated from the plan only when someone opens and saves it again.

## Anti-goals
- A saved or approved visit's numbers changing because the plan was edited.
- Photos lost when a plan area is deleted or moved to another location.
- The customer form's estimate counted twice beside the plan's areas.

## Approaches (chosen by the user, 2026-12-03)
1. **Service and location set on the Site plan tab** (chosen); the worksheet matches by location name.
2. Linking from the worksheet ("Add from site plan"): rejected, the plan would not know what each area is for, and the salesperson links in a second place.
3. Both: rejected, two ways to do one thing.

How plan areas reach the worksheet: **copied at save** (user), not a live pointer, so each visit keeps a record of what it was quoted on.

## Data (additive)
- `siteShape` (areas only) gains `service?: string` and `location?: string` (≤ 80 characters).
- `visitSectionValidator` (schema.ts, used by `visitSheets`, `visitSheetSaves`, `opportunityVisits`) gains `planShapeId?: string` (the plan area it came from) and `planSize?: number` (the plan's square feet when last merged). A section **follows the plan** when it has `planShapeId`, no length or width, and `size === planSize`; otherwise it is **measured**.
- `sitePlan.place` and its test are removed; `api.d.ts` is regenerated.

## The merge (one pure function, `convex/crm/lib/sitePlanLink.ts`)
`withPlanAreas(areas: VisitAreaInput[], plan: { id, name, service, location, sqft }[]): VisitAreaInput[]`, applied by `opportunityVisit.tab` to each visit that is **not approved and not lost**, after `resolveVisits`. Rules:
1. Only plan areas with both a service and a location take part, in plan order.
2. A plan area joins the location with the same service (`canonicalService`) and the same name (trimmed, case-insensitive). None: a new location is added (`id` new, the location name, the service, empty installation type, product and notes).
3. In that location, the section with `planShapeId === id` is updated: following the plan → `size` and `planSize` become the plan's square feet, and an empty name takes the plan's name; measured → only `planSize` changes. No such section → one is added `{ id: planShapeId, name, length: null, width: null, size, photoIds: [], planShapeId, planSize: size }`.
4. **The customer form's estimate:** a location that has no `sections` of its own (from the form, or saved before areas) and now receives plan areas drops its old single size: the plan's areas replace it.
5. A section whose plan area was deleted, untagged or moved elsewhere: with no photos and not measured, it is removed; otherwise it stays as an ordinary area with its link cleared (nothing is lost).
6. Locations are never removed by the merge.
`saveSheet` needs no new rule: the merged areas arrive in its `areas` as today, and `withSectionTotals` keeps `planShapeId` and `planSize`.

## Screens
**Site plan tab, area list** (letters by location, like the worksheet):
```
Areas
 Front Yard · Artificial Grass
  A [Lawn       ] [Artificial Grass ▾] [Front Yard  ▾]   692 sq ft
  B [Side strip ] [Artificial Grass ▾] [Front Yard  ▾]   160 sq ft
 Not on the worksheet yet
  C [           ] [Service ▾]          [Location ▾]      410 sq ft
```
- Service: the area services (`services` filtered by `usesAreaList`). Location: the names already used for that service on the plan and on the latest editable visit's worksheet, plus **New location…** (a text box).
- On the map, a tagged area's label reads "Front Yard A · 692 sq ft"; an untagged one "C · 410 sq ft" (letters for untagged areas continue after the tagged ones).
- At phone width each row stacks: letter and name, then the two dropdowns, then the size.

**Worksheet (Visit tab), an area from the plan:**
```
 A  [Lawn      ]  L [  ] × W [  ] = 692 sq ft   from the site plan        [▣ +]
 A  [Lawn      ]  L [30] × W [22] = 660 sq ft   measured · plan said 692  Use the plan   [▣ +]
```
- Typing L × W or a size makes it measured; **Use the plan** puts the plan's number back.
- A visit whose shown areas differ from its last save because of the plan shows one line above its services: "Updated from the site plan. Save to keep it." (only on editable visits that have been saved before).
- Read-only view: "from the site plan" or "measured" as plain text after the size.

## Tests
- `sitePlanLink` (pure): joins an existing location by name and service; makes a new location; follows a plan change; a measured section keeps its size and gets the new `planSize`; replaces the form's estimate; a deleted plan area's section is removed when empty and kept (unlinked) with photos or measured; count services are ignored.
- Backend: `sitePlan.save` takes service and location and refuses names over 80; `opportunityVisit.tab` shows plan areas on an open visit and not on an approved one; `saveSheet` freezes them (a later plan edit leaves the saved row as it was); the office is refused when plan areas bring a new service.
- Browser on dev: tag two areas, open Visit, see them with sizes, save; edit the plan, the saved visit's quote numbers do not change; a follow-up visit shows the new numbers; measure an area and see "plan said".

## My calls (for the user to check)
- Letters on the plan follow the worksheet (per location), not one A, B, C across the whole plan; untagged areas are lettered after them.
- The customer form's single estimate for a location is replaced once plan areas join it.
- Matching by location name is case-insensitive and ignores extra spaces.
- The merge happens when the Visit tab is read, so nothing is written to a visit until someone saves it.
