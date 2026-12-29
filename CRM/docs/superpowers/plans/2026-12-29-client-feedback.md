# Plan: Sal's and May's feedback of 2026-12-29 (D-259)

Status: planned, nothing built. Work on **dev**; production only with the user's go-ahead. Design rule for every step: copy Jobber's version (read it in the browser, D-068); where D-166 blocks Jobber's behaviour, D-166 gives way (D-259).

Order: the wrong-lot bug first (it gives wrong plans on production today), then May's bulk import (she is blocked), then the quick fixes, then the larger pieces. Items 8 and 10 wait for Sal's answer.

## 1. Site plan picks the neighbour's lot (item 9)
**Cause (checked live):** Riverside's `street_number` is an integer field; `situsUrl` sends `street_number='1677'`, the county answers 400, `pickSitus` reads the error as "no lot" and the plan falls back to the Census point (interpolated, about 15 to 30 m off), which lands on the next lot. San Bernardino and Orange have no address fields, so they always use the Census point.
1. `convex/crm/lib/sitePlanSources.ts`: give each layer's `situs` a `numberType: "text" | "integer"`; Riverside is integer (house number must be digits, sent unquoted; a number like `12A` skips the address lookup). Use the separate `street_type` so "Trails" vs "TRL" cannot matter (match on the name only, as now).
2. Treat an ArcGIS `{"error": ...}` answer as a failure, not "no lot", and log it, so the next county change is noticed.
3. A better point where the county has no addresses: before the Census point, ask OpenStreetMap for a building tagged with this house number and street (`addr:housenumber`, `addr:street`) near the point; when found, use its centre. Census stays the fallback.
4. **Safety net in the UI, for any county:** "This isn't the right lot? Tap the right one." On the Plan view, the neighbouring lots (already loaded) can be tapped to make one the property (confirm dialog; the house is re-picked inside it; drawn areas and items stay where they are and anything outside the new lot is listed, not deleted). Stored as `lotSource: "address" | "point" | "chosen"`; a lot found from the point only shows a small "Check the lot" note until someone confirms or changes it.
5. Tests first (`CRM/tests/sitePlanSitus.test.ts`): Riverside URL has an unquoted number; an error answer is a failure; the OSM house-number match. A live check script per county (LA 20 Old Wood Rd, Riverside 1677 Constant Trails) run by hand.
6. **Production data:** plans located before the fix keep their lot. After deploy, list production plans whose lot came from the point in Riverside and press Locate again on each (or a one-off action), with the user's go-ahead.

## 2. Bulk adding for materials and kits (May)
Products & Services already have More Actions › Import CSV (D-254 area); May found it. Materials and kits have none.
1. Check Jobber's Products & Services import screen in the browser and copy its flow and wording.
2. Materials page › More Actions: **Import CSV**, **Download sample file**, **Export CSV**, same pattern as `catalogue-page.tsx` (read here, dry run, batches, every bad row reported with its reason, CRM rule 6). Columns: name, unit, cost, supplier, category, notes, and the formula fields the material uses.
3. Kits: Import CSV with one row per kit material (kit name, material name, formula, waste %); rows sharing a kit name make one kit; a material not found is a reported row error.
4. Backend: `materials.importBatch`, `materialKits.importBatch` with `requireModule`, validators, duplicate names updated or skipped by a choice on the dry run (Jobber's behaviour decides the default).
5. Tests: dry-run validation, duplicate handling, a kit referring to a missing material.

## 3. Link a kit to a product (May)
1. A product gets **Default kits** (edit dialog in Products & Services): additive field or a small link table `catalogueKits` (product, kit, which measurement the line's quantity is).
2. The Takeoff tab (D-159) fills those kits in by itself for each approved-quote line of that product; they can still be removed or changed per line.
3. Tests: line with a linked product gets its kits sized from the quantity; removing one is kept.

## 4. Quick fixes
- **"On a home" picture (item 3):** `OpenImageLink` in `components/intake/sections.tsx` opens an in-page full-screen viewer (close button, Esc, back gesture closes it) instead of `target="_blank"`. Check in the installed home-screen app.
- **Phone skips a digit (item 5):** while typing, keep what is typed (digits only, as D-038); format to (555) 123-4567 when the field loses focus. `formatPhone`/`phoneInput` live in `convex/shared/discovery.ts`, used by the live forms app too: change only the CRM's field component, not the shared helpers, unless the user approves a forms change. Try on a real iPhone.
- **Questions open by default (item 6):** in New Request and Add a service, every chosen service's fold starts open.
- **Add-on price per unit (item 7):** each add-on shows "+$0.85 / sq ft" from its price-list item. If an add-on has no price-list item, it shows nothing (list which ones on dev).
- **Client search off the customer's page (item 4):** New Request's first page drops "Find an existing client". On save, the client is matched by email, then phone, in that business; a match puts the request on that client and the request page says "Added to existing client X"; no match creates a new client as now. Staff who want to pick a client first use Requests › New Request (the Jobber-style form), which keeps its search. Backend check stays: the search query is staff-only already.

## 5. Name box suggests products, then asks the service's questions (item 1)
1. In `request-lines.tsx` and `quote-lines.tsx`, typing in Name lists matching price-list items (Jobber's behaviour: a dropdown under the field, keyboard and tap). Picking fills name, price, description; free text still allowed.
2. When the picked item belongs to a service that has questions (the customer form's services), a dialog asks that service's questions (the same components as New Request's Questions step) and stores the answers on the request, as New Request does.
3. Tests for the matching; browser check on a phone width.

## 6. A quote without a project (item 2, D-166 gives way)
1. New Quote: the Project field offers the client's projects plus **"New project (from this quote)"**, the default when the client has none. Saving creates the project (Sales pipeline, the quote's stage) and the quote on it, as Jobber makes a quote with no request.
2. The approved-visit rule no longer blocks making or sending a quote; the "Fill from the site visit" button still needs a visit. Recorded as D-166 superseded where it conflicts.
3. Check what else read D-166 (Closed Won guards, `quoteDraft.ts`, the Visit tab's "Approve and draft quote") and keep those working.

## 7. Waiting on Sal
- **Item 8:** does "off version" mean a PDF or an offline version? Planned answer either way: a Quote card on the project page with **Send to client** and **Show / Download PDF**; "offline" would need more.
- **Item 10:** what changes to how the site plan items show did he ask for? Nothing beyond the grouping by type (D-231, live) is on record.

## Release
Each step: tests, `npx tsc --noEmit`, lint, build of both apps where shared code changed, a browser check on dev at phone width, then the user's go-ahead for production.
