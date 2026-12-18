# Zoho Mail inbox and Zoho WorkDrive in Launchpad: design

Date: 2026-12-18. Decisions: D-244 (with D-064, D-069, D-242). Status: approved by the user 2026-12-18. Plan: `docs/superpowers/plans/2026-12-18-zoho-mail-workdrive.md`.

## Why
The client is moving to Zoho Workspace (D-063). Staff should be able to do their email and their files without leaving Launchpad: read and answer their own mail, see every email with a client in one place, and find a project's files beside the project. Today Launchpad only reads the shared office mailbox (D-064) and keeps uploads in Convex storage, where nobody can reach them from Zoho.

## Goals
1. **Connect Zoho, once per person.** One button connects the person's Zoho account for Calendar, Mail and WorkDrive.
2. **Email in Messages.** Messages gets an **Email** tab with a full inbox for the person's own mailbox: folders, a message list, a reading pane, search, compose, reply, reply all, forward, attachments in and out, mark read or unread, move, delete.
3. **Client mail is shared.** Any email between any connected staff mailbox and a client's address shows on that client's Communication tab for every staff member who can see the client. Everything else stays private to its owner.
4. **Email a client from the client.** The Communication tab gets an Email button that opens the same compose window, addressed to the client, sent from the person's own mailbox.
5. **WorkDrive in the sidebar.** A new **WorkDrive** item with three areas: **My files** (the person's private WorkDrive space), **Shared** (the team folders they belong to) and **Projects** (one shared folder per project).
6. **Project folders.** Each project has a WorkDrive folder that the whole staff can reach, also shown on the project's Files tab.
7. **Uploads copied to WorkDrive.** Every upload that belongs to a project, old and new, is copied into that project's folder. The Convex copy stays.

## Non-goals
- SMS and WhatsApp (they stay greyed out inside Messages until the client's registration lands, D-119).
- Saving drafts to Zoho, email signatures added by Launchpad, mail rules and filters, calendar invites in mail, and a sidebar unread badge for mailboxes beyond the person's own Inbox.
- Editing Office files inside Launchpad. Documents open in WorkDrive in a new tab.
- Files with no project (catalogue pictures, AI prompt images) are not copied.
- Deleting or moving anything out of Convex storage.

## Anti-goals (a failure even if it works)
- A person's private mail stored in Launchpad's database, or readable by another staff member or an Admin through Launchpad.
- A Zoho token reaching the browser, a log or an error message.
- Any edit to the live forms app or its tables (`workAreas` and the rest are read only), or anything that can break the forms on a `convex deploy`.
- Opening an email that fires a tracking pixel (images stay hidden until the person asks, as in D-064).
- A failed sync or copy that loses data silently (architecture rule 6).

## Constraints
- **Additive only.** New tables and new optional fields only. Existing tables, functions, crons and the office mailbox sync (D-064) keep working unchanged. Existing CRM functions may gain calls (for example an upload mutation that also queues a copy), but no forms function is edited.
- **Access.** Every function starts with `requireModule` or `requireStaff` (`convex/crm/lib/access.ts`). The inbox and My files only ever act with the caller's own Zoho connection. Client mail on the Communication tab follows the `clients` module, as today.
- **Zoho limits.** Mail allows about 30 calls a minute per account; sync runs in small batches that reschedule themselves, as D-064 does. WorkDrive's simple upload takes files up to 250 MB.
- **File names under `convex/`** use letters, digits, underscores and periods only (root CLAUDE.md rule 6).
- UI rules: skeletons (D-034), hover feedback, fixed table columns and red-on-submit (D-035), motion (D-037), shared pieces (D-121), Jobber's look (D-068).
- **Branches.** Built on `staging`. Only these commits are copied to `master` (cherry-pick), never the QuickBooks work (D-242). Nothing goes to production without the user's go-ahead.

## Approaches considered (mail)
- **A. Read live from Zoho, copy only client mail (chosen by the user).** The inbox calls Zoho when opened; only mail with a client is copied into Launchpad by a background sync. Private mail is never stored; Zoho stays the only copy, so read, delete and move need no two-way sync. Opening a folder takes about a second.
- **B. Copy every mailbox into Launchpad.** Instant and searchable, but private mail sits in our database, read and delete must sync both ways, and the first copy of a large mailbox takes hours at Zoho's rate limit.
- **C. Embed Zoho Mail.** Least work, but Zoho refuses being framed and it would not look like Launchpad.

WorkDrive had one sensible way: read live with the person's own connection, project folders in one shared team folder, uploads through the server.

## The design

### 1. Connect Zoho
- The existing Zoho "Server-based Application" used for Calendar (`ZOHO_CAL_CLIENT_ID`, `ZOHO_CAL_CLIENT_SECRET`, encrypted with `CALENDAR_TOKEN_KEY`, callback `/zoho/calendar/callback`, D-069) asks for Calendar, Mail and WorkDrive scopes in one consent. No new app and no new env var unless the builder finds one is needed.
- Scopes, to confirm against Zoho's current lists while building: Mail `ZohoMail.accounts.READ`, `ZohoMail.folders.READ`, `ZohoMail.messages.READ`, `.CREATE`, `.UPDATE`, `.DELETE`, `ZohoMail.attachments.READ` if it exists; WorkDrive `WorkDrive.team.READ`, `WorkDrive.teamfolders.READ`, `.CREATE`, `WorkDrive.files.READ`, `.CREATE`, `.UPDATE`, `.DELETE`, and the download scope (`ZohoFiles.files.READ` in Zoho's docs). Ask for exactly what the built features use.
- A new table `zohoAccounts` (one row per user): encrypted refresh token, cached access token, accounts server, the scopes granted, status (connected / needs reconnect), last error, and what the person can reach: their mail account id(s) and address(es), their WorkDrive team id and private space id. `calendarConnections` is unchanged; the one consent fills both rows, so Calendar keeps working exactly as now.
- The **My calendar** settings page becomes **My Zoho** (same route kept working), with Calendar, Mail and WorkDrive sections, each showing connected or not and a Reconnect button. Someone connected for Calendar only sees "Connect again to add Mail and WorkDrive".
- If Zoho returns more than one mail account for the person (for example office@ delegated to them in Zoho), the inbox shows a mailbox switcher. Zoho's own sharing decides; Launchpad grants nothing extra.
- **One button, then a toggle per service (user, 2026-12-18).** Connect Zoho connects Calendar, Mail and WorkDrive together; all three start **on**. My Zoho then shows a **toggle for each service** and a **Sync now** button (runs the Calendar mirror and the person's client-mail sync at once). Calendar off stops the two-way mirror of D-069; Mail off hides the Email tab for that person and pauses their client-mail sync (mail already copied stays); WorkDrive off hides My files and Shared and the person's view of project folders. The Calendar mirror needs a business: on connect it takes the person's business, and someone in several businesses picks it on My Zoho (the first one is used until they do). Disconnect removes the one token and turns everything off. Everyone already connected for Calendar connects once more to add Mail and WorkDrive; their Calendar stays on throughout.

### 2. The Email tab (Messages)
- **Who can use it (designer's call, after review):** any signed-in staff member with an active user row (`requireStaff`), acting only on their own connection; it is their own mailbox, so no business module gates it. The `messages` module keeps gating Texts and WhatsApp. The Email button on a client needs the `clients` module at view or above plus the person's own connection.
- The Messages sidebar item is turned on. Inside, tabs: **Email** (working), **Texts** and **WhatsApp** (greyed out, as now). Email is the default tab.
- Layout, Jobber-like and three columns on desktop, one column at a time on a phone:

```
| Folders          | Inbox                       [Search    ] | Subject of the thread              |
| > Inbox      12  | o Sal Torres   Turf quote   10:42 | From, to, date            Reply  ...   |
|   Sent           |   Maria Lopez  Re: visit    Mon   | (sanitized body, images hidden)    |
|   Archive        |   ...                             | [Show images]                      |
|   Trash          |   < 1 2 3 >   (25 a page)         | Attachments: plan.pdf (download)   |
|   (custom)       |                                   | Linked client: Maria Lopez  >      |
| [ Compose ]      |                                   |                                    |
```

- Reads are Convex **actions** that call Zoho with the caller's token: list folders, list a folder's messages (paged, 25 a page, pager not infinite scroll), search (Zoho's search), open a thread, download an attachment. Nothing read here is written to the database.
- The open list refreshes every 60 seconds while the tab is visible and on a Refresh button. Each folder and thread shows a skeleton while it loads.
- Writes: compose and send, reply, reply all, forward (with the original's attachments), attach files (uploaded to Zoho's attachment store, then sent), mark read or unread, move to a folder, delete (to Trash). Compose is a panel with To, Cc, Bcc (address chips, client names suggested from Launchpad's clients and contacts), Subject and a plain rich-text body. Fields turn red on submit (D-035).
- Bodies are sanitized with the existing `sanitizeEmailHtml` (`convex/crm/lib/zohoMail.ts`); images stay hidden until **Show images**.
- When a sender or recipient matches a Launchpad client, the reading pane shows a link to the client.
- The person's Inbox unread count is stored on `zohoAccounts` by the background sync (a count, not mail) and shown beside Messages in the sidebar.

### 3. Client mail from every mailbox
- The D-064 office sync stays as it is. A second sync does the same job for each connected mailbox: walk Inbox and Sent (history first, then new mail), search watched client addresses, keep only messages whose from, to or cc match a client or contact address, and store them in the existing `clientMailMessages`, `clientMailThreads` and `clientMailBodies`.
- New per-mailbox state in new tables (the office sync's tables are singletons and are not changed): sync cursors and lock per mailbox, and watched-address progress per mailbox.
- `clientMailMessages` gains an optional `mailboxUserId` (whose mailbox it came from); office rows leave it empty. The Communication tab shows "via Sal Torres" on a staff member's mail.
- The same email seen in two mailboxes (Sal writes to a client and copies office@) should show once on the client. The builder picks the key (the RFC Message-ID if Zoho's API returns it; otherwise sender, subject and sent time within a minute) and documents it.
- **History: everything (user, 2026-12-18).** Each mailbox's whole Inbox and Sent history is walked once, newest first, then new mail. At Zoho's rate a large mailbox takes hours; the client's page fills in as it goes, and My Zoho shows the progress.
- Mailboxes synced: each person's own mailbox. A delegated mailbox (from the switcher) is not synced again, and office@ is only ever synced by the D-064 office sync (designer's call).
- When a person disconnects or leaves, their copied client mail stays (it is the client's history), and their sync stops.

### 4. Email a client
- The client's Communication tab gets an **Email** button that opens the compose panel addressed to the client's main email, sending from the person's own mailbox. If the person has not connected Zoho, the button says so and links to My Zoho.
- The automations, booking, receipt and work-package emails keep sending from office@ exactly as now (D-065, D-127).

### 5. The WorkDrive page
- A new sidebar item **WorkDrive** at `/drive`, under its own permission module `drive` (default: every staff role can view and edit; Installers per the Admin's settings), with a skeleton and `loading.tsx`. `drive` gates My files and Shared.
- **Project folders are opened with the person's own Zoho login (user, 2026-12-18)**, so WorkDrive's history shows the real person. Someone who has not connected Zoho, or has no WorkDrive licence, sees "Connect Zoho to see this project's files" (linking to My Zoho) instead of the folder; the Convex files on the Files tab still show.
- **Project folders follow project access (designer's call, after review):** the Projects tab and a project's WorkDrive section go through `requireProject`, so the pipeline modules and the "assigned records only" limit apply. An Installer sees only the folders of projects assigned to them.
- Three tabs: **My files** (the person's WorkDrive private space), **Shared** (team folders they belong to, read with their own token so WorkDrive's permissions apply), **Projects** (the project folders, searchable by client or project, each linking to the project).
- In a folder: breadcrumbs, a fixed-column table (name, modified, by, size), upload (button and drag and drop, several files, progress per file), new folder, rename, move to trash, download, and **Open in WorkDrive** (new tab). Images and PDFs preview in Launchpad; other types open in WorkDrive.
- **Uploads** (risk to check first while building: Convex action memory and time limits; if a 250 MB file cannot stream through, the cap comes down and the same Upload in WorkDrive prompt covers the rest): the browser uploads to Convex storage with an upload URL, then an action streams the file to WorkDrive with the person's token and deletes the temporary Convex copy. A file over 250 MB is not sent (user, 2026-12-18): Launchpad says it is too large to upload here and offers **Upload in WorkDrive**, which opens the same folder in WorkDrive in a new tab so the person uploads it there. A name clash asks to keep both (rename) or cancel.
- **Downloads and previews** go through a Convex HTTP route that checks the person and streams from WorkDrive, so no token reaches the browser. The builder chooses the short-lived ticket that authorises the link.

### 6. Project folders
- On first use (an Admin opening WorkDrive or a project's Files tab), Launchpad creates one team folder, **Launchpad Projects**, with one subfolder per business, using the connection of the Admin who set it up. A new singleton settings row stores its ids and that Admin. **Membership (designer's call):** when a person connects Zoho, Launchpad adds them to Launchpad Projects as an editor using the setup Admin's connection; if that fails, My Zoho tells them to ask the Admin to add them in WorkDrive and shows the error. The setup Admin's connection is used only for that, for creating the team folder, and for the background copy job (section 7), which runs with nobody present. If it breaks, those three stop with a visible error and resume on reconnect.
- A project's folder is created when the project is first opened in WorkDrive or on its Files tab (with that person's login), or by the copy job (with the setup Admin's). Name: `<Client name> - <Project title>`, with a short id added if two would clash. New table `projectDriveFolders` (opportunity, folder id, link, created at). Inside: `Files`, `Quotes`, `Visit photos`, `Site plan`, `AI pictures`, `Signatures`, `Receipts`.
- The project's **Files** tab keeps its current list and adds a **WorkDrive** section showing the folder's contents and an Open in WorkDrive link.

### 7. Copying uploads to WorkDrive
- A new queue table `driveCopies`: source table, source row id, storage id, project, target subfolder, file name, status (queued / copied / failed), WorkDrive file id, attempts, last error. One row per file, so a run can stop and resume, failures stay listed, and nothing is copied twice.
- **Old uploads**: a one-off backfill (an Admin button on the WorkDrive page that shows progress) walks every table with a project-linked storage id (opportunity files, quote attachments and images, visit sheets and visit photos, site plan assets, AI pictures, signatures and sign-offs, job expense receipts, and the rest the builder finds) and queues each.
- **New uploads**: picked up by the same periodic read-only scan that does the backfill (planner's refinement: one mechanism for old and new, no edits to the many CRM upload mutations, and the forms' `workAreas` photos are covered without touching forms code).
- Copies run in small batches with backoff on Zoho's limits; a file that fails three times stays `failed` with its error and a Retry on the WorkDrive page.
- The Convex copy is never deleted, and every screen keeps reading it as today.

### Rollout
1. Connect Zoho (My Zoho page, scopes, `zohoAccounts`).
2. Email tab (read, send, reply, attachments).
3. Client mail from every mailbox, Email button on the Communication tab.
4. WorkDrive page (My files, Shared).
5. Project folders and the Files tab.
6. Copying uploads (new, then the backfill).
Each step is tested on the dev deployment with a real Zoho account and committed on `staging`, then cherry-picked to `master`. Production needs the user's go-ahead, then the backfill runs on production too.

### Testing
Vitest for the parsers, address matching, the de-duplication key, the per-mailbox sync batching, permissions (another person's mailbox is never reachable) and the copy queue (resume, retry, no double copy). In the browser on dev: connect, read, send to a test address, reply, attach, delete; upload, preview, download; open a project's folder; run the backfill on a few projects.

## Left to the builder
- Exact Zoho endpoints and scopes (confirm against Zoho's docs and a real token).
- The de-duplication key for mail seen in two mailboxes.
- The download ticket design.
- File and component names, table field details and index choices, batch sizes and cron intervals.

## Open with the user before production
- Which Zoho accounts to test with on dev, and whether the client's Zoho admin has to allow the app for their organisation (only if Zoho asks during the first connect).
