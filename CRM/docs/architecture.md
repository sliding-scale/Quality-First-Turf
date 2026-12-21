# Architecture

How the CRM is laid out as built (updated 2026-11-23 from the code). The CRM is one Next.js app in a monorepo with the live forms app and **one shared Convex backend** (D-026, D-030). Check the code when this page and the code disagree, and update this page.

```
Quality-First-Turf/                 # git root, npm workspaces (forms, CRM); one lockfile
├── convex/                         # the one Convex backend for both apps (see convex/README.md)
│   ├── schema.ts  http.ts  crons.ts  convex.config.ts  auth.config.ts   # shared files: additive edits only
│   ├── projects/  sales/  jobber/  # the forms app's functions: CRM work never edits them
│   ├── shared/                     # pure TypeScript used by the backend and both apps (@/convex/shared/...)
│   └── crm/                        # every CRM function (api.crm.*), plus crm/lib/ for rules and helpers
├── public/brand/                   # original logo files (D-112)
├── forms/                          # the live intake and on-site visit app
└── CRM/                            # this app
    ├── proxy.ts                    # Clerk middleware (Next.js 16 name): only sign-in, invitations and public links are open
    ├── app/
    │   ├── layout.tsx  globals.css  error.tsx  not-found.tsx  fonts/
    │   ├── *.css                   # per-area stylesheets: pipeline, schedule, client-page, quote-builder, invoices, construction...
    │   ├── (app)/                  # signed-in shell: sidebar, top bar; one folder per screen (see the routes in ../README.md)
    │   ├── (auth)/                 # sign-in, accept-invite (Clerk)
    │   ├── (handoff)/  (open)/     # /sales-access hand-off to the forms app and its sign-out (D-053)
    │   └── (public)/               # secret-link pages: /q quote, /i invoice, /signoff, /w work package
    ├── components/                 # one file per screen, tab or dialog (clients-page, opportunity-page, quote-builder,
    │                               # takeoff-tab, schedule-page...), shell.tsx, skeletons.tsx, ui-provider.tsx,
    │                               # tooltip-layer.tsx, use-dialog-focus.ts, intake/ (the New Request flow, D-079)
    ├── lib/                        # small client-side rules and data hooks: clients.ts, pipeline-list.ts, quote-prefill.ts,
    │                               # fields.ts (input filters), format.ts, dates.ts, store.ts (browser preferences), icons-data.ts
    ├── tests/                      # backend tests (convex-test, in memory), one file per module; helpers.ts and *Seed.ts
    ├── scripts/                    # scope-forms-css.mjs (generates app/intake.css from the forms' CSS)
    └── docs/                       # prd, phases, decisions, this file, superpowers/specs and plans
```

## How the pieces fit

```
Browser (Next.js, CRM)  ──Clerk JWT──>  convex/crm/* functions  ──>  Convex DB + file storage
                                             │
                                             ├── crm/lib/access.ts   requireModule / requireProject on every call
                                             ├── crm/pipeline.ts     moveStage: the one path that changes a stage
                                             ├── crons               automations, Zoho Mail and Calendar sync
                                             └── actions ──> Jobber, Zoho Mail, Zoho Calendar, Twilio
Webhooks (Clerk, Twilio) and OAuth callbacks (Jobber, Zoho Calendar) ──> convex/http.ts
Customer / installer (no login) ──> /q /i /signoff /w ──> crm/client*.ts, checked against a secret, expiring token
Forms app ──> projects.create ──scheduler──> crm/intake.ts (the customer form becomes a CRM request, D-045)
```

## Rules this layout enforces
- **One central record.** `opportunities` is the project for its whole life (the UI says "Project"). Preplanning, Construction and Finance are `pipeline` + `stage` on that record. Child data (quotes, takeoffs, work packages, punch items, invoices, payments, files) references its id.
- **One path to change a stage:** `crm/pipeline.ts` `moveStage` (and the hand-offs beside it), which validates the move, writes `stageHistory` and runs the stage's side effects. Stage names live in `crm/lib/stages.ts` and `crm/lib/pipelineStages.ts`.
- **No CRM function skips `crm/lib/access.ts`.** Permissions are a level per module per role, with per-person overrides and assigned-only access (D-093).
- **Forms code is not edited by CRM work.** CRM tables use new names; the shared files get additive edits only.
- **The only unauthenticated pages** are sign-in, invitations, the sales sign-out and the four secret-link pages, each of which exposes one record through its token.
- **Formulas are data.** Material formulas are evaluated by `crm/lib/formula.ts`, a safe parser (no `eval`).

