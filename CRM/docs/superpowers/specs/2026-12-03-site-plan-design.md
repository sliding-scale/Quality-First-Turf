# Site plan (design, 2026-12-03)

Decisions: D-171 (the approved proposal, `docs/site-plan-proposal.md`; approach and costs are settled), D-173 (plan areas are the worksheet's areas; built in parts). Related: D-172 (the worksheet redesign, `2026-12-02-visit-services-design.md`, being built in another session).

## Why
Today Sal and May draw one site plan by hand on every consultation and label its sections A, B, C. It takes 10 to 15 minutes on site, and the numbers are then typed again into the visit worksheet. The client asked for a plan that is already drafted from the address before the visit, finished on site in a few taps with the square feet worked out, and, after the visit, AI mock-ups of the chosen product on the customer's yard (D-169, D-171). The salesperson uses it on a phone, on site.

## Goals (whole feature)
- A site plan per project: a satellite photo of the lot with the house outline and property line drawn on it, the driveway and work areas A, B, C drawn by the salesperson, each area's square feet worked out.
- Each plan area **is** a worksheet area (D-173): drawn once, its square feet fill the worksheet.
- The draft is ready before the visit; county parcel data gives the property line.
- A Moasure DXF or CSV export can be loaded instead of drawing.
- AI mock-ups from area photos with a fixed prompt per product.

## Parts (D-173: shipped one at a time)
1. **The plan screen (today, 2026-12-03, for the user's supervisor).** Locate the address, show the satellite photo with the house outline, draw areas, driveway and property line by hand, live square feet, save. Areas stand alone. **This document designs Part 1 in full;** Parts 2 to 5 are outlined so Part 1 does not block them, and each gets its own short design when it starts.
2. **Link to the worksheet** (after D-172 is built): each area is given a service and location and becomes that worksheet area (a `sections` entry, its `size` from the plan).
3. **Ready before the visit:** the plan is located when a consultation is booked; the property line from county GIS (Orange first, then Los Angeles and San Bernardino; Riverside from our own copy of its free download, D-171). Google imagery replaces the placeholder once our key exists.
4. **Moasure import** (DXF or CSV).
5. **AI mock-ups** (Gemini image editing on the same Google Cloud account, D-171).

## Non-goals (Part 1)
- No link to the worksheet, no parcel lookup, no Moasure, no mock-ups (Parts 2 to 5).
- No change to the forms app, to `convex/shared/`, or to any existing table.
- No offline drawing.

## Anti-goals
- A plan that cannot be drawn with a finger on a 360 px phone.
- Square feet that are wrong by more than a tape measure would be (see Area maths).
- Storing Google's imagery (their terms forbid it): we store only coordinates and shapes, and load the photo each time. Part 1's placeholder follows the same rule so the switch is one setting.
- A client address sent anywhere beyond the map services the proposal names.

## Approaches (the user chose the first, 2026-12-03)
1. **A satellite image with our own SVG drawing layer** (chosen). One high-zoom image of the lot; shapes drawn in SVG over it; tap to add a corner, drag to move one. No new packages, simple touch handling, one image load per view.
2. A pan-and-zoom map (Leaflet or MapLibre) with a drawing plugin: rejected for new packages, tile billing on every pan and fiddly finger drawing. Google's own drawing library is deprecated.
3. A blank canvas without imagery: rejected, it drops the main promise.

**Imagery for today (user, 2026-12-03):** a free placeholder until our Google key exists (D-091 rule 2). The user can get a Google key free within the monthly allowance but it needs a card on a billing account; that is deferred.

## Part 1 design

### Sources (all free, no key)
- **Address to coordinates:** the US Census Bureau geocoder (`geocoding.geo.census.gov`, one-line address, no key, US only). Called from a Convex action. If it finds nothing, the plan shows "We couldn't find this address on the map" and lets the person place the pin by typing a nearby address or skipping imagery (a plain grid; areas can still be drawn).
- **Satellite photo (placeholder):** Esri World Imagery tiles (`server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`), loaded in the browser, with Esri's attribution shown. Dev and demo only; replaced by Google Static Maps in Part 3.
- **House outline:** OpenStreetMap buildings via the Overpass API (`way[building](around:40,lat,lng)`), from the same action. Pick the building containing the point, else the nearest. Attribution "© OpenStreetMap contributors". If none is found, the person can draw the house as a shape. (D-171 named Microsoft's footprints; they are a bulk download, not a per-address lookup, so OSM is the per-address source. Much of LA County's building import is in OSM. Microsoft data can be added later as our own copy, the same way as Riverside's parcels.)

### Coordinates and area maths
- Every point is stored as `{ lat, lng }`, independent of the imagery, so a change of source keeps every plan.
- The view is a square of Web Mercator at a zoom (default 20; buttons for 19 to 21) centred on the stored centre. Screen pixels convert to lat/lng with the standard Web Mercator formulas, in one pure module (`CRM/lib/site-plan-geo.ts`) shared by the drawing and the tests.
- Square feet: project the polygon's points to metres around its own centroid (equirectangular, `x = Δlng · cos(lat) · 111,320`, `y = Δlat · 110,574`), shoelace formula, × 10.7639, rounded to the whole foot. At lot size the error is far under 1%.
- Lines (driveway and property line can be open or closed) show their length in feet; closed shapes show area.

### Data (one new table, additive)
```
sitePlans: defineTable({
  businessId: v.id("businesses"),
  opportunityId: v.id("opportunities"),
  address: v.string(),                       // what was looked up, to notice when the client's address changes
  center: v.object({ lat: v.number(), lng: v.number() }),
  zoom: v.number(),
  locatedBy: v.union(v.literal("census"), v.literal("manual")),
  house: v.optional(v.object({ points: v.array(point), source: v.union(v.literal("osm"), v.literal("drawn")) })),
  shapes: v.array(v.object({
    id: v.string(),
    kind: v.union(v.literal("area"), v.literal("driveway"), v.literal("property")),
    name: v.optional(v.string()),            // areas only, optional, as the worksheet's Area name
    points: v.array(point),                  // 3 to 200 for a closed shape
    closed: v.boolean(),
  })),
  updatedAt: v.number(),
  updatedBy: v.id("users"),
}).index("by_opportunity", ["opportunityId"])
```
- **One plan per project** (the property is one place; follow-up visits share it).
- An area's letter is its order among `kind: "area"` shapes, not stored, the same rule as D-172's sections. Square feet are computed, not stored, in Part 1 (Part 2 writes them into the worksheet's `size`).
- Limits checked on save: up to 26 areas, 40 shapes, 200 points a shape, names up to 80 characters, coordinates within US bounds.

### Backend (`convex/crm/sitePlan.ts`)
- `get` (query, `{ id }`): the plan or null, plus the project's address (same rule as the Visit tab: the customer form's address if it has one, else the client's) and `canEdit`. `requireProject(ctx, o, pipelineModule(o.pipeline), "view")`.
- `locate` (action, `{ id }`): checks edit access through an internal query, geocodes, fetches the outline, and writes or refreshes the plan through an internal mutation. Keeps existing shapes. Reports a failure per source ("address not found", "map service unavailable") without losing anything (CLAUDE.md rule 6).
- `place` (mutation): sets the centre by hand (`locatedBy: "manual"`).
- `save` (mutation, `{ id, shapes, house, zoom }`): validates and replaces the shapes. `requireProject(..., "edit")`. Writes one Activity entry the first time a plan is saved ("Site plan drawn"), not on every save.
- No new env var in Part 1.

### Screen
**Its own tab on the project page (user, 2026-12-03): Site plan**, right after Visit (`TABS` in `components/opportunity-page.tsx`, `?tab=siteplan`), shown in every pipeline to anyone who sees the Visit tab. The plan fills the tab's width; on a phone the full width, with the tools and the area list under it.

```
Site plan                                              [Locate again]
┌────────────────────────────────────────────┐
│ satellite photo                             │
│    ┌──────┐  house outline (grey)           │
│    │      │        ┌───────┐                │
│    └──────┘        │  A    │ 320 sq ft      │
│  ░░ driveway ░░    └───────┘                │
│   - - - property line - - -                 │
│                                [+] [−]      │
└────────────────────────────────────────────┘
 Imagery © Esri · Buildings © OpenStreetMap contributors
[Move] [Area] [Driveway] [Property line] [House]   [Undo] [Delete]
 A  [Lawn       ]  320 sq ft
 B  [Side strip ]  160 sq ft
 C  [           ]  160 sq ft              Total 640 sq ft
```
- Tools: **Move** (drag the map or a corner; tap a shape to select it), **Area**, **Driveway**, **Property line**, **House** (draw or redraw the outline). Drawing: tap to add corners; tap the first corner or **Finish** to close; **Undo** removes the last corner or the last change; **Delete** removes the selected shape (no confirm dialog for a shape; Undo brings it back).
- Corners are 44 px touch targets. Area fills use one meaningful colour per kind (areas in the accent green, translucent; driveway grey; property line dashed); labels "A · 320 sq ft" at each area's centre.
- Saving: automatic a moment after each change, with "Saved" or "Not saved, retry" in the header.
- The tab works even before a consultation is booked, so the office can prepare the plan ahead of the visit by hand until Part 3 does it automatically.
- Read-only users see the plan and the list, with no tools.
- **No Locate button (user, 2026-12-03):** a project with an address and no plan is located as soon as its tab is opened by someone who may edit it (skeleton while it runs). Only a failure shows controls: the nearby-address box, and Try again.
- No address: "No property address. Add one on the client to make a site plan." Address not found: the message and a field to type a nearby address or place the pin by tapping.
- Skeleton (D-034): the tab's own shape in `components/skeletons.tsx`, used while `get` loads.
- D-035 hover and press on every tool, D-037 motion on open and close, tokens only (D-117), checked at 390 and 360 px (D-168).

### Tests
- `site-plan-geo`: a known rectangle (20 × 16 ft at a Los Angeles latitude) gives 320 sq ft ± 1; pixel ↔ lat/lng round-trips; line length.
- `sitePlan` backend: `save` refuses a view-only user and another business; limits enforced; the first save logs Activity and later ones do not; `locate` keeps existing shapes (the network calls stubbed).

## Parts 2 to 5, outlined so Part 1 leaves room
- **Part 2:** each area gets a service and location (dropdowns from the latest open visit's worksheet). Saving the plan writes that area's `sections` entry (name, `size` = plan square feet, L and W null) through the worksheet's own save rules, so D-172's who-may-add-a-service rule and the quantity sum still apply. The worksheet shows "from the site plan" on such an area. A `sectionId` link on the shape is added then.
- **Part 3:** `locate` runs from the booking of a consultation (a scheduled action, never blocking the booking); a `parcels` lookup per county adds a `property` shape marked as from the county; imagery switches to Google Static Maps with `GOOGLE_MAPS_API_KEY` (a key restricted to our domains), placeholder kept as fallback.
- **Part 4:** a file picker on the plan; DXF polylines or CSV points placed relative to the pin and dragged into place.
- **Part 5:** its own design; uses each area's photos (D-172 `sections[].photoIds`).

## Left to the builder
- Component split (`site-plan-tab.tsx` and a geometry module expected), CSS file, the exact tile maths and how many tiles make the view, debounce timing.
- Overpass and Census request details, timeouts, and the user agent (generic, no client details beyond the address itself).

## My calls (for the user to check)
- One plan per project, not per visit.
- Placeholder sources: Census geocoder, Esri imagery, OpenStreetMap buildings (instead of Microsoft's bulk data) for Part 1.
- Saves automatically; deleting a shape has no confirm dialog because Undo restores it.
- Square feet computed on the fly in Part 1, not stored.
