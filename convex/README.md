# Convex backend

One Convex backend serves both apps: the live forms app (`forms/`) and the CRM (`CRM/`). One `npx convex deploy` publishes all of it, so a CRM mistake can break the live forms. Read `_generated/ai/guidelines.md` before changing anything here, and the rules in the repo root `CLAUDE.md`.

Run every Convex command from the **repo root** (`npm run convex:dev`, `npx convex env set`, `npx convex run`). Work on the dev deployment only; production needs the user's explicit go-ahead.

File names under `convex/` may contain only letters, digits, underscores and periods (no hyphens), or the whole push fails.

## Layout

| Path | Owner | Contents |
|---|---|---|
| `schema.ts` | shared | Every table. The forms' tables come first; CRM tables are added below them (additive only). |
| `convex.config.ts` | shared | Typed env vars and the rate-limiter component. A new env var must be added here. |
| `auth.config.ts` | CRM | Clerk as the auth provider when `CLERK_JWT_ISSUER_DOMAIN` is set; with it unset nobody can sign in and every CRM call is refused, and a deploy still works. |
| `http.ts` | shared | HTTP routes (below). |
| `crons.ts` | shared | Scheduled jobs (below). |
| `rateLimits.ts` | forms | Limits on project creation, `publishVisit` and sign-in. |
| `projects/` | forms | `mutations.ts`, `queries.ts`, `actions.ts` (`publishVisit`, `draftVisit`: push to Jobber), `consultation.ts` (book, move or cancel the Jobber request's appointment), `visits.ts` (visit snapshots and the change log), `shortCode.ts`. |
| `sales/` | forms | Sales sign-in: `accounts.ts` (the `SALES_*` logins and display names), `clerk.ts` (the hand-off from the CRM's `/sales-access` page, D-053), `mutations.ts`, `session.ts`, `queries.ts`. |
| `jobber/` | forms | `client.ts` (OAuth and GraphQL), `connection.ts`, `mutations.ts`/`queries.ts` (token storage), `http.ts` (OAuth handlers), `sync.ts` (catalogue `plan`/`apply` against the price list). |
| `shared/` | both | Pure TypeScript used by the backend and both apps (`@/convex/shared/...`): `catalogue.ts`, `priceList.ts`, `quoteLines.ts`, `discovery.ts`, `visits.ts`, `zonedTime.ts`, `usStates.ts`, `jobberNames.ts`, `errors.ts`. A change here changes the live forms. |
| `crm/` | CRM | Every CRM function; paths read `api.crm.*`. See below. |

## CRM modules (`crm/`)

Every public CRM function starts with `requireModule(ctx, businessId, module, level)` (or `requireProject`) from `crm/lib/access.ts`: a signed-in Clerk user with an active `users` row, the module permission level for their roles (D-093) and the business. Never a bare role check.

| Area | Modules |
|---|---|
| People and access | `users.ts`, `invitations.ts`, `clerkWebhook.ts`, `businesses.ts` (incl. company details, D-112), `lib/access.ts`, `lib/permissions.ts` |
| Clients | `clients.ts`, `clientActivity.ts` (D-113), `clientImport.ts` (Jobber CSV, D-103), `contacts.ts` (Clients > Contacts and the Bigin import, D-158), `clientMail.ts`, `clientEmail.ts`, `zohoMailSync.ts` (Zoho Mail, D-064) |
| Requests and projects | `intake.ts` (customer form to CRM, D-045), `requestForm.ts`, `requests.ts`, `projects.ts`, `opportunityPage.ts`, `opportunityVisit.ts` (D-114, D-133), `opportunityTasks.ts`, `noteFiles.ts`, `mentions.ts`, `jobberConsultation.ts` (D-085), `sitePlan.ts` (the project's site plan, D-171, D-173: Census geocoder, OpenStreetMap buildings and four counties' public parcel layers, no keys; its areas join the visit worksheet through `lib/sitePlanLink.ts`; `shareLink` makes the customer's link; `sheet` and `designs` read the plan sheet and the final designs; `resetLink` stops the link; with D-220 `save` also takes the placed `items`, which the older map Sketch leaves out so the save keeps them, and `get` returns the business's `editor`), `sitePlanAssets.ts` (the business's list of plants, lights and other items placed on the plan, D-220: `list`, `save`, `remove` refused while plans use the item, counted from the `sitePlanAssetUses` table (one row per plan and item, kept by `sitePlan.save` through `lib/sitePlanAssetUses.ts`), `ensureStarter`, and the internal `backfillAssetUses`, which fills `sitePlanAssetUses` from plans saved before it, a page at a time, scheduling itself until done: run once per deployment with `npx convex run crm/sitePlanAssets:backfillAssetUses` (done on dev 2026-12-13; production still needs it after its deploy); photos in storage), `businesses.setSitePlanEditor` (an Admin's choice of the grid canvas or the old Sketch), `aiPrompts.ts` (AI grass pictures, D-221: the business's grass prompts, `ensureStarter`, and the model and daily limit `settings`/`saveSettings`; pure rules and the prompt template in `lib/aiPictureRules.ts`), `aiPictures.ts` (`prepare`, `reserve`, `release`, `save`, `remove`, `registerPainted`: the checks, the daily count and the painted copy), `aiPicturesNode.ts` (the Node action `make`, which calls Gemini through `lib/gemini.ts`; the visit read path shows the pictures through `opportunityVisit.ts`), `clientSitePlan.ts` (the customer's `/plan/` page, D-218: the plan sheet from `lib/sitePlanSheet.ts` and the final designs, `opportunityFiles.design`) |
| Pipelines | `pipeline.ts` (`moveStage`, the one path that changes a stage and writes `stageHistory`), `lib/stages.ts`, `lib/pipelineStages.ts`, `automations.ts`, `automationSend.ts`, `customAutomations.ts` |
| Schedule | `schedule.ts` (double-booking prevention), `calendarConnect.ts`, `calendarHttp.ts`, `calendarSync.ts` (Zoho Calendar, D-069) |
| Zoho account, Mail and WorkDrive (D-244) | `zohoAccount.ts` (one Zoho connection per person for Calendar, Mail and WorkDrive: `mine`, `setService`, `setCalendarBusiness`, `syncNow`, `disconnect`, and `zohoTokenFor`, the one place a Zoho access token is made; only `invalid_grant` marks the account `needsReconnect`), `mailbox.ts` (a person's own inbox, read live from Zoho: `folders`, `list`, `search`, `thread`, `send` (sanitises the HTML and takes only registered uploads), `mark`, `move`, `remove`, `attachmentUrl`, `uploadUrl` + `registerUpload` for compose attachments, and the hourly `sweepUploads`), `mailboxSync.ts` (copies mail with a client from each connected person's own mailbox into `clientMailMessages`; `tick` every 3 minutes, `runFor` per mailbox; staff and office addresses never tie a message to a client, so mail between colleagues never reaches a Communication tab even when one of their addresses is saved on a client; it also keeps `zohoAccounts.inboxUnread`, the unread count beside Messages in the sidebar), `zohoFileHttp.ts` (the `/zoho/file` download route: 401 when the owner must reconnect, 403 when WorkDrive refuses the file, 502 otherwise), `drive.ts` (WorkDrive browsing with the caller's own login: `myRoot`, `shared`, `folder`, `newFolder`, `rename`, `trash`, `uploadUrl` + `registerUpload`, `upload`, `fileLink`), `driveNode.ts` (the Node action that streams one upload to WorkDrive), `driveSetup.ts` (Admin `setUp` of the "Launchpad Projects" team folder, its business folders, `addMember` for each connected person except people limited to assigned records (ruling R18, see D-244), `status`; another Admin running `setUp` takes over as the setup Admin when the current one's Zoho connection is gone or needs reconnecting), `projectDrive.ts` (a project's WorkDrive folder: `ensure`, `ensureAsSetup`, `list` for the Projects tab), `driveCopy.ts` (the background copy of old project uploads into WorkDrive: `start`, `tick`, `progress`, `retry`, `retryAll` and the internal `retryRest` it schedules for more than one page of failed files; one run stops after about 5 minutes or 300 MB and leaves the rest queued. An Admin's `driveSetup.setUp` must come before `start`: without the team folder the job waits and the panel says so) |
| Settings | `quickbooks.ts`, `quickbooksHttp.ts`, `lib/quickbooksApi.ts` (Connect QuickBooks, one connection for all businesses, D-242) |
| Quotes | `quotes.ts`, `quoteDraft.ts`, `quoteFlow.ts`, `quotePrices.ts`, `quoteImport.ts`, `activeImport.ts` (the client's active projects, D-186), `disclaimers.ts`, `clientQuote.ts` (the customer's `/q/` page) |
| Jobs | `jobs.ts`, `jobCosts.ts`, `checklists.ts`, `catalogue.ts` (Products & Services) |
| Preplanning and construction | `suppliers.ts` (the supplier list, the picker's choices, the Bigin starting list; rules in `lib/suppliers.ts`, D-139), `materials.ts`, `materialKits.ts`, `takeoff.ts`, `purchaseOrders.ts`, `stock.ts`, `workPackages.ts`, `clientWorkPackage.ts` (the installer's `/w/` page), `construction.ts`, `clientSignoff.ts` (`/signoff/`) |
| Finance | `invoices.ts`, `payments.ts`, `billing.ts`, `invoiceSettings.ts`, `clientInvoice.ts` (`/i/`) |
| Messages | `messages.ts`, `messageSend.ts`, `messagesHttp.ts` (Twilio inbound), `phoneNumbers.ts`, `calls.ts`, `whatsapp.ts` |
| Data | `exports.ts` (D-101), `seed.ts`, `sampleData.ts`, `devBoardDemo.ts` (dev only, behind `CRM_ALLOW_SAMPLE_DATA`) |
| Zoho helpers | `lib/zohoScopes.ts` (`ZOHO_SCOPES` and the Mail, WorkDrive, download and web hosts for a person's accounts server), `lib/zohoMailApi.ts` (Zoho Mail calls), `lib/zohoDrive.ts` (WorkDrive calls, `SUBFOLDERS`, `DRIVE_MAX_BYTES`, `privateSpaceIdOf`: the person's My Folders id from `/teams/{team}/currentuser` then `/users/{member}/privatespace`, falling back to `/teams/{team}/privatespace`), `lib/driveSources.ts` (the list of tables whose uploads are copied, read only), `lib/mailDedupe.ts` (the key that makes one email in two mailboxes show once), `lib/uploadClaim.ts` (an upload can be claimed only while fresh and unclaimed) |
| Helpers | `crm/lib/`: shared rules such as `formula.ts` (safe expression evaluator, no `eval`), `quoteMath.ts`, `invoiceMath.ts`, `takeoff.ts`, `activity.ts`, `visitData.ts`, `companyDetails.ts`, `exportCsv.ts` |

The CRM's backend tests run in memory with `convex-test` from `CRM/tests/` (`npm test` in `CRM/`).

## Tables

**Forms (never edited by CRM work):** `projects`, `visitSnapshots`, `visitRevisions`, `workAreas`, `salesSessions`, `salesHandoffs`, `jobberConnections`.

**CRM:** `businesses`, `users`, `clients`, `clientNotes`, `activities`, `opportunities` (the central project record), `stageHistory`, `pipelineStages`, `opportunityTasks`, `opportunityNotes`, `opportunityFiles`, `opportunityVisits`, `sitePlans`, `sitePlanAssets`, `sitePlanAssetUses`, `grassPrompts`, `aiPictures`, `aiPictureDays`, `aiPaintedUploads`, `grassPhotoUploads`, `visitSheets`, `noteMentions`, `quotes`, `quoteLineItems`, `quoteEvents`, `quoteRevisions`, `quoteAttachments`, `quoteDefaults`, `quoteNotes`, `disclaimers`, `catalogueItems`, `catalogueSettings`, `jobCounters`, `jobTimeEntries`, `jobExpenses`, `jobSignatures`, `checklistTemplates`, `jobChecklistItems`, `suppliers`, `materials`, `materialKits`, `takeoffs`, `takeoffLines`, `purchaseOrders`, `workPackages`, `crews`, `progressUpdates`, `punchItems`, `signoffs`, `invoices`, `invoiceLines`, `invoiceEvents`, `invoiceSettings`, `billingPlans`, `paymentScheduleItems`, `payments`, `paymentAllocations`, `automations`, `automationSettings`, `automationRuns`, `customAutomations`, `customAutomationRuns`, `calendarEvents`, `calendarConnections`, `calendarLinks`, `calendarPushes`, `calendarOauthStates`, `quickbooksConnections`, `quickbooksOauthStates`, `scheduleSettings`, `phoneNumbers`, `messages`, `calls`, `zohoMailSync`, `zohoWatchedAddresses`, `clientMailMessages`, `clientMailThreads`, `clientMailBodies`, and for Mail and WorkDrive (D-244): `zohoAccounts` (one row per person: status `connected` or `needsReconnect`, encrypted refresh token, the Mail accounts, WorkDrive team and private space ids, a switch per service, and `inboxUnread`, the Inbox unread count the sidebar shows beside Messages), `mailUploads` (compose attachments, removed on send or after 24 hours), `zohoFileTickets` (60 second download links), `mailboxSyncs` and `mailboxWatchedAddresses` (client mail sync state per mailbox), `driveSettings` (one row: the "Launchpad Projects" team folder, business folders and copy state), `projectDriveFolders` (one row per project), `driveCopies` (one row per copied upload) and `driveScanCursors` (how far the copy scan has read each source table). Added fields: `calendarConnections.enabled` (the Calendar switch, missing means on), `clientMailMessages.mailboxUserId` and `dedupeKey`. The `drive` module is added to `users.permissions` and the role presets.

## HTTP routes (`<deployment>.convex.site`)

| Route | Purpose |
|---|---|
| `GET /jobber/connect?key=…` | Start the Jobber OAuth connection (needs `JOBBER_CONNECT_KEY`) |
| `GET /jobber/callback` | Jobber OAuth redirect |
| `POST /clerk/webhook` | Clerk tells the CRM a user was deleted (Svix-signed, `CLERK_WEBHOOK_SECRET`) |
| `GET /zoho/calendar/callback` | Zoho OAuth redirect, one connection per person for Calendar, Mail and WorkDrive (the path keeps its old name) |
| `GET /zoho/file?t=…` | One-use download or preview of a Zoho mail attachment or WorkDrive file. The token is made for the signed-in person (60 seconds; download links work once, preview links until they expire) and the fetch uses that person's own Zoho login (`zohoFileHttp.ts`) |
| `GET /quickbooks/callback` | QuickBooks (Intuit) OAuth redirect, one connection for all businesses (D-242) |
| `POST /twilio/sms` | Twilio inbound texts |

## Crons

| Job | Every |
|---|---|
| Purge expired sales sessions | 1 hour |
| Sync consultations from Jobber | 10 minutes |
| Sync the Zoho mailbox into client profiles | 3 minutes |
| Pipeline automations (follow-ups, auto-archive, D-065) | 15 minutes |
| Custom automations (D-071) | 15 minutes |
| Mirror Zoho calendars | 1 minute |
| Sweep unsent mail uploads (`mailbox.sweepUploads`) | 1 hour |
| Sync client mail from each person's own mailbox (`mailboxSync.tick`) | 3 minutes |
| Copy project uploads to WorkDrive (`driveCopy.tick`; does nothing until an Admin starts it) | 10 minutes |
| Refresh QuickBooks connections (D-242) | 24 hours |

## Env vars

Set with `npx convex env set NAME value` on each deployment. All are optional; a feature without its variables stays off.

| Variables | Feature |
|---|---|
| `SALES_EMAIL`, `SALES_PASSWORD`, `SALES_NAME`, `SALES_ACCOUNTS` | Forms sales logins (`SALES_ACCOUNTS` is a JSON list of `{email, password, name}`) |
| `JOBBER_CLIENT_ID`, `JOBBER_CLIENT_SECRET`, `JOBBER_CONNECT_KEY` | Jobber |
| `CLERK_JWT_ISSUER_DOMAIN` | CRM sign-in (read by `auth.config.ts`) |
| `CRM_BOOTSTRAP_ADMIN_EMAILS` | Extra first Admins (`admin@qualityfirstturf.com` is built in) |
| `CRM_ALLOW_SAMPLE_DATA` | `true` on dev only, to load sample data |
| `CLERK_SECRET_KEY`, `CRM_APP_URL`, `CLERK_WEBHOOK_SECRET` | Team invitations (D-055) |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_MAILBOX`, `ZOHO_ACCOUNTS_URL`, `ZOHO_MAIL_API_URL` | Zoho Mail read (D-064) and the automations' emails (D-065) |
| `GEMINI_API_KEY` | AI grass pictures (D-221): Google's Gemini image API, called from `aiPicturesNode.make`; without it the action answers that pictures are not switched on |
| `ZOHO_CAL_CLIENT_ID`, `ZOHO_CAL_CLIENT_SECRET`, `CALENDAR_TOKEN_KEY` | Zoho Calendar (D-069), and the same Zoho app for each person's Mail and WorkDrive connection (D-244); no new variable. The Zoho app needs the scopes in `lib/zohoScopes.ts` (the names are unconfirmed until a real grant; see D-244): `ZohoCalendar.calendar.READ`, `ZohoCalendar.event.ALL`, `ZohoMail.accounts.READ`, `ZohoMail.folders.READ`, `ZohoMail.messages.ALL`, `ZohoMail.attachments.READ`, `WorkDrive.team.READ`, `WorkDrive.teamfolders.ALL`, `WorkDrive.files.ALL`, `WorkDrive.workspace.ALL`, `ZohoFiles.files.ALL`. Everyone who connected only Calendar before connects once more |
| `QBO_CLIENT_ID`, `QBO_CLIENT_SECRET`, `QBO_ENVIRONMENT` (`sandbox` or `production`) | QuickBooks Online (D-242); the Intuit app's redirect URI is `<.convex.site address>/quickbooks/callback`; also needs `CALENDAR_TOKEN_KEY` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Texting; without them texts are logged as sent by hand |

## Forms access model

- **Public** (customer flow): `projects.mutations.create`, `projects.actions.publishVisit`.
- **Sales only** (a valid `sessionToken`): `projects.mutations.update`/`generateUploadUrl`, `projects.queries.listForSales`/`visit`, `projects.actions.draftVisit`.
- **Internal**: everything that touches Jobber tokens or writes integration fields (`recordJobberResult`, `jobber.*`).
- Clients cannot set `jobberClientId`, `jobberQuoteId`, `missingMapping` or `integrationError`; only `recordJobberResult` does.
- `/jobber/connect` requires `?key=<JOBBER_CONNECT_KEY>`.
- The one forms-side hook into the CRM is a `scheduler.runAfter` in `projects.create` that hands the submission to `crm/intake.ts` (D-045); it runs separately, so it can never block the form or the Jobber push.

## Jobber flow (forms)

1. `/jobber/connect` stores a one-time `oauthState` and PKCE verifier and redirects to Jobber.
2. `/jobber/callback` validates `state`, exchanges the code and stores the tokens.
3. The customer form creates a Jobber **request**. `publishVisit`/`draftVisit` refresh the token when needed, find or create the client and property, then create a **draft** quote from `shared/quoteLines.ts`. Quotes are never sent automatically.

## Other behaviour worth knowing

- **Short project codes**: every project gets a 6-character `shortCode` (no 0/O/1/I/L), shown as `K7M-3PQ`, searchable in the sales list and used in Jobber quote titles.
- **Sessions**: only a SHA-256 hash of the token is stored; each session schedules its own deletion at expiry and a cron purges stragglers hourly.
- **Jobber pushes** take a per-project lock (`claimDraft`, 2 minutes) so double clicks cannot create two quotes; requests time out after 20 s.
- The customer-facing `publishVisit` never returns Jobber ids or upstream error text.
- Photos are validated (image type, ≤ 15 MB) and removed from storage when dropped from a project.

## Commands (from the repo root)

```bash
npm run convex:dev            # develop against the dev deployment
npx convex env set NAME value # dev deployment
npx convex deploy             # production: only with the user's go-ahead
```