## Core tables (CRM)

| Area | Tables |
|---|---|
| People | `users` (invite-only, `roles` array, `businessIds`, status), `businesses` (name, slug, phone, email, website) |
| Clients | `clients` (per business, homeowner or contractor), `clientNotes`, `activities` (append-only client history, D-113), `clientMailMessages`, `clientMailThreads`, `clientMailBodies`, `zohoMailSync`, `zohoWatchedAddresses` |
| Projects | `opportunities`, `stageHistory`, `pipelineStages`, `opportunityTasks`, `opportunityNotes`, `opportunityFiles`, `opportunityVisits` (visit notes and the work areas a quote reads, D-114), `visitSheets` (each visit's own work areas, D-133; `crm/lib/visitQuote.ts` and `draftFromVisit.ts` make a quote from them, D-142), `noteMentions` |
| Quotes | `quotes`, `quoteLineItems`, `quoteEvents`, `quoteRevisions`, `quoteAttachments`, `quoteDefaults`, `quoteNotes`, `disclaimers` |
| Jobs and catalogue | `catalogueItems`, `catalogueSettings`, `jobCounters`, `jobTimeEntries`, `jobExpenses`, `jobSignatures`, `checklistTemplates`, `jobChecklistItems` |
| Preplanning | `suppliers`, `materials`, `materialKits`, `takeoffs`, `takeoffLines`, `serviceKits`, `stockMovements`, `purchaseOrders`, `workPackages`, `crews` |
| Construction | `progressUpdates`, `punchItems`, `signoffs` |
| Finance | `invoices`, `invoiceLines`, `invoiceEvents`, `invoiceSettings`, `billingPlans`, `paymentScheduleItems`, `payments`, `paymentAllocations` |
| Schedule | `calendarEvents`, `calendarConnections`, `calendarLinks`, `calendarPushes`, `calendarOauthStates`, `scheduleSettings` |
| Automations | `automations`, `automationSettings`, `automationRuns`, `customAutomations`, `customAutomationRuns` |
| Messages | `phoneNumbers`, `messages`, `calls` |
| Zoho Mail and WorkDrive (D-244) | `zohoAccounts`, `mailUploads`, `zohoFileTickets`, `mailboxSyncs`, `mailboxWatchedAddresses`, `driveSettings`, `projectDriveFolders`, `driveCopies`, `driveScanCursors` |

The forms' tables (`projects`, `visitSnapshots`, `visitRevisions`, `workAreas`, `salesSessions`, `salesHandoffs`, `jobberConnections`) are read by the CRM where needed (for example the customer form's work areas through `crm/lib/visitData.ts`) and their functions are not edited. The one CRM write to them: New Request (`crm/requestForm.ts`, D-079) inserts a `projects` row shaped like the customer form's, so a request made by staff has the same forms record as one made by a customer.

## Not built yet
- QuickBooks Online (D-120): connection, invoice push, invoice and payment pull.
- Twilio and WhatsApp going live (the code is ready; the accounts and registration are not).
- The rest of the Jobber import (projects, quotes, invoices, payments) and the migration of the forms' `projects`.
- A business-wide activity feed and handover documentation.

## Zoho Mail and WorkDrive (D-244)
One Connect Zoho per person covers Calendar, Mail and WorkDrive. Backend in `convex/crm/` (module list in `convex/README.md`); design in `docs/superpowers/specs/2026-12-18-zoho-mail-workdrive-design.md`.

