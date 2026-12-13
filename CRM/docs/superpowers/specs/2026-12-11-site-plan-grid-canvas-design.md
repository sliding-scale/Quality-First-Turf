# Site plan: the grid canvas (D-220)

Status: approved and built on dev, 2026-12-11; a builder's read-through is answered in it. Builds on the plan sheet (D-218, D-219, spec `2026-12-09-site-plan-sheet-design.md`).

## Why
Sal wants Launchpad's site plans as close as possible to the client's "Orange Plant and Light Design" PDF. The sheet now has the PDF's pages, fills and schedules, but its plants, trees and lights can only come from quote lines, and nothing can be placed on the plan. The user wants the whole property on a grid canvas, drawn to scale in feet, where items are dragged and dropped with precision (snapping and nudging), and each placed item counted into the page schedules the way the PDF counts its symbols (user, 2026-12-11).

## Decided by the user
- **A grid canvas of the property replaces the Sketch** on the Site plan tab (D-220).
- **The old Sketch stays available as a fallback** in case the new one goes wrong (D-220).
- **Placed items are counted:** each is a real item, and each sheet page's schedule counts the items placed on it. Later the counts may check the quote or fill the crew's material list (D-220).
- **Approach 1:** the canvas grows out of the drawing code we already have (our own SVG), not a canvas library (Konva, Fabric.js) or an embedded whiteboard (tldraw, Excalidraw) (D-220, user, 2026-12-11).
- Not CAD: no free-form drafting of walls, curves or dimensions (D-218). The plan still never sets a size on the sheet: the AREA labels keep coming from the visit worksheet (D-173, D-218).

## Goals
1. The property alone (lot line with its side lengths, house, areas, driveway, property line) on a grid in feet, with smooth zoom and pan, on desktop and on a phone.
2. Items dragged from a panel onto the grid and placed exactly: snapping, nudging, typed position and rotation, a row tool for hedges, copy and paste, multi-select, undo and redo.
3. Every placed item counted: page 1 counts all of them; each place's page counts the items on that place.
4. The old Sketch one click away, on the same plan, losing nothing.

## Non-goals
- Wire and conduit pages, and the PDF's "Option 1 / Option 2" alternatives.
- Checking the quote against the counts, or filling the crew's material list from them (later, as decided).
- Prices on the canvas or the sheet.
- Drawing curves or arcs (a curved bed is still drawn freehand or corner by corner).

## Anti-goals (a failure even if it works)
- The editor and the printed sheet showing the same plan differently.
- A plan saved in the grid canvas that the old Sketch cannot open, or a save from the old Sketch that drops the placed items.
- A canvas that works with a mouse but not with a finger.

## Approaches (picked: 1)
1. **Grow our own SVG drawing (picked).** Switch the drawing to feet, add the grid, smooth zoom, items, snapping, nudging and measurements. No new package; the sheet uses the same symbol drawings, so screen and paper match; the old Sketch keeps its own code for the fallback; touch already works. Costs: we write the rotate handle and box-select ourselves.
2. **A canvas library (Konva, Fabric.js).** Handles and hit-testing come built in. Rejected: it draws pixels, so the sheet would be a second drawing of every symbol and could drift from the editor; a print of a canvas is soft; another large package; touch to tune again.
3. **An embedded whiteboard (tldraw, Excalidraw).** Fastest polished canvas. Rejected: its own look and file format, counting per page and printing to our sheet would fight it, and tldraw needs a paid licence for business use.

## The design

### Where it lives
The Site plan tab's **Sketch** view becomes the **grid canvas**. The view switch reads **Plan / Sheet**. Locating the property from the address works as now (the first visit still finds the lot and house from the county map and OpenStreetMap).
**Final design** (changed by the user, 2026-12-13): there is no Final design card under the plan any more. **Upload final design** sits at the top right of the Site plan header, beside the Plan / Sheet switch, in both views, for people who can edit (a PDF or pictures, several at once, stored as before). The uploaded designs are listed under the sheet in the **Sheet** view, each with a remove button for editors (confirmed). With no plan yet the tab still offers Upload final design and lists what was uploaded.

