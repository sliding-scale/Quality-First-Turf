# Next steps (handoff of 2026-12-02)

Read this first in a new session, after `CLAUDE.md` and `CRM/CLAUDE.md`. It lists what the client asked for on the call of 2026-12-01, what is done, and what is left, in order. Delete or rewrite this file once the list is worked through.

The full record of the call is **D-169** in `docs/decisions.md`. Fathom's recap email is at `C:\Users\Sarim Khan\Downloads\Recap of your meeting with Quality First Turf.eml` (outside the repo). People: Faarid Qureshi is the user's manager; Sal (Salvador Torres) and May (Mayelin Del Monte) are the client.

## Deadlines the client was given

| When | What |
| --- | --- |
| **Wed Dec 2** | Propose a Site Plan approach to Sal and May (Faarid and the user send it). |
| **Fri Dec 4** | The visit form ("pipeline") redesign **and** the Site Plan feature, both done. |
| Paused until then | Finance, invoicing and QuickBooks (D-120). |

## Done on 2026-12-02 (committed in `41ac582` and earlier, deployed to production by the user)

- **Every CRM page checked at phone width** (390px and 360px) and fixed (D-168): tables become cards on phones (`.table.stack` + `data-label`), Settings links are a sideways strip, Create opens from the bottom, and more.
- **The line picture comes first** on the estimate: its own column before Product/service (`components/estimate-document.tsx`).
- **Both parties sign the contract digitally, in either order** (D-170, spec `docs/superpowers/specs/2026-12-02-countersign-design.md`): Office or Admin countersigns; Closed Won needs both signatures, or an uploaded paper contract; tested in the browser in both orders.
- **Sidebar highlight:** Jobs is lit on job pages, Pipeline on project pages (`components/shell.tsx`).

