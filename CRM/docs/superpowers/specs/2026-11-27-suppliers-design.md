# Suppliers (D-139)

Date: 2026-11-27. Status: approved by the user, 2026-11-27. Built on dev the same day (see D-139).

Lines marked **(call)** were not discussed; they are the builder's proposal and can be changed.

## Intent

Purchase orders, takeoffs and stock use a real supplier list instead of typed names, starting from the client's own list in Zoho Bigin. The client asked for two things: suppliers depend on where the job is (one company has many branches), and the CRM should not suggest orders a supplier cannot fill. PRD 4.2 and 4.4 ask for supplier information, availability and lead times.

Today "supplier" is free text on materials, takeoff lines and purchase orders, and typed into the Add order form. A misspelling makes a second supplier, and nothing holds a phone number, a way of ordering or a minimum.

## Goals

- One list of suppliers per business, with what is needed to order from them.
- Each material lists the suppliers that carry it, in order of preference.
- Orders are suggested from that list and can be switched by hand.
- A draft order warns about a minimum order not reached and about items a supplier often runs out of.

## Not doing

- No distance, ZIP matching, maps service or delivery range. The person picks the closer yard or branch on the order.
- No company-with-branches structure. Each branch is its own supplier.
- Nothing is blocked by a warning.
- No automatic moving of materials between suppliers.
- No sending of orders to suppliers, no portal connection, no QuickBooks vendor sync.
- No assigning a supplier to many materials at once, unless the client asks for it (user, 2026-11-27).
- No change to Export. **(call)**

## Approaches

| | What | Trade-off |
| --- | --- | --- |
| A | One supplier per material | Simple; suppliers selling the same thing are never weighed against each other |
| **B (picked)** | A preference list per material | Fits the client's wording and data; a little more setup |
| C | Pick on every order | Nothing to suggest or warn about |

Also decided: no distance (not a PRD requirement); warn on a minimum order rather than switch supplier automatically.

## A supplier

| Field | Rule |
| --- | --- |
| Name | Required, unique in the business ignoring case and extra spaces. A branch is named in it, for example "SiteOne – Riverside" |
| Contact person, phone, email, website, address | Optional. Phone and email use the CRM's field rules (D-035, D-038) **(call)** |
| What they supply | Free text |
| How to order | Phone, Email, Portal or In person; may be unset. Portal has an optional link |
| Minimum order | Dollars; blank means none |
| Usual lead time | Days, 0 to 365; blank means unknown |
| Notes | Free text, for account numbers and the like |
| Active | Off hides it from pickers and suggestions and keeps its history |

**Screen:** Settings > Suppliers, beside Materials, built like it: searchable, paged table (Name, Supplies, Phone, How to order, Lead time, Minimum, Active), add and edit pop-up, empty state, skeleton. **(call)**

**Access (call):** the same as materials, module Preplanning: view to see, edit to add and change, full to delete. A supplier that is on a material, takeoff line or order cannot be deleted, only switched off. Minimum order and supplier prices show only to people who can see prices, and others cannot change them.

## A material's suppliers

The material form's Supplier box becomes an ordered list: add a supplier, move it up or down, remove it. Each row has that supplier's price and lead time (blank means use the usual one) and an **Often runs out** tick.

- **Suggested supplier:** the first active one on the list. A material with only one supplier therefore has it selected without anyone choosing (user, 2026-11-27), on takeoff lines, orders and Add order.
- **Price:** the row's, else the material's.
- **Lead time:** the row's, else the supplier's usual, else the material's. **(call)**
- A material with no list works as today. If it still has typed text, the form shows it with "not on the supplier list" until a supplier is chosen. **(call)**

The materials table, Stock page and searches show the suggested supplier's current name, or the typed text.

## Takeoff

A line added or refreshed takes the suggested supplier, with its price and lead time. The line editor's Supplier box becomes a picker: the material's suppliers first, then the rest; choosing one updates the line's price and lead time. Existing lines are not changed until edited or refreshed.

## Orders