| Screen | Route and files |
|---|---|
| My Zoho | `/settings/zoho` (the old `/settings/calendar` redirects there), `components/zoho-settings-page.tsx` (connect, a switch per service, Calendar business, Sync now, Disconnect). `lib/zoho.ts` has the shared helpers. |
| Messages, Email tab | `/messages`, `components/messages-page.tsx` (Email, Texts and WhatsApp tabs; Texts and WhatsApp still say "Not connected yet"), `components/email-inbox.tsx` (folders, list, search, reading pane, mark, move, delete, pager), `components/email-compose.tsx` (compose, reply, forward, attachments), `lib/email.ts`, `app/email.css` |
| WorkDrive | `/drive`, `components/drive-page.tsx` with tabs My files, Shared and Projects; `components/drive-browser.tsx` (browse, upload, rename, trash, download, preview); `components/drive-copy-panel.tsx` (Admin: start and watch the copy of old uploads); `lib/drive.ts`, `app/drive.css` |
| Project Files tab | `components/project-drive-section.tsx`, shown under the existing Convex file cards in `components/opportunity-page.tsx` |
| Client Communication tab | `components/client-communication.tsx`: an Email button that opens the Messages compose, and "via <person>" on mail from a staff mailbox |

Every route has a skeleton in `components/skeletons.tsx` and a `loading.tsx`. The sidebar (`components/shell.tsx`) lists WorkDrive, then Messages (live). Beside Messages it shows the person's Inbox unread count, `zohoAccounts.inboxUnread`, which `mailboxSync.ts` keeps (a count, not mail; shown only while Mail is on and connected). The `drive` permission module (Admin full; Office, Sales and PM edit; Installer view) is in `convex/crm/lib/permissions.ts`.

How it works, briefly:
- A person's inbox and WorkDrive are read live from Zoho with that person's own login. Their mail is not stored. Only mail with a client address is copied into `clientMailMessages` (`mailboxSync.ts`), so it shows on the client's Communication tab for everyone, once (`lib/mailDedupe.ts`). office@ stays with the older D-064 sync. Staff and office addresses (every `users.email`, every connected Zoho mail address, office@) never tie a message to a client, so mail between colleagues never reaches a client even when one of those addresses is saved on the client.
- No Zoho token leaves the backend. Attachments and WorkDrive files go through `GET /zoho/file` with a short-lived ticket.
- Uploads from the browser go to Convex storage first, are registered (`registerUpload`), then streamed to Zoho by the server. The cap is 250 MB (`DRIVE_MAX_BYTES`); a bigger file gets an "Upload in WorkDrive" prompt.
- "Launchpad Projects" is one WorkDrive team folder, with a folder per business and per project (subfolders in `SUBFOLDERS`). An Admin's connection creates it and adds each connected person, except people limited to assigned records (Installers by default): for now (ruling R18, D-244) they are not members and their project folders say "Project folders in WorkDrive are not shared with you. Ask an Admin." If the setup Admin's connection is gone or needs reconnecting, another Admin running setup takes over. The project list on the WorkDrive page and the Files tab apply the person's project access.
- `driveCopy.ts` copies old project uploads into the project folders; the Convex files stay. It runs only after an Admin starts it, and an Admin must set up Launchpad Projects first (until then the panel says so). One run stops after about 5 minutes or 300 MB; the rest wait for the next run.

## Site plan (D-171, D-173)
`components/site-plan-tab.tsx` (data, tools, area list, autosave) over `components/site-plan-canvas.tsx` (one SVG in Web Mercator pixels). Backend `convex/crm/sitePlan.ts`, table `sitePlans` (one per project: centre, zoom, house, shapes as latitude and longitude; never imagery). Pure helpers: `convex/crm/lib/sitePlanGeo.ts` (square feet, lengths, pixels) and `sitePlanSources.ts` (Census geocoder, OpenStreetMap buildings). Imagery is an Esri placeholder until our Google key exists.

## Suppliers (D-139)

`convex/crm/lib/suppliers.ts` holds the rules (the suggested supplier, price and lead time from one, minimum orders, expected date); `crm/lib/supplierData.ts` reads the list; `crm/suppliers.ts` writes it. A material's supplier is never read from `materials.supplier` directly: use `termsFor`, which falls back to that typed name for a material with no list. Takeoff lines and orders keep the name written at the time and link by `supplierId`. Screens: `components/suppliers-page.tsx`, `material-suppliers.tsx`, `supplier-picker.tsx`.