### Coordinates
Everything is still stored as latitude and longitude, exactly as today, so the old Sketch, the sheet, the customer link and the crew page read it unchanged. The canvas converts to feet around a local origin (the lot's middle, or the located point without a lot): x east, y south, using the local scale at that latitude (exact to a fraction of an inch across a lot). A pure helper converts both ways and is tested for round trips.

### What the canvas shows
- The lot line, its side lengths ("125'"), the house, the areas with their material fills (the sheet's fills), the driveway, the property line, and the placed items drawn at their real size.
- No neighbouring lots, buildings or streets, as on the sheet (D-219). A **Neighbours** toggle shows them faintly for finding your way; it is off by default.
- **The grid:** a line every 1 ft, a stronger line every 5 ft and a darker one every 10 ft. Lines that would be closer than 6 screen pixels are left out, so zooming out shows only the 5 ft or 10 ft lines.
- **North up** by default, with a north arrow. **Square to lot** turns the view (only the view, not the data) so the lot's longest side is level, and the grid turns with it; **North up** turns it back. Snapping and nudging follow the grid as shown.
- A scale bar and the pointer's position in feet. The scale bar lies on the grid (user, 2026-12-13): bottom left, its left end on a vertical grid line, a whole number of the finest squares drawn long, a tick at each grid line it crosses, labelled with its length only ("50 ft", changed by the user on 2026-12-13). It follows the grid as the view pans, zooms and turns. The pointer's position is at the bottom right.

### Zoom and pan
Smooth zoom from the whole lot to about 1 in per screen pixel: mouse wheel and trackpad pinch (zooming at the pointer), two-finger pinch on a phone, + and − buttons, and **Fit property**. Pan by dragging empty ground with the Select tool, by two fingers on a phone, or by the space bar with a mouse. The old Sketch's four zoom steps stay only in the old Sketch.

### Tools (left toolbar; on a phone a row above the canvas)
Changed by the user after seeing it (2026-12-13): the Item, Row, Measure, Driveway and Property line tools are gone. The toolbar is:
- **Select** (V): tap or click to select; drag to move; Shift adds to the selection; drag on empty ground with Shift (or a long press on a phone) draws a selection box.
- **Area** (A): corner by corner, as today. **Freehand** (F): as today.
- **Undo, Redo, Copy, Paste, Snap**, then **Clear everything**: it removes every area, driveway, property line and placed item (the lot line and the house stay) after a confirmation ("Clear the whole plan?", saying how many areas and items go and that Undo brings them back). It is one Undo step and saves itself. Not shown to people who cannot edit.
- **Placing items** has no tool button: pick an item in the panel, then tap where it goes (each tap places another; Esc, Select or tapping the picked item again ends it), or drag it from the panel with a mouse (only its symbol follows the pointer).
- Driveways and property lines already on a plan still show, can be selected, moved and deleted, and keep their rows in the Areas list; new ones are not drawn.

**Nothing outside the property lines** (user, 2026-12-13). With a lot line, every point the editor makes or moves stays inside it: an area's corners while drawing, freehand points, a dragged corner, an item tapped, dropped or typed in stop at the nearest point on the lot line; moving, nudging, pasting and duplicating are cut short, the same for every point, so the first point to reach the line stops there and shapes keep their form. Something already outside may come in but not go further out. With no lot line there is no limit.

### Precision
- **Snap**, on by default with a toggle (and held Alt/Option to skip it for one move): to the grid (1 ft, or 1 in when zoomed in far enough that inches are 6 pixels apart); to the corners and edges of the lot, the house, the areas and the driveway within 8 screen pixels; to the centres of other items in line (a thin guide line shows the alignment). Corners and edges win over the grid.
- **Nudge** the selection with the arrow keys: 1 ft; Shift + arrow 5 ft; Alt/Option + arrow 1 in. On a phone, an arrow pad in the item panel does the same.
- **Typed values** in the item panel: an item's position as feet and inches from the lot's reference corner (the corner nearest the top left of the north-up view, marked on the canvas) and its rotation in degrees. An area's side lengths are **shown only**, never typed: an area is reshaped by dragging its corners (with snapping and nudging), so the plan still sets no size. *(My call.)*
- **Measurements while drawing:** each side's length and the area in square feet show beside the shape as a guide, marked "≈ drawn". They are not saved and do not reach the sheet, which keeps the worksheet's measured sizes (D-173, D-218). *(My call; the user can choose to print drawn sizes instead.)*
- **Rotate** an item with a handle above it (snapping to 15° steps unless Alt/Option is held) or by typing. Items do not resize: each draws at its own real spread from the item list. *(My call: a 15 gal shrub is the size the list says.)*
- Copy (Ctrl/Cmd+C), paste (Ctrl/Cmd+V, offset 1 ft east and south, less near the lot line so no copy lands outside it), duplicate (Ctrl/Cmd+D, the same offset), delete (Delete/Backspace), undo and redo (Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z), all also as buttons.

### The item panel (right column, as the areas list today)
- The items to place, each with how many are on the plan beside it ("× 64", changed by the user on 2026-12-13; there is no separate "Placed items" list). The count selects every copy on the plan. Placed items that are no longer offered (inactive) follow at the end, marked inactive, with their count. A person who cannot edit sees only the placed items. Then the plan's areas (as now).
- With an item selected: its name, size, place, position, rotation, the nudge pad, Duplicate and Delete. With several selected: how many, and Delete, Duplicate and nudge for all.
- **Place:** an item's place is worked out each time from the area it stands in (Front Yard, Back Yard), so renaming an area's place moves its items with it; it is not stored. An item outside every area may be given a place by hand, chosen from a dropdown of the places the plan's areas already use (no free text, so no page without areas); that choice is stored on the item. With none it is counted on page 1 only. A place's page is fitted around its areas and its items. *(My calls.)*

### The item list (Settings > Site plan items)
A list each business edits itself (golden rule D-091, step 3), because the launch catalogue has no plant varieties.
- Each item: **name** ("Eugenia"), **botanical name** ("Eugenia myrtifolia", optional), **size** ("15 gal", "24 in box", free text), **kind** (shrub, tree, palm, groundcover, path light, bullet light, well light, transformer, feature), **symbol** (picked from a built-in set drawn in our own SVG: round shrub, spiky shrub, flowering shrub, hedge plant, vine, tree canopy, olive-style canopy, fan palm, star palm, path light, bullet light, well light, transformer, fountain, boulder), **colour** (from a fixed palette of greens, reds, purples, yellows and greys), **spread** in feet (how big it draws; lights have a fixed symbol size), an optional **photo** (shown on page 1, as the PDF's plant photos), and **active** (inactive items leave the panel but stay on plans that use them).
- **Pending selection** is an item like the others, so a spot can be placed before the plant is chosen, as the PDF does; the schedule prints it in red, as the PDF does.
- Starts with every item in the Orange PDF (the client's file, read on 2026-12-09), added the first time someone opens the page, as Disclaimers are (D-075). The kinds follow the PDF's own schedules; spreads are typical sizes, editable:

| Name | Botanical | Size | Kind | Symbol | Spread |
| --- | --- | --- | --- | --- | --- |
| Cordyline | Cordyline minalis 'Red' (Ti plant) | 5 gal | shrub | spiky shrub, deep red | 3 ft |
| Lilyturf | Liriope gigantea (Big blue lilyturf) | 5 gal | shrub | round shrub, teal | 2 ft |
| Photinia | Photinia fraseri | 15 gal | shrub | flowering shrub, red-orange | 4 ft |
| Pygmy date palm | Phoenix roebelenii | 15 gal | palm | star palm, green | 5 ft |
| Eugenia | Eugenia myrtifolia (Eugenia hedge) | 15 gal | shrub | hedge plant, dark red-green | 3 ft |
| Podocarpus | Podocarpus gracilior | 15 gal | shrub | round shrub, dark green | 3 ft |
| Creeping fig | Ficus pumila | 5 gal | shrub | vine, green | 2 ft |
| Fruitless olive tree | Olea europaea 'Wilsonii' | 42 in box | tree | olive-style canopy, grey-green | 12 ft |
| Medjool palm | Phoenix dactylifera 'Medjool' | 10-12 ft base | palm | star palm, light green | 10 ft |
| Pineapple palm | Phoenix canariensis | 10-12 ft base | palm | star palm, green | 10 ft |
| Path light | | | path light | path light, red | 1 ft |
| Bullet light | | | bullet light | bullet light, blue | 1 ft |
| Transformer 500 W | | | transformer | transformer, magenta | 1 ft |
| Pending selection | | 5 gal | shrub | flowering shrub, yellow | 2 ft |

- Who: the Settings permission (D-093). Deleting an item in use is refused with the number of plans using it; it can be made inactive instead.

### Counting and the sheet
- Each sheet page draws the placed items with the same symbol drawings as the canvas.
- **Schedules:** the placed items give the PDF's schedules: **Shrub schedule** (shrubs and groundcover items), **Tree schedule** (trees and palms) and a **Lighting legend** (lights and transformers). Each row: symbol, name with the botanical name under it, size, quantity; a Pending selection row's name is red. The **Groundcover schedule** stays as now (the areas' materials and worksheet sizes). Page 1 counts all items; each place's page counts its own. The quote's schedules stay for every service the items do not cover; once a plan has any plant item the quote's Planting lines are left out, and once it has any light the quote's Low Voltage Lighting lines are left out, so nothing is listed twice. A plan with no items keeps the quote's schedules as today. *(My call: the items say what is on the plan; the quote keeps the money and the other services.)*
- **Counts on the customer's page** are always shown, even when the quote hides quantities from the customer: they are the design (the PDF shows them), not the quote's quantities. *(My call; the user can choose to hide them too.)*
- **Lighting page:** when any light or transformer is placed, the sheet adds a **LOW VOLTAGE LIGHTING** page after the place pages: the whole property with the plants faded, the lights in full, and the lighting legend with counts (the PDF's page 9).
- Page 1's photos come from the placed items' photos first, then the quote's, up to six.

### The fallback
- **One plan, two editors.** The grid canvas and the old Sketch save the same areas, driveway, property line and house. The placed items are a separate field the old Sketch never sends, and the save keeps them when they are not sent; so the old Sketch can never drop them.
- **No per-person switch** (changed by the user, 2026-12-13): the Site plan tab no longer has **Use the old sketch** / **Use the grid**, and nothing is remembered per browser.
- **Admin setting (the only fallback):** Settings > Businesses has **Site plan editor: Grid canvas / Old sketch**, so an Admin can turn the grid off for the whole business at once if it misbehaves. Set to Old sketch, every project's Site plan tab shows the old Sketch until an Admin sets it back.
- In the old Sketch, placed items show faintly so nobody draws over them by accident; they cannot be edited there.

### Data (additive only, CRM tables)
- `sitePlans.items` (optional array): `{ id, assetId, at: {lat, lng}, rotation (degrees), place? }`. Up to 2,000 per plan, checked on save with the other limits.
- `sitePlanAssets` (new table, per business): the item list above, with an index by business and position.
- `businesses.sitePlanEditor` (optional: `"grid"` or `"sketch"`, absent = grid).
- `sitePlan.save` takes `items` as an optional argument: absent means unchanged. The current zoom rule (18 to 21) stays for the old Sketch; the grid saves its own view separately in the browser, not on the plan.

### Saving, conflicts and phones
- Saves itself as today (the status "Saving… / Saved / Not saved · Retry"), the drawing and the items together.
- Phone: the panel goes below the canvas, the toolbar is a row above it, the nudge pad replaces the keys, a long press selects with a box, and targets are 44 px.

### Loading states
The canvas uses the Site plan skeleton it has today; the Settings page gets its own skeleton and `loading.tsx` (D-034).

## Left to the builder
The exact symbol drawings and palette (as long as they read like the PDF's symbols at print size), the grid's line weights and colours, the keyboard shortcuts' letters, how the snapping is computed, and the size of the row and measure boxes.

## How it is checked
- Unit tests: feet and lat/lng round trips; snapping (grid, corners, edges, alignment, priority); nudge steps; the row tool's spacing and count; an item's place from the area it stands in; the counts on each page; schedules from items and from the quote when there are none; the lighting page; `save` keeping items when absent; the item list's permissions, starter list, and the refusal to delete an item in use; limits.
- In the browser: drawing, placing, the row tool, snapping and nudging with a mouse and at 393 px with touch; the old Sketch on the same plan; the sheet, the customer link and the work package showing the items; the print layout.
