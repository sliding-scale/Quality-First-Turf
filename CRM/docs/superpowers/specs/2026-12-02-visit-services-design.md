# Visit worksheet by service, with areas A, B, C (design, 2026-12-02)

Decisions: D-169 point 2 (the client's ask), D-172 (Add a service: salesperson and Admins, logged; the forms' layout copied into Launchpad). Due Friday 2026-12-04.

## Why
On the 2026-12-01 call Sal and May asked for the consultation worksheet to match how they work on site: one service ("Front Yard Artificial Grass") made of several areas they label A, B, C on their hand-drawn site plan, each measured and photographed on its own, with the service adding them up. Today a work area on the Visit tab holds one size and one set of photos, so a yard of three shapes needs three work areas or a sum done by hand.

## Goals
- The worksheet reads **by service**, like the live forms app's sales visit (`forms/components/on-site-visit.tsx`, "Services to verify"): one card per service, the service's locations inside it, and each location's **areas A, B, C**.
- Each area has: a letter (A, B, C, given in order), an optional **Area name**, **L**, **W**, **Total SF** (L × W, or typed for an odd shape) and its **own photos**.
- Each location shows its total, and each service card shows the service total.
- Labels: the location's "Name" field is **Location**; the bottom button is **Add a service**.
- **Add a service** lists the services not on the visit yet; picking one adds its card with its questions (installation type, product, location, areas) inside the worksheet. Only the visit's assigned salesperson and Admins may add a service; each addition is logged on the project's Activity.

## Non-goals
- The live forms app is not changed (CRM rule; D-167's sync stays unbuilt).
- No change to the quote planner, takeoff or work package logic: they keep reading one size per work area.
- The site plan drawing (D-171, paused).
- The service-specific question sets and photo options Mayelin owes (D-169): added when they arrive.

## Anti-goals
- Losing anything already saved: every existing visit, approved or not, must read the same and keep its photos.
- A salesperson unable to finish a visit on a phone at 360 px.

## Approaches (the user chose the first, 2026-12-02)
1. **Copy the forms' sales-visit layout into Launchpad's worksheet** (chosen): everything stays in Launchpad's data; Add a service asks the service's questions inline, as the forms do with "Add a service the customer skipped".
2. Send the person to the live forms app to add a service: rejected because its saves go to the forms' own tables, which Launchpad's worksheet does not read (D-167 not built), it ends with a Jobber quote (Jobber is ending, D-123), and its photos are per service, not per area.
3. Send the person to Launchpad's New Request flow in an edit mode: dropped with approach 1, which asks the same questions without leaving the visit.

## Data (additive only)
A work area row (`visitSheets.areas[]`, `visitSheetSaves.areas[]`, `opportunityVisits.areas[]`) is one **location of one service**: `label` (Location), `service`, `installType`, `product`, `notes`, `photoIds`. It gains:

```
sections?: { id: string; name: string; length: number | null; width: number | null; size: number | null; photoIds: Id<"_storage">[] }[]
```
- The letter is not stored: it is the section's position (A = first). Removing B makes C the new B, as on paper.
- `size` is L × W rounded to a whole foot when both are given, else what was typed (sq ft, or lin ft for a turf strip, as the forms do with `grassUsesLinearFeet`).
- **On save the server sets the row's own `quantity`** to the sum of its sections' sizes and its `length`/`width` to null, so the quote planner, takeoff and `workAreasOf` read the total as before. `readAreas` returns the row's photos **plus** every section's photos, so quote line photos (`linePhotos.ts`, `draftFromVisit.ts`) keep working.
- Rows saved before this have no `sections`. The worksheet shows them as one area A made from their length, width, quantity and photos; the next save writes them as a section. No backfill.
- Limits: up to 26 areas per location (A to Z), each with up to `MAX_PHOTOS` photos; names up to 80 characters. Checked in `checkVisit`.

## Screen
```
▾ [icon] Artificial Grass                              2 locations · 1,050 sq ft
    Front Yard · Budget Friendly · Players Choice                      640 sq ft
      Location [Front Yard    ]   Installation type [..▾]  Product [..▾]
      A  [Lawn      ]  L [20] × W [16] = 320 sq ft   [▣ ▣ +]
      B  [Side strip]  L [40] × W [ 4] = 160 sq ft   [▣ +]
      C  [          ]  L [  ] × W [  ] = [160]       [+]
      + Add area                                   Total 640 sq ft
      Notes [...]
    + Add another location
▸ [icon] Pavers                                                     410 sq ft
Add-ons (as today)
+ Add a service      → a list of the services not on this visit
```
- Cards follow the forms' order (`orderServices`) and icons; each card opens and closes on its own (as work areas do today). Locations and areas use the CRM's own styles (`vz-*` in the Visit tab), not the forms' palette.
- At phone width each area is a stacked block: letter and name on one line, L × W = SF on the next, photos under it.
- Read-only view (approved, or view-only users): the same grouping as plain text with photos.
- Add a service: the services from `services` (discovery.ts) not on the visit. Picking one adds its card with one empty location open. Installation type and product are the same dropdowns as today (`installTypes`, `productNames`). A service measured by count rather than area (`usesAreaList` false: lighting, grass repair and replacement) shows one Quantity field instead of areas, as today's "Or total".
- Removing a whole service or location stays on the worksheet, for whoever may save it.

## Who may add a service (D-172)
- "Adding a service" = a save whose areas include a `service` that the visit's previous save (or, before the first save, the customer form's services) did not have. Another location under a service already there is not a new service.
- The server (`saveSheet`) refuses such a save unless the caller is assigned to the visit, is the project's salesperson, or is an Admin ("Only the assigned salesperson or an Admin can add a service."). The office can still correct a completed visit's existing services.
- The UI hides Add a service from anyone else.
- Each added service writes one Activity entry on the project: "Service added on site: Pavers", by that person, at that time (`logActivity`).

## Left to the builder
- Component split (the visit card is already 430 lines: a `visit-services.tsx` for the cards is expected), CSS, skeleton (D-034: the Visit tab skeleton gains the service-card shape).
- Tests: `checkVisit` with sections, the quantity sum written on save, photos returned by `readAreas`, the add-a-service refusal for the office and an unassigned user, the Activity entry, an old row read as area A.
- Check at 390 px and 360 px, hover states (D-035), red invalid fields on submit (D-035), motion (D-037).

## My calls (for the user to check)
- Letters come from the order and are not stored.
- A new location under an existing service is not "adding a service".
- Notes, installation type and product stay on the location, not on each area.
- Saving the worksheet does not change the project's customer-form answers on the Overview.
- A customer-form yard arrives as one location with one area A holding the form's total (the form's own sections are kept in its answers, not in the `workAreas` rows Launchpad reads).
- "The services the visit had before" = what the server would show for that visit before this save: its own last save, else what it is pre-filled from (the visit before it, or the customer form).
