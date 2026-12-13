# Site plan, Part 3: the plan sheet and the final design (design, 2026-12-09)

Decision: D-218 (approach A with B; no CAD tool). Builds on Part 1 (`2026-12-03-site-plan-design.md`), Part 2 (`2026-12-03-site-plan-part2-design.md`, as built under "phase 1"), D-176 (the plan is in the work package) and D-182 (white background, no photo).

## Why
Sal wants Launchpad's site plans to look as close as possible to the client's "Orange Plant and Light Design" PDF: a branded sheet with a title block, each area filled with its material and labelled with its size, and schedules of what goes in (name, size, quantity), with lighting counts. Faarid wants it finished in this milestone. That PDF is an office design made in a desktop program over hours. The salesperson cannot draw it on the first visit on a phone, and Launchpad will not become a CAD program (user, 2026-12-09).

So the work is split:
- **A, the plan sheet.** The salesperson keeps sketching on site as today. Launchpad turns that sketch, the visit worksheet and the quote into a finished, printable sheet automatically. Nobody draws anything extra.
- **B, the final design.** For bigger jobs the office still makes a final design in its own program and uploads the PDF. Launchpad shows it with the plan sheet to the customer and the crew.

The site plan is **its own document**, separate from the quote (user, 2026-12-09). The customer's quote page stays as it is: the estimate and what May's sample estimate holds, nothing of the plan.

## Goals
1. A **plan sheet** for every project that has a site plan, built only from data Launchpad already holds:
   - a title block (business logo, name, phone, licence, client name, job address, "SITE PLAN", the date and quote number);
   - the property line, the house, the driveway and the neighbouring lot lines, as the sketch shows them now;
   - each area filled with a texture for its service (grass, sod, rock, decomposed granite, pavers, concrete, planting and so on), with its letter, location and name;
   - each area's **measured size from the visit worksheet**, written "AREA = 692 SF";
   - a legend of the fills used;
   - **schedules** from the quote: the lines grouped by service (Planting, Decorative Rock, Low Voltage Lighting...), each with name, description, quantity and unit;
   - a north arrow and the note "Approximate layout, not a survey".
2. The sheet is seen in four places, always identical:
   - the **Site plan tab** (a Sketch / Sheet switch), with **Print** (browser print to PDF, letter landscape) and **Copy customer link**;
   - the **customer's site plan page**, its own link (`/plan/<token>`), separate from the quote: the sheet, then the final designs, with Print;
   - the **work package** (`/w/`), replacing today's read-only map and area list;
   - the work package tab inside the CRM (it shows what the crew sees).
3. A **Final design** card on the Site plan tab: the office uploads one or more PDFs or images. Each appears on the customer's site plan page and in the work package under the plan sheet, and on the Files tab as a plan.
4. The customer's quote page (`/q/`) is **not changed**.

## Non-goals
- **No CAD tool**: no layers, snapping, scale drawing or symbol libraries (user, 2026-12-09).
- No plant or light symbols placed on the plan, no wire or conduit runs, no per-zone sheets, no design options, no photo callouts. Placing symbols (with counts checked against the quote) is the likely next step and is a separate design.
- No AI-drawn plans (D-218).
- No change to how the salesperson draws, to the worksheet, or to the quote builder.
- No server-side PDF generation; printing is the browser's.

## Anti-goals
- **A size the plan worked out itself.** Every size on the sheet comes from the worksheet's measurement; an area with no measured size shows none. The phase 1 rule ("the plan never gives a size", 2026-12-03) still holds.
- The customer seeing anything internal: costs, unit prices hidden by the quote's client view, notes, or another project's files.
- The customer and the crew seeing different sheets for the same project and quote.
- A sheet that breaks or overflows on a phone (the quote and work package pages are opened on phones).