- "Make orders" still makes one draft per supplier, grouped by the chosen supplier (by name for typed text; a typed name that is a supplier's joins that supplier's order, and the takeoff summary groups the same way under the current name, user 2026-11-28). Lines with none go on one draft without a supplier.
- The draft's Supplier box is a dropdown: first the active suppliers carrying every line, then the others. Switching sets each line's price and the lead time to that supplier's; a line it does not list takes the material's price. It changes the order only, not the takeoff.
- Under the dropdown: how to order (phone, email or portal link), so it can be acted on. **(call)**
- **Minimum order:** "Total $140 · $110 under their $250 minimum". If a line has no price: "Add prices to check their $250 minimum".
- **Often runs out:** a mark on each such line.
- **Expected date:** if empty when the order is placed, today plus the longest lead time on it; if no lead time is known it stays empty. Always editable. **(call on the moment it is filled)**
- An order already placed keeps its prices if its supplier is changed, as today. **(call)**
- **Add order** (Stock page) uses the same picker, with **Someone else…** to type a name for a one-off purchase. **(call)** Prices follow the chosen supplier. Choosing a material while the Supplier box is empty selects that material's supplier: its only one, or the first active one if it has several **(call for several)**. A supplier already chosen is never replaced.

## Data

- New table `suppliers`, per business.
- `materials`: optional ordered list of `{ supplierId, costCents?, leadTimeDays?, oftenOut? }`.
- `takeoffLines`, `purchaseOrders`: optional `supplierId`. The existing `supplier` text stays as the name written at the time, so renaming a supplier changes no past line or order.
- All additive. Code in `convex/crm/`; no forms table or function is touched.

## Loading the starting list

A **Load the suppliers from Bigin** button on the empty Suppliers page, like loading the material kits. It adds only names not already there, so pressing twice changes nothing. **(call)** It loads into whichever business is selected; they belong to Quality First Turf Landscape. After loading, materials, takeoff lines and orders whose typed supplier equals a name (ignoring case and spaces) are linked; the rest keep their text. **(call)**

The nine with Contact Type = Supplier are loaded. Martin Bravo (Contact Type Vendor, no company, nothing supplied) is left out. **(call)**

| Name | Contact | Phone | Email | Address | Supplies |
| --- | --- | --- | --- | --- | --- |
| Ewing Irrigation | Jarred Hutto | (951) 653-1107 | | 6479 Box Spring Blvd, Riverside, CA 92507 | (blank in Bigin) |
| California Sod Farms – Chino | | (909) 219-9059 | support@californiasodcenter.com | 7000 Merrill Ave Suite A310, Chino, CA 91710 | Sod |
| Synthetic Grass Warehouse | | (800) 730-2675 | info@sgwcorp.com | 1400 N Daly St, Anaheim, CA 92806 | Artificial grass |
| Sunturf – City of Industry | | (626) 900-9588 | info@sunturfusa.com | 17008 Evergreen Pl Unit D, City of Industry, CA 91745 | Artificial grass |
| Sunburst Building Materials – Irwindale | | (626) 446-4994 | sunburstrock2012@yahoo.com | 282 Live Oak Ave, Irwindale, CA 91706 | Decorative rock, blocks, pavers, step stones, bricks, boulders |
| Southeast Building Materials – Chino | | (909) 627-0742 | info@SouthEastProducts.com | 3990 Riverside Dr, Chino, CA 91710 | Decorative rock, blocks, pavers, step stones, bricks, boulders |
| Ontario Building Materials | | (909) 983-3066 | obminc@hotmail.com | 1360 W Holt Blvd, Ontario, CA 91762 | Decorative rock, blocks, pavers, step stones, bricks, boulders |
| O.F. Wolfinbarger Inc. | | (909) 627-7481 | ofwolfinbarger@earthlink.net | 5675 Francis Ave, Chino, CA 91710 | Mulch, decorative rock, decomposed granite, soils |
| Imperial Sprinkler Supply | Alejandro Perez | (714) 792-2920 | Alejandro.Perez@imperialsprinkler.com | 1485 N Manassero St, Anaheim, CA 92807 | Irrigation supplies, fertilizer, artificial grass, lighting |

Names are tidied from Bigin (dashes, capitals, "Irvingdale" to Irwindale, "lightning" to lighting). Imperial's contact name is read from the email address. How to order, minimum order and lead time are not in Bigin and stay blank. SiteOne is not in Bigin; the team adds its branches.

## Testing

Automated: access by level and business, hidden prices, unique names, delete refused when used, suggestion order skipping inactive suppliers, price and lead time precedence, orders grouped by supplier, switching a draft's supplier, minimum warning with and without prices, expected date, loading twice, linking typed names. In the browser on dev: add a supplier, set a material's list, make orders, switch one, place it. Production only on the user's go-ahead.