## AI grass pictures (D-221), built on dev 2026-12-14
Settings > AI pictures and "Generate with AI" on the Visit tab work on dev. Before the client uses them: try real yard photos on a phone, set `GEMINI_API_KEY` and prepaid credit on production, then `npx convex deploy` (needs the user's go-ahead).

## To do, in this order

> **No longer needed for the site plan (D-182, 2026-12-07):** the client wants the plan on a white background, so the photo was removed. Kept for the AI mock-ups only. ~~**NEEDED: a Google Maps API key** (noted 2026-12-03, user).~~ The Site plan tab shows a **placeholder** satellite photo (Esri, demo only). To replace it with Google imagery we need: a Google Cloud project on **our** account with billing on (a card is required even inside the free allowance), the Maps Static API (and Geocoding API) enabled, a key restricted to our domains, a daily request limit and a $1 budget alert. The same account later covers the AI mock-ups. Do this before the client relies on the plan.

### 1. Site Plan: **phase 1 built on dev (2026-12-03, D-173); the plan sheet, customer link and Final design built on dev (2026-12-10, D-218). The grid canvas with placed plant and light items, and the old Sketch as a fallback, built on dev (2026-12-11, D-220). Next: show it to Sal; checking the placed items' counts against the quote.**
Spec `docs/superpowers/specs/2026-12-03-site-plan-design.md`, plan `docs/superpowers/plans/2026-12-03-site-plan-part1.md`, results in D-173. Next: Part 2 (plan areas become worksheet areas; the worksheet redesign is complete), then the Google key and county property lines (Part 3). The older notes follow.
The proposal was approved on 2026-12-02 (D-171): `docs/site-plan-proposal.md`, shared as a page (https://claude.ai/artifact/Gfxq1b8frbwgPjLXRR3R6S). The approach, sources and costs are settled there and in D-171; do not reopen them. Next: brainstorm the design (D-020), then a spec in `docs/superpowers/specs/`, the user's approval, a plan, then build. Open questions from D-171 to settle in the brainstorm:
- Do the areas drawn on the plan **become** the visit worksheet's areas A, B, C (item 2), or sit beside them? Item 2 stores areas as `sections` on each work area (see its spec), so the plan's areas should map onto that.
- A Google Cloud account with billing (ours, not the client's) for the satellite photo and the mock-ups; ask the user when the build needs a key. Until then, assume first (D-091): build behind an env var and say what is missing.
- What is promised for Fri Dec 4: the plan with house outline, areas with square feet, and mock-ups; property lines county by county after.

The notes below were the proposal's brief.
A half-page for Sal and May, with one recommended option, its cost, and what the salesperson does on site. It is for the client to react to, not a build. What they asked for:
- **Before the visit:** a 2D outline of the property (house, driveway, property line) drawn automatically from the customer's address. It saves 10 to 15 minutes of drawing on site. Today they draw one site plan by hand and label the sections A, B, C.
- **After the visit:** AI design mock-ups from the on-site photos, with **pre-loaded prompts per material** ("apply Pasadena grass to Area A") so results are consistent without tweaking. Inspiration they named: **Neighborbrite** and **Vizterra**.
- **Research still to do (nothing checked yet):** house outlines from free building-footprint data (OpenStreetMap, Microsoft building footprints) or a satellite image; the **property line needs parcel data** (Regrid or county GIS, usually paid); a **driveway probably cannot be found automatically**, so expect a quick manual trace or touch-up step. For mock-ups, an image-editing model with a fixed prompt per product and the area marked on the photo.
- **Moasure** (the measuring device Sal bought) exports PDF, CAD (DWG, DXF), CSV of points, image and its own file (docs.moasure.com, "export a measurement"). Importing its DXF or CSV into the site plan is worth offering. Whether its CSV gives areas was not checked.
- What exists today: site plans are only **uploaded** (project Files tab, "Site plans" card; the quote's attachments). There is no drawing tool.
- Follow the brainstorming rule (D-020): design approved before anything is built.

### 2. Visit form redesign (due Dec 4)
**Built on dev 2026-12-03 (D-172):** the worksheet by service with areas A, B, C, Location, and Add a service (salesperson and Admins, logged). The quote reads the services added on site (`convex/crm/lib/visitPlan.ts`). Not yet deployed to production. Checked in the browser (upload, Add a service, phone width). Open question for the user: which services priced "each" (Pavers, Concrete, Fire Pits and the like) are counted and should have one Quantity field instead of areas. Still to come from the client: the service-specific question sets and photo options (Mayelin). If the Site Plan's areas are to feed the worksheet, they map onto `sections` on each work area (`convex/crm/lib/visitData.ts`). The client's ask changed after the call: no redirect to the customer form; the forms' sales-visit layout is copied into Launchpad, and Add a service is for the salesperson **and** Admins (D-172). The bullets below are the original ask.

What the client asked for (D-169, point 2):
- **Several areas under one service**, e.g. "Front Yard Artificial Grass" with areas A, B, C. Each area has its own **photo upload** and **Area name, L, W, Total SF**; the service totals its areas.
- Rename the **"Name"** field to **"Location"**; rename **"Add a work area"** to **"Add a service"**.
- **Adding a new service** sends the person to the original customer form so every required question is answered. **Admins only, and logged.**
- **Watch out:** another session built D-162 (the product is a field on each work area), D-165/D-166 (who completes and approves a visit; a quote needs an approved visit) and wrote D-167 (the sales form and the worksheet kept in sync; **not built**) on 2026-12-01. Design against those, do not undo them, and say so if the client's ask conflicts.
- Where the code is: `CRM/components/visit-card.tsx` ("Name" label near line 298), `visit-saves.tsx`, `convex/crm/opportunityVisit.ts`, `convex/crm/lib/visitData.ts` (`workAreasOf`, read by the quote's "Fill from the site visit" and the takeoff), table `opportunityVisits`. Prior art for grouped areas with sections: the live forms app's `forms/components/area-planner.tsx` and `convex/shared/discovery.ts` (`AreaDraft`, `AreaSection`). Never edit forms code without the user's go-ahead.
- The client owes: **the service-specific question sets and photo options** (e.g. concrete options), from Mayelin.

### 3. Home screen app (PWA): **built on dev (D-179, 2026-12-04)**
Agreed on the call: an icon on the phone's home screen that opens Launchpad full screen. Built: `CRM/app/manifest.ts`, icons in `CRM/public/brand/app/`, Apple web app tags in `CRM/app/layout.tsx`; no service worker. Live once the CRM's Vercel project deploys it. Sal installs it once: Safari > Share > Add to Home Screen (iPhone) or Chrome > menu > Install app (Android). To do: try the install on a real iPhone and Android phone at launchpad.qualityfirstturf.com.
- **A PWA cannot detect phone calls**, so Sal's "log this call?" pop-up (like Zoho's) needs calls routed through Twilio (texting is waiting on registration, D-097/D-119) or a native app. Calls are logged by hand today (Messages, greyed out).

### 4. Smaller items from the call and the chat
- **Legacy jobs:** quotes of in-progress jobs cannot be converted without re-sending them, so they are to be **imported straight into the database** once Mayelin sends them. `convex/crm/quoteImport.ts` already imports quotes.
- **Old "contract upload / signature save error":** never reproduced (no errors in the dev logs). Ask for the exact message or a screenshot before looking again.
- **A sealed PDF of the signed contract** (like DocuSeal's) is not built; "Print or Save PDF" from the browser is what exists.
- **Later, not this week:** Zoho Drive inside Launchpad.
- **Phone leftovers (minor):** the New Request step names are cut off at 360px; one cell on the Quotes list is 7px too wide.

### 5. Asked for in WhatsApp before the call, not started
- **Conversation notes sent to the client (Sal):** write notes of a talk with a client and email them to the client for their record, kept clearly apart from internal notes so a client never sees an internal one. Today every note is internal and none can be sent.
- **May's documents** (`C:\Users\Sarim Khan\Downloads\QFT CONCRETE CONTRACT STATEMENT TEMPLATE.docx` and `ARTIFICIAL TURF THERMAL REFLECTION & MELTING DISCLAIMER.docx`):
  - The disclaimer is about 4,100 characters with headings and signature lines; a saved disclaimer is capped at 3,000 (`convex/crm/lib/disclaimers.ts`, `MAX_TEXT`). It asks for its own signature, and its last sentence appears twice.
  - The concrete contract says the balance is due on completion and also that invoices are paid within 30 days; May should say which. Its licence number and street address match Settings > Businesses on dev, but its phone (909-561-7291) and Gmail address do not match Landscape's.
  - Natural fit: contract templates per service, with the blanks (client, address, scope, prices) filled from the quote, signed by both sides (D-170 already gives two signatures).

## Not for Claude
Rotating all system passwords (with May), confirming the info@ login, and moving the Google Drive "shared with me" files (price list, icons) to Zoho Drive are for the user and Faarid.

## Reminders still open
- QuickBooks (D-120): paused by the call, not dropped.
- Confirm each business's address and licence number (Settings > Businesses), and ask the supervisor for the quote wording.
- **Pinned (2026-12-07): "Turf roll 15 ft"** is a material on **dev only** (Quality First Turf Landscape, no category, unit roll, cost $1,200, formula `area / 1500`, suppliers Synthetic Grass Warehouse, Sunturf, Imperial (now Heritage, D-205); dev stock 10). It is not in the client's calculator or the code, so it may be test data; the user does not know. It was **not** copied to production when the other 22 dev-only materials and all supplier lists were (2026-12-07). Find out whether it is real before copying or deleting it.

## Lessons from this session
- **Another Claude session works in this repo at the same time.** It took decision numbers D-161 to D-167 and committed some of this session's files with its own (`3c8b50f`). Check `git status` and the newest decision number before writing, and never use `git stash` (it takes everyone's uncommitted work).
- `npx convex dev` may already be running; if a backend change does not show, `npx convex dev --once` pushes it to **dev**. Production only with the user's go-ahead.
- A stylesheet later in `app/layout.tsx`'s import list (`construction.css` after `globals.css`) wins at equal specificity.