## Approaches (chosen by the user, 2026-12-09)
1. **A with B** (chosen): Launchpad draws a finished sheet from the sketch, and the office attaches a final design for bigger jobs.
2. A alone: every plan is auto-drawn; no place for a designer's PDF. Rejected: big jobs need the real design.
3. B alone: the office uploads a PDF for every job. Rejected: hours of drawing per job, and Launchpad only stores it.
4. AI-drawn plan from sketch, quote and satellite photo. Dropped: placement and counts are unreliable.
5. A CAD tool built into Launchpad, or a link to a CAD program. Rejected (user): months of work, still needs a designer, and the desktop programs offer no way to push a sketch in. Their PDF export is the link (B).

## What goes on the sheet, and where it comes from

```
┌──────────────────────────────────────────────────────────────────────────┐
│                                                     ┌──────────────────┐ │
│      ┌──── property line ──────────────┐            │ [logo]           │ │
│      │ ░░░░░░░░░░░    ┌──────┐         │            │ Quality First    │ │
│      │ ░ A Lawn  ░    │ HOUSE│ ▒▒▒▒▒▒  │            │ Turf · Lic 11388 │ │
│      │ ░ 692 SF  ░    └──────┘ ▒ B   ▒ │     N      │ (951) 521-1982   │ │
│      │ ░░░░░░░░░░░   ▓▓ drive ▒ 160SF▒ │     ↑      │──────────────────│ │
│      └─────────────────────────────────┘            │ Jane Doe         │ │
│  Legend  ░ Artificial Grass  ▒ Decorative Rock      │ 12 Orange St     │ │
│ ┌ Schedule ───────────────────────────────────────┐ │ SITE PLAN        │ │
│ │ Planting           Size / description     Qty   │ │ Quote #1142      │ │
│ │ Dwarf Bottlebrush  5 gal                  6 EA  │ │ Dec 9, 2026      │ │
│ │ Low Voltage Lighting                            │ │──────────────────│ │
│ │ Corona Path Lights                       12 EA  │ │ Approximate      │ │
│ └─────────────────────────────────────────────────┘ │ layout, not a    │ │
│                                                     │ survey           │ │
│                                                     └──────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

On a phone the title block moves above the map and the schedule below it, one column.

| Part | Source |
|---|---|
| Logo, business name, phone, licence | `businesses` row and `brandLogo(slug)` (as the quote and D-208 do) |
| Client name, job address | the project's client and the site plan's `address` |
| Map: property line, house, driveway, lots, buildings, streets | `sitePlans` as today, drawn by the existing `SitePlanCanvas` read-only |
| Area fill | the area's `service` (see Fills) |
| Area label | the existing `areaLabels` letters, location and name (`sitePlanLink.ts`) |
| Area size | the worksheet section whose `planShapeId` is the area's id (see Which visit) |
| Schedules | the lines of the project's quote (see Which quote) |
| Quote number and date | that quote; the date is the quote's sent date, else today |

### Which visit gives the sizes
The visit the chosen quote was made from (`quotes.visitEventId`). If the quote has none, the project's newest saved visit sheet. In that visit, a section with `planShapeId` equal to the area's id gives its `size` if it is a number above zero. No section or no size: the area shows no size.

### Which quote gives the schedules
The project's newest quote that is Approved or Converted; if none, the newest that is not Archived or Rejected; if none, the sheet has no schedule. Example: a project with quote #1142 (Approved) and a newer #1150 (Draft, a change the customer has not signed) uses #1142, what the customer agreed to. A project with only #1150 (Awaiting response) uses #1150, so the sheet can go out before the quote is signed. A project whose only quote was Rejected has no schedule. Projects normally have one quote each (D-197 split the rest).

### Schedules
- Only priced lines (`kind` not "text"); an optional line only while `selected`.
- Grouped by service: a line's service comes from its `catalogueName` through the catalogue (`convex/shared/catalogue.ts`). A line with no catalogue match goes under "Other items". Groups follow the order of `services` in `discovery.ts`.
- Columns: name, description (first line, which is where sizes such as "5 gal" are written today), quantity and unit (`EA`, `SF`, `LF`, from the price list's unit where known).
- **No prices**, on any copy of the sheet.

### Fills
One pure map, service → texture, kept in one CRM file (for example `lib/site-plan-fills.ts`), drawn as SVG patterns: fine dots for rock, short strokes for grass and sod, a brick grid for pavers, a flat light grey for concrete, a speckle for decomposed granite, small circles for planting; an area with no service is outlined only. Colours are muted and carry meaning (material), which the colour rule allows. The legend lists only the fills that appear.

## The final design (B)
- **Site plan tab, a "Final design" card** under the plan: Upload (PDF or image, same limits as Files), and a list with name, who uploaded it, when, View and Remove.
- Stored as project files: `opportunityFiles` with `kind: "plan"` and a new optional field `design: true` (additive). The Files tab shows them as plans, and deleting them there removes them everywhere.
- Shown to the customer only when marked `design`, so ordinary plan files stay internal.
- **Customer's site plan page:** the sheet, then each final design as a link (PDF) or a picture.
- **Work package:** the same, always included; they are not picked on the work package tab.
- Access: uploading and removing use the same module and level as Files today.

## Screens and states
- **Site plan tab:** Sketch / Sheet switch at the top; Sheet shows the sheet at page width and a Print button. Drawing tools are hidden on Sheet.
- **No site plan yet:** the sheet is not shown anywhere; the Final design card still works; the customer's page then shows only the final designs.
- **Nothing measured:** the sheet shows the areas with no sizes and a quiet note on the staff view only: "Sizes appear once the areas are measured on the visit worksheet."
- **Skeleton (D-034):** the sheet gets a skeleton built from its layout (title block, map, schedule rows) in `components/skeletons.tsx`, used on all four places.
- **Printing:** `@page { size: letter landscape }`; the app chrome is hidden; the sheet fits one page, and a long schedule continues on a second page under the same title block.

## Data changes (additive only)
- `opportunityFiles.design?: boolean`.
- `sitePlans.shareToken?: string`, the secret in the customer's link, made the first time Copy customer link is used (as quotes do with theirs).
- A new public query for the customer's site plan page (by token) and `clientWorkPackage.get` return the sheet's data (plan, sizes by area, schedule groups, business details) and the design files; `sitePlan.get` returns the same for the staff view. One helper in `convex/crm/lib/` builds the sheet data so all of them agree.
- No new tables, no stage or permission changes.

## Testing
- Unit tests for the helper: the visit and quote it picks, sizes only from `planShapeId` sections, unselected optional and text lines left out, grouping and unknown lines, no prices in the output.
- A design file is returned to the public pages and a non-design plan file is not.
- In the browser: the sheet on the tab, printed to PDF, on a customer quote and a work package, at 393 px and on desktop.

## Left to the builder
- The exact textures and colours, sizes of the title block and type, as long as it reads like the Orange sheet: white page, thin black lines, small caps labels.
- Whether the sheet reuses `SitePlanCanvas` with a "sheet" mode or wraps it.
- How a schedule line's unit is found when the price list has none (leave it blank).

## Revision, 2026-12-10 (D-219, approved by the user)
The sheet is now several landscape pages in the Orange PDF's format, and draws only the property (no neighbouring lots, buildings or streets).
- Page 1, "SITE PLAN": the whole property cropped to the lot line; on the right the logo, address and title, a groundcover schedule (symbol, material, measured SF), then the quote's schedules; under the map the quote lines' product pictures (up to 6).
- Then one page per place named on the areas (Front Yard, Back Yard), zoomed to its areas with the rest faint, each area named by its material, with that page's groundcover schedule. No extra pages with fewer than two places.
- Not yet: plant and light counts per page and the lighting, wire and conduit pages; they need plant and light symbols on the plan.
- Stronger material colours, green titles, and a one-column phone layout with the title first.
