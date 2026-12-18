# Zoho Mail inbox and WorkDrive Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each staff member connects Zoho once and, inside Launchpad, uses their own mailbox (Messages > Email), sees every client email on the client's Communication tab, and browses, uploads and downloads their WorkDrive files and a shared folder per project, with every project upload copied into WorkDrive.

**Architecture:** One per-person Zoho OAuth grant (the existing Calendar app and callback, D-069) stored in a new `zohoAccounts` table. Mail and WorkDrive are read live through Convex actions with the caller's token; only client mail is copied into the existing `clientMail*` tables by a per-mailbox background sync. Project folders live in one "Launchpad Projects" team folder; a read-only scan copies every project-linked Convex upload into it through a resumable queue.

**Tech Stack:** Convex (root `convex/`, dev deployment), Next.js 16 CRM (`CRM/`), plain CSS, convex-test + Vitest (`npm test` in `CRM/`).

**Spec:** `CRM/docs/superpowers/specs/2026-12-18-zoho-mail-workdrive-design.md` (D-244). Read it with this plan.

## Global Constraints
- **Additive only.** New tables, new optional fields, new files. Existing tables, the D-064 office sync (`zohoMailSync.ts`, `clientMail.ts` public behaviour) and every forms file are not changed. `schema.ts`, `http.ts`, `crons.ts`, `convex.config.ts` get additions only (one optional field each on `calendarConnections` and `clientMailMessages`).
- **No forms edits.** `workAreas` and other forms tables are read only.
- **File names under `convex/`**: letters, digits, underscores, periods. No hyphens.
- **Tokens never leave the backend.** No public query, mutation, action, HTTP response, log or error message carries an access or refresh token. Refresh tokens are encrypted with `encryptToken`/`decryptToken` (`convex/crm/lib/calendarCrypto.ts`, key `CALENDAR_TOKEN_KEY`).
- **Zoho app:** reuse `ZOHO_CAL_CLIENT_ID`, `ZOHO_CAL_CLIENT_SECRET`, redirect `${CONVEX_SITE_URL}/zoho/calendar/callback`, return `${CRM_APP_URL}/settings/calendar?zoho=<result>`. No new env var.
- **Scopes** (one string, `ZOHO_SCOPES` in `convex/crm/lib/zohoScopes.ts`; confirm each against Zoho's docs with a real token in Task 1 and drop or add only what the features use): `ZohoCalendar.calendar.READ,ZohoCalendar.event.ALL,ZohoMail.accounts.READ,ZohoMail.folders.READ,ZohoMail.messages.ALL,ZohoMail.attachments.READ,WorkDrive.team.READ,WorkDrive.teamfolders.ALL,WorkDrive.files.ALL,WorkDrive.workspace.ALL,ZohoFiles.files.ALL`.
- **API bases** from the person's accounts server: mail `accountsUrl.replace("://accounts.", "://mail.")` + `/api`; WorkDrive `accountsUrl.replace("://accounts.", "://www.zohoapis.")` + `/workdrive/api/v1` (confirm in Task 6; Zoho also serves `workdrive.zoho.<tld>/api/v1`); downloads `download.zoho.<tld>/v1/workdrive/download/<id>` (confirm).
- **Upload cap:** `DRIVE_MAX_BYTES = 250 * 1024 * 1024` in `convex/crm/lib/zohoDrive.ts`. Lowered in Task 6 if the streaming check fails. Over the cap: the "Upload in WorkDrive" prompt, never a send.
- **Zoho Mail rate:** about 30 calls a minute per account. Sync batches stay at most 20 calls per run and reschedule themselves (as D-064).
- **Access:** inbox and My files/Shared act only with `requireStaff` + the caller's own `zohoAccounts` row; client mail on the Communication tab keeps the `clients` module; project folders go through `requireProject(ctx, project, pipelineModule(project.pipeline), level)`; `drive` is a new module in `convex/crm/lib/permissions.ts` with presets admin `full`, office `edit`, sales `edit`, pm `edit`, installer `view`.
- **UI:** skeleton in `components/skeletons.tsx` + `loading.tsx` for each new route (D-034); hover, fixed `<colgroup>` tables, red-on-submit (D-035); motion 120 to 260 ms (D-037); tokens only (D-117); `confirm-delete.tsx`, `.sc-switch`, `.linkbtn`, `lib/format.ts` (D-121); pager, never infinite scroll.
- **Branch:** build and commit on `staging`. Each commit message starts `zoho:` so Task 12 can cherry-pick them to `master` without the QuickBooks commit `7b974e9`. Do not push, merge or deploy without the user asking.

## Review Focus
1. **Another person's mail or files.** A staff member passes someone else's account id, folder id or message id: refused, because every call resolves the account from the caller's own `zohoAccounts` row. Test in Tasks 3 and 6.
2. **Zoho refuses the refresh token** (revoked in Zoho, password change): the account becomes `needsReconnect`, syncs stop without retry storms, nothing is deleted, My Zoho says Reconnect. Test in Task 1.
3. **The same email in two mailboxes** (Sal writes a client, cc office@): one row on the client's tab. Test in Task 4.
4. **A copy fails half way** (Zoho 429, 409 name clash, deleted project): the queue row records it, a retry does not upload twice, a 409 gets a renamed copy. Test in Task 10.
5. **A person with no Zoho connection, or with WorkDrive off,** opens a project's Files tab or the Email tab: a clear "Connect Zoho" state, the Convex files still show, no error toast. Test in Tasks 7 and 9.

---

### Task 1: One Zoho connection for Calendar, Mail and WorkDrive (backend)

**Files:**
- Create: `convex/crm/lib/zohoScopes.ts`, `convex/crm/zohoAccount.ts`
- Modify: `convex/schema.ts` (add `zohoAccounts`; optional `enabled` on `calendarConnections`), `convex/crm/calendarConnect.ts` (`start` asks `ZOHO_SCOPES`; `finish` also calls `zohoAccount.saveFromGrant`), `convex/crm/calendarSync.ts` (`activeIds` and the per-user lookup near line 112 skip `enabled === false`)
- Test: `CRM/tests/zohoAccount.test.ts`

**Interfaces:**
- Produces: table `zohoAccounts { userId, status: "connected"|"needsReconnect", accountsUrl, refreshToken (encrypted), accessToken?, accessTokenExpiresAt?, scopes: string, mailEnabled: boolean, driveEnabled: boolean, mailAccounts: {accountId, address, primary: boolean}[], driveTeamId?: string, drivePrivateSpaceId?: string, inboxUnread?: number, connectedAt, lastError }` indexed `by_userId`.
- Produces: `internal.crm.zohoAccount.saveFromGrant({ userId, accountsUrl, refreshToken, accessToken, accessTokenExpiresAt, scopes, now })`; `export async function zohoTokenFor(ctx: ActionCtx, userId: Id<"users">): Promise<{ token: string; account: Doc<"zohoAccounts"> }>` (refreshes, on Zoho `invalid_grant` marks `needsReconnect` and throws `ConvexError("Reconnect Zoho in Settings > My Zoho.")`); `api.crm.zohoAccount.mine` (status, toggles, mail addresses, calendar on/off and business, no tokens); `api.crm.zohoAccount.setService({ service: "calendar"|"mail"|"drive", on: boolean })`; `api.crm.zohoAccount.setCalendarBusiness({ businessId })`; `api.crm.zohoAccount.syncNow({})` (schedules the calendar pull and Task 4's mailbox sync); `api.crm.zohoAccount.disconnect({})` (deletes the `zohoAccounts` row and the calendar connection, revokes once).
- `saveFromGrant` discovers mail accounts (`GET {mail}/accounts`, reuse `readAccounts` from `lib/zohoMail.ts`) and the WorkDrive team and private space (`GET {drive}/users/me`, then the private space of that team); a failure in either leaves that service's fields empty and `lastError` set, never fails the calendar save.

- [ ] **Step 1:** Write failing tests in `zohoAccount.test.ts` (fake Zoho with `vi.stubGlobal("fetch", …)` as in `zohoCalendar.test.ts`): `start asks for calendar, mail and WorkDrive scopes` (the returned URL's `scope` equals `ZOHO_SCOPES`); `finish saves both rows from one grant` (one `calendarConnections`, one `zohoAccounts`, same decrypted refresh token, `mailEnabled` and `driveEnabled` true); `mail discovery failing still saves the calendar`; `mine never returns a token` (JSON of the result contains neither token string); `invalid_grant marks needsReconnect and stops` (`zohoTokenFor` throws, row status `needsReconnect`, fetch called once); `calendar off is skipped by the cron` (`activeIds` excludes `enabled: false`); `disconnect removes both rows and revokes once`; `disconnect keeps the client mail already copied from that mailbox`.
- [ ] **Step 2:** Run `cd CRM && npx vitest run tests/zohoAccount.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the schema additions, `zohoScopes.ts`, `zohoAccount.ts` and the edits above. Confirm each scope name against Zoho's current docs; record the final list in the file's top comment.
- [ ] **Step 4:** Run the test file, then `npx vitest run tests/zohoCalendar.test.ts` (unchanged calendar behaviour). Expected: PASS both.
- [ ] **Step 5:** `npx convex dev --once` from the repo root succeeds. Commit `zoho: one Zoho connection for Calendar, Mail and WorkDrive`.

### Task 2: My Zoho settings page

**Files:**
- Create: `CRM/components/zoho-settings-page.tsx`, `CRM/lib/zoho.ts` (hooks over `api.crm.zohoAccount.*`)
- Modify: `CRM/app/(app)/settings/calendar/page.tsx` (renders `ZohoSettingsPage`, title "My Zoho"), `CRM/components/settings-nav.tsx` (label "My Zoho"), `CRM/components/skeletons.tsx` (`ZohoSettingsSkeleton`, replacing the My calendar one in `loading.tsx`)
- Keep: `CRM/components/calendar-settings-page.tsx`'s calendar choices (sync types) are reused inside the Calendar section; do not delete the file's logic, import it.

**Interfaces:** Consumes Task 1's `mine`, `setService`, `setCalendarBusiness`, `syncNow`, `disconnect`, and the existing `calendarConnect.start`.

- [ ] **Step 1:** Build the page: one **Connect Zoho** primary button when not connected (or "Connect again to add Mail and WorkDrive" when only `calendarConnections` exists); when connected, three sections Calendar, Mail, WorkDrive, each with an `.sc-switch` toggle and its status line; Calendar shows the business picker for a person in several businesses and the existing sync-type ticks; a **Sync now** button; **Disconnect** through `confirm-delete.tsx`. The `?zoho=` result shows as a toast, as the calendar page does now.
- [ ] **Step 2:** In the browser on dev, connect a real Zoho account: all three sections on, mail address and WorkDrive shown; toggle each off and on; Sync now; Disconnect. Check hover and the skeleton (throttle the network).
- [ ] **Step 3:** `cd CRM && npx tsc --noEmit && npm run lint`. Commit `zoho: My Zoho settings page`.

### Task 3: Live mailbox (backend)

**Files:**
- Create: `convex/crm/lib/zohoMailApi.ts` (pure fetch wrappers: `listFolders`, `listMessages(folderId, start, limit)`, `searchMessages(query, start, limit)`, `getThread`, `getContent`, `listAttachments`, `downloadAttachment`, `uploadAttachment`, `sendMessage`, `replyTo(messageId, action: "reply"|"replyall"|"forward")`, `updateMessages(ids, op: "markRead"|"markUnread"|"move", folderId?)`, `deleteMessages(ids)`), `convex/crm/mailbox.ts` (public actions)
- Test: `CRM/tests/mailbox.test.ts`

**Interfaces:**
- Produces public actions in `api.crm.mailbox`: `folders({ accountId? })`, `list({ accountId?, folderId, page })` → `{ messages: MailListItem[], total }` (25 a page), `search({ accountId?, query, page })`, `thread({ accountId?, folderId, messageId })` → messages with `html` sanitized by `sanitizeEmailHtml`, attachments, and `clientId | null` for each matched address, `send({ accountId?, to, cc, bcc, subject, html, attachmentStorageIds, replyTo?: { messageId, folderId, action } })`, `mark`, `move`, `remove`, `attachmentUrl({ accountId?, folderId, messageId, attachmentId })` → a Task 6 ticket URL. `uploadUrl` mutation for compose attachments (Convex storage, deleted after send).
- `accountId` defaults to the primary of the caller's `mailAccounts`; any other value must be in the caller's `mailAccounts`, else `ConvexError("That mailbox is not yours.")`. `mailEnabled` false → `ConvexError("Mail is turned off in My Zoho.")`.

- [ ] **Step 1:** Failing tests: `list reads the caller's own primary mailbox`; `another person's accountId is refused`; `mail off is refused`; `thread hides images and links the client` (fixture with `<img src=…>` and a client address); `send uploads attachments then sends and deletes the temporary files`; `reply uses the original message id`; `remove moves to Trash, never deletes forever`. Exact Zoho request paths asserted per the docs confirmed in this task.
- [ ] **Step 2:** Run `npx vitest run tests/mailbox.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Reuse `unwrapZoho`, `parseZohoJson`, `readFolders`, `readListedMessages`, `readContent`, `sanitizeEmailHtml`, `extractAddresses` from `lib/zohoMail.ts` (import, do not edit). Client matching uses the same address map as D-064 (a new internal query in `mailbox.ts` returning client ids for given addresses, scoped to the caller's businesses).
- [ ] **Step 4:** Tests PASS. Commit `zoho: live mailbox actions`.

### Task 4: Client mail from every connected mailbox

**Files:**
- Create: `convex/crm/mailboxSync.ts`, `convex/crm/lib/mailDedupe.ts`
- Modify: `convex/schema.ts` (tables `mailboxSyncs { userId, accountId, address, inboxFolderId, sentFolderId, inboxCursor, sentCursor, inboxDone, sentDone, running, runningUntil, lastSuccessAt?, lastError }` by `by_user`, `by_account`; `mailboxWatchedAddresses { accountId, address, field, nextStart, done, inScan, enqueuedAt }` by `by_account_and_address`, `by_account_and_done`; optional `mailboxUserId: v.optional(v.id("users"))` and `dedupeKey: v.optional(v.string())` on `clientMailMessages` with index `by_client_and_dedupeKey`), `convex/crons.ts` (every 3 minutes `internal.crm.mailboxSync.tick`)
- Test: `CRM/tests/mailboxSync.test.ts`

**Interfaces:**
- Produces: `internal.crm.mailboxSync.runFor({ userId })` (one batch for that person's primary mailbox; Task 1's `syncNow` schedules it); `tick` (each connected, `mailEnabled` account in turn, skipping running ones); `mailDedupeKey(m: { messageIdHeader?: string; fromAddress: string; subject: string; sentAt: number }): string` (the RFC Message-ID lower-cased when Zoho returns it, else `from|normalisedSubject|floor(sentAt/60000)`).
- Writes `clientMailMessages`, `clientMailThreads`, `clientMailBodies` the way `clientMail.saveListed`/`saveContent` do (call them if their arguments fit a per-mailbox source; otherwise write sibling internal mutations in `mailboxSync.ts` that keep the same row shapes), plus `mailboxUserId` and `dedupeKey`. Skips a message when a row with the same client and `dedupeKey` exists. Stores the Inbox unread count on `zohoAccounts.inboxUnread`.
- Skips office@ (`OFFICE_MAILBOX` or `ZOHO_MAILBOX`) and every non-primary delegated account. History: full Inbox and Sent, newest first.

- [ ] **Step 1:** Failing tests: `stores only mail with a client address`; `the same email seen by office and Sal shows once` (office row exists with the same Message-ID, Sal's run adds none); `walks history in pages and resumes after a stop`; `stops on needsReconnect without retrying`; `a mailbox with mail off is skipped`; `never syncs office@ a second time`; `a client added later is searched in each mailbox`; `the inbox unread count is saved, no message is stored for non-client mail`.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** PASS, plus `npx vitest run tests/clientMail.test.ts` still PASS.
- [ ] **Step 5:** `npx convex dev --once`. Commit `zoho: client mail from every mailbox`.

### Task 5: Email tab in Messages

**Files:**
- Create: `CRM/components/email-inbox.tsx` (folders, list, reading pane), `CRM/components/email-compose.tsx` (panel; also used by Task 7), `CRM/lib/email.ts` (action-calling hooks with loading/error state, 60 s refresh while `document.visibilityState === "visible"`), `CRM/app/email.css`
- Modify: `CRM/app/(app)/messages/page.tsx` (render the page, no redirect), `CRM/components/messages-page.tsx` (tabs Email | Texts | WhatsApp; Email default via `?tab=`; Texts and WhatsApp tabs greyed with "Not connected yet"), `CRM/components/shell.tsx` (Messages gets `href: "/messages"` and shows `inboxUnread` when > 0; nav access for Messages no longer requires the `messages` module), `CRM/components/skeletons.tsx` (`EmailSkeleton`), `CRM/app/(app)/messages/loading.tsx`

- [ ] **Step 1:** Build the three-column layout of the spec (one column at a time under 700 px), pager of 25, search box (Zoho search on Enter), mailbox switcher when `mailAccounts.length > 1`, reading pane with Show images, attachment downloads, "Linked client" link, Reply / Reply all / Forward / Move / Mark unread / Delete. Compose panel: To, Cc, Bcc as address chips with suggestions from `useClientSearch`, Subject, a simple rich-text body (bold, italic, list, link; a `contentEditable` area, with the HTML sanitized again in `mailbox.send` before it goes to Zoho), attachments with per-file progress, red-on-submit for no recipient or a bad address.
- [ ] **Step 2:** Not connected or mail off: the tab shows "Connect Zoho to use email here" with a link to My Zoho (Review Focus 5).
- [ ] **Step 3:** Browser on dev: read, search, open with images hidden, send to a test address with an attachment, reply, forward, move, delete, unread count in the sidebar. Phone width 393 px.
- [ ] **Step 4:** `npx tsc --noEmit && npm run lint`. Commit `zoho: Email tab in Messages`.

### Task 6: WorkDrive library, browse actions and download route

**Files:**
- Create: `convex/crm/lib/zohoDrive.ts` (pure wrappers: `listFolder(folderId, page)`, `teamFoldersOf(teamId)`, `createFolder`, `rename`, `trash`, `uploadFile(folderId, name, blob, { overrideName: boolean })`, `downloadStream(fileId)`, `fileInfo`, plus `DRIVE_MAX_BYTES`), `convex/crm/drive.ts` (public), `convex/crm/driveHttp.ts`
- Modify: `convex/schema.ts` (`driveTickets { token, userId, fileId, expiresAt }` by `by_token`), `convex/http.ts` (GET `/drive/file` → `driveHttp.file`), `convex/crm/lib/permissions.ts` (module `drive`, label "WorkDrive", presets per Global Constraints)
- Test: `CRM/tests/drive.test.ts`

**Interfaces:**
- Produces `api.crm.drive`: `myRoot({})`, `shared({})`, `folder({ folderId, page })` → `{ items: DriveItem[], breadcrumbs, total, webUrl }` with `DriveItem = { id, name, kind: "folder"|"file", size, modifiedAt, modifiedBy, mime, webUrl }`; `newFolder`, `rename`, `trash`, `uploadUrl` (Convex storage URL), `upload({ folderId, storageId, name, size, mode: "keepBoth"|"cancel" })` → `{ ok: true, id } | { ok: false, reason: "tooLarge"|"exists", webUrl }`, `fileLink({ fileId, inline: boolean })` → `/drive/file?t=<ticket>` on the Convex site (one use, 60 seconds).
- Every call uses the caller's token; WorkDrive itself refuses folders they cannot reach and that refusal is shown as "You do not have access to this folder in WorkDrive." `driveEnabled` false or no account → `ConvexError("WorkDrive is turned off in My Zoho.")`. The `drive` module is required at `view` (read) or `edit` (write) on the caller's first business.

- [ ] **Step 1:** Failing tests: `my files lists the private space`; `a file over the cap is not sent and returns the WorkDrive folder link`; `a name clash returns exists, keepBoth uploads with a new name`; `the temporary Convex upload is deleted after the send, also on failure`; `a ticket works once and expires after 60 seconds`; `a ticket for another person's file is refused at issue`; `WorkDrive off is refused`.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Streaming check first:** upload a 200 MB file from Convex storage to WorkDrive on dev; if the action runs out of memory or time, set `DRIVE_MAX_BYTES` to the largest size that worked rounded down to 50 MB and note it in D-244. **Step 4:** PASS. **Step 5:** Commit `zoho: WorkDrive browse, upload and download`.

### Task 7: The WorkDrive page

**Files:**
- Create: `CRM/app/(app)/drive/page.tsx`, `CRM/app/(app)/drive/loading.tsx`, `CRM/components/drive-page.tsx`, `CRM/components/drive-browser.tsx` (breadcrumbs, table, upload, actions; reused by Task 9), `CRM/lib/drive.ts`, `CRM/app/drive.css`
- Modify: `CRM/components/shell.tsx` (nav item `{ key: "drive", label: "WorkDrive", icon: <an existing folder-like icon in lib/icons-data.ts>, href: "/drive" }` after Stock; `NAV_MODULE.drive = "drive"`), `CRM/components/skeletons.tsx` (`DriveSkeleton`, same `<colgroup>`)

- [ ] **Step 1:** Tabs My files | Shared | Projects (Projects filled in Task 9). Table columns: name 50%, modified 18%, by 18%, size 14%. Upload by button and drag and drop, several files, progress each; over the cap shows the dialog "This file is larger than 250 MB. Upload it in WorkDrive instead." with **Upload in WorkDrive** (opens `webUrl` in a new tab) and Cancel. Name clash dialog: Keep both / Cancel. Image and PDF preview through `fileLink({ inline: true })`; Open in WorkDrive for everything.
- [ ] **Step 2:** Not connected or WorkDrive off: "Connect Zoho to see your WorkDrive here" with a link (Review Focus 5).
- [ ] **Step 3:** Browser on dev: browse, upload, the over-cap prompt (a file above the cap), rename, new folder, trash, download, preview. Phone width.
- [ ] **Step 4:** `npx tsc --noEmit && npm run lint`. Commit `zoho: WorkDrive page`.

### Task 8: Launchpad Projects team folder and membership

**Files:**
- Create: `convex/crm/driveSetup.ts`
- Modify: `convex/schema.ts` (`driveSettings { singleton: "default", teamFolderId, businessFolders: { businessId, folderId }[], setupUserId, lastError }` by `by_singleton`), `convex/crm/zohoAccount.ts` (after `saveFromGrant`, schedule `driveSetup.addMember({ userId })`)
- Test: `CRM/tests/driveSetup.test.ts`

**Interfaces:**
- Produces: `api.crm.driveSetup.status({})`; `api.crm.driveSetup.setUp({})` (Admin only, with the caller's own connection: creates team folder "Launchpad Projects" and one subfolder per business named as the business, adds every connected person as editor, stores `setupUserId`); `internal.crm.driveSetup.addMember({ userId })` (with the setup Admin's token; failure is stored on that person's `zohoAccounts.lastError` as "Ask an Admin to add you to Launchpad Projects in WorkDrive."); `export async function setupToken(ctx: ActionCtx): Promise<string>` (the setup Admin's token via `zohoTokenFor`).

- [ ] **Step 1:** Failing tests: `only an Admin can set up`; `setup makes one team folder and a folder per business and remembers them`; `running setup twice makes nothing new`; `a person who connects is added as editor`; `when the setup Admin's connection is broken, adding fails visibly and retries on their reconnect`.
- [ ] **Step 2–4:** FAIL, implement, PASS. **Step 5:** Commit `zoho: Launchpad Projects team folder`.

### Task 9: Project folders, the Projects tab and the Files tab

**Files:**
- Create: `convex/crm/projectDrive.ts`, `CRM/components/project-drive-section.tsx`
- Modify: `convex/schema.ts` (`projectDriveFolders { opportunityId, businessId, folderId, webUrl, subfolders: { name, folderId }[], createdAt }` by `by_opportunity`, `by_business`), `CRM/components/drive-page.tsx` (Projects tab), `CRM/components/opportunity-page.tsx` (`FilesTab` adds the WorkDrive section under the current list)
- Test: `CRM/tests/projectDrive.test.ts`

**Interfaces:**
- Produces: `api.crm.projectDrive.ensure({ opportunityId })` (action; `requireProject(..., "view")`; creates with the caller's token `<Client name> - <Project title>` in the business folder, adding ` (<last 5 of id>)` on a clash, and the subfolders `Files`, `Quotes`, `Visit photos`, `Site plan`, `AI pictures`, `Signatures`, `Receipts`; returns `{ folderId, webUrl }`); `api.crm.projectDrive.list({ businessId, search, page })` (query; only projects the caller can see under `requireProject` rules, including assigned-only); `internal.crm.projectDrive.ensureAsSetup({ opportunityId })` (same, with `setupToken`, for Task 10); `SUBFOLDERS` constant exported from `convex/crm/lib/zohoDrive.ts`.

- [ ] **Step 1:** Failing tests: `ensure creates the folder once and reuses it`; `two projects with the same name get different folders`; `an installer sees only assigned projects in the list`; `ensure is refused for a project the caller cannot see`; `without a Zoho connection ensure returns notConnected instead of throwing` (Review Focus 5).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Browser: a project's Files tab shows its Convex files and the WorkDrive folder through `drive-browser.tsx`; a person without Zoho sees "Connect Zoho to see this project's files" and the Convex files. Projects tab lists and opens folders. Commit `zoho: project folders`.

### Task 10: Copy every project upload into WorkDrive

**Files:**
- Create: `convex/crm/lib/driveSources.ts`, `convex/crm/driveCopy.ts`, `CRM/components/drive-copy-panel.tsx` (Admin only, on the WorkDrive page)
- Modify: `convex/schema.ts` (`driveCopies { sourceTable, sourceId, storageId, opportunityId, subfolder, fileName, status: "queued"|"copied"|"failed"|"skipped", workdriveFileId?, attempts, lastError, updatedAt }` by `by_status`, `by_storage`; `driveScanCursors { sourceTable, afterCreationTime, done }` by `by_table`; optional `copyStarted: v.optional(v.boolean())` on `driveSettings`), `convex/crons.ts` (every 10 minutes `internal.crm.driveCopy.tick`)
- Test: `CRM/tests/driveCopy.test.ts`

**Interfaces:**
- `DRIVE_SOURCES: { table: TableName; storageFields: string[]; subfolder: (typeof SUBFOLDERS)[number]; projectOf: (ctx: QueryCtx, doc) => Promise<Id<"opportunities"> | null>; nameOf: (doc, field) => string }[]` and `DRIVE_EXCLUDED: TableName[]` (tables with storage but no project: `catalogueItems`, `grassPrompts`, and any other the builder confirms). Covers at least `opportunityFiles`, `quoteAttachments`, `quotes`, `quoteLineItems`, `quoteNotes`, `quoteImageUploads`, `opportunityVisits`, `visitSheets`, `visitSheetSaves`, `workAreas` (forms table, read only), `sitePlanAssets`, `aiPictures`, `aiPaintedUploads`, `grassPhotoUploads`, `signoffs`, `jobSignatures`, `jobExpenses`, `opportunities`.
- `driveCopy.tick`: while `copyStarted`, scan each source from its cursor (100 rows a run), queue a `driveCopies` row per storage id not already queued (`by_storage`), then copy up to 10 queued rows with `setupToken` and `projectDrive.ensureAsSetup`. A 409 uploads with a renamed name; 429 stops the run and waits for the next tick; 3 failures → `failed`. A source whose project is gone → `skipped`. Public: `api.crm.driveCopy.progress({})` (counts by status, failed list with errors, Admin only), `start({})`, `retry({ ids })`.

- [ ] **Step 1:** Failing tests: `every storage field in the schema is a source or excluded` (walk `schema.tables`, find `_storage` ids in each validator's JSON, compare with `DRIVE_SOURCES` + `DRIVE_EXCLUDED`); `the scan queues each file once`; `a new upload after the backfill is queued by the next scan`; `a 409 makes a renamed copy`; `a 429 stops the run without counting a failure`; `three failures leave the row failed with its error and retry queues it again`; `the Convex file is never deleted`; `workAreas is read but never written` (spy on `ctx.db.patch`/`insert` for that table: none).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Browser on dev: Admin starts copying, the panel shows progress; open a few projects in WorkDrive and see their files in the right subfolders. Commit `zoho: copy project uploads to WorkDrive`.

### Task 11: Email a client, and "via" on the Communication tab

**Files:**
- Modify: `convex/crm/clientMail.ts` (add `mailboxUserName` to what `list`/`threadMessages` return, derived from `mailboxUserId`; additive field only), `CRM/components/client-communication.tsx` (shows "via <name>" on staff-mailbox mail; **Email** button opening `email-compose.tsx` addressed to the client's main email; without a connection the button links to My Zoho)
- Test: `CRM/tests/clientMail.test.ts` (add cases)

- [ ] **Step 1:** Failing tests: `staff mail shows whose mailbox it came from`; `office mail shows no via`; `a person without the clients module still cannot read a client's mail` (existing rule unchanged).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Browser: email a client from their page; within one sync it appears on their Communication tab for another staff member with "via". Commit `zoho: email a client from the client`.

### Task 12: Docs, full verification and master

**Files:**
- Modify: `convex/README.md` (new modules, tables, route, crons, scopes), `CRM/docs/architecture.md`, `CRM/docs/phases.md`, `CRM/docs/decisions.md` (D-244: built, what was verified, the final scope list and upload cap), `CRM/CLAUDE.md` (Messages no longer greyed; WorkDrive in the nav list)

- [ ] **Step 1:** In `CRM/`: `npm test` (only the known unrelated failures in `access.test.ts` and `invitations.test.ts` remain), `npx tsc --noEmit`, `npm run lint`, `npm run build`. In `forms/`: `npx tsc --noEmit`, `npm run build` (the shared backend changed). From the root: `npx convex dev --once`.
- [ ] **Step 2:** Commit `zoho: docs`.
- [ ] **Step 3:** Copy to `master`: `git checkout master`, `git cherry-pick` every `zoho:` commit from `staging` in order (list them with `git log --oneline --reverse master..staging --grep "^zoho:"`), confirm `7b974e9` is not among them, run Step 1's checks again on `master`, `git checkout staging`. Do not push.
- [ ] **Step 4:** Tell the user what changed in the backend and that production needs their go-ahead for `npx convex deploy`, then the copy job started again on production.
