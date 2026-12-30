# Next steps (updated 2026-12-28)

Read this first in a new session, after `CLAUDE.md` and `CRM/CLAUDE.md`. It lists what is open, in order. The last client call was on 2026-12-22 (**D-258**); the one before was 2026-12-01 (D-169), and everything due from that call (site plan, visit form redesign, home screen app) is built. People: Faarid Qureshi is the user's manager; Sal (Salvador Torres) and May (Mayelin Del Monte) are the client.

## Order of work (agreed 2026-12-22, D-258)
1. **WhatsApp and texting go live** (current milestone).
2. **Finance**, the last milestone of the current project: QuickBooks sync (D-120; the connection is built on the `staging` branch, D-242) and a financial health snapshot.
3. **Marketing**, only after both sides approve a written scope.

## 1. WhatsApp and texting
- **Send the client the requirements as three separate messages**: WhatsApp, texting and QuickBooks (Faarid's request).
- **Meta:** a new Meta Business account for Launchpad, separate from the Turf and Patios Facebook pages; May may create it and gives us access while we build. Meta needs the legal name, the IRS EIN letter, address, a contact person, and a privacy policy page and a text-messaging terms page on the website (the terms page does not exist yet, D-243). Approval takes 1 to 3 weeks.
- **Twilio:** we create the account; the client's own card goes on it (D-243). Carrier registration needs the same business details.
- **WhatsApp replies cost money** after the first 1,000 a month per number (Meta, from 2026-10-01), and without a payment method Meta stops delivering them: the WhatsApp account needs the client's card. Details and sources in `docs/marketing-internal-notes.md`.
- In the app, texting (D-097) and WhatsApp (D-102) are built and paused inside Messages (D-119).

## 2. Finance
- Merge or rebuild the QuickBooks connection from `staging` only when the user says so; then invoice and payment sync, account mapping and the "sync from" date (D-120).
- The financial health snapshot: **waiting on May** for what it should show.

## 3. Marketing (not started; scope not agreed)
Our understanding is in the Claude Doc https://claude.ai/artifact/23wEm31qagAR29oscocsVK; internal notes in `docs/marketing-internal-notes.md`. The client is writing their own scope document. Build nothing until one scope is approved (D-020, D-258).

## Built on dev, check whether production has it (deploying needs the user's go-ahead)
- Messages > Email per-address tabs (D-255) and the other mail fixes of 2026-12-22 and later (D-248 to D-253, D-256).
- AI grass pictures (D-221): try real yard photos on a phone; set `GEMINI_API_KEY` and prepaid credit on production.

## Client feedback of 2026-12-29 (D-259)
Built on dev 2026-12-29 (plan: `docs/superpowers/plans/2026-12-29-client-feedback.md`): the site plan's wrong lot (Riverside fix, "Is this the right lot?" with Pick another lot), bulk import for materials and kits, default kits on a product, the price-list suggestions in the Name box with the service's questions, quotes without a project, the in-page picture viewer, phone fields formatted on leaving, questions open, add-on prices, and no client search in New Request. To do: check them in the browser on dev, then production with the user's go-ahead. **For May:** four add-ons have no item in Products & Services (Concrete / Rock; Additional 2" of Demolition; Additional 2" of Demolition & Regrade; Additional 2" of Base). **Sal answered (D-260):** item 8 is a PDF version (Download PDF built) and item 10 is "product type" (products grouped by product type, built on our reading; Sal was asked to say more, so it may be refined). **D-261 (2026-12-30):** the price list's spelling fixed on dev (run `crm/catalogueSpelling:run` on production after deploying, with the user's go-ahead); quotes on the project's Overview with Send and Download PDF; the forms app has the phone, open-folds and picture-viewer changes and a tighter Questions step on a phone. Site plan categories are editable by May (D-262).

## Smaller open items
- **Kits in the takeoff:** May saw no kits or products on the call (2026-12-22). Check what production has for her business before she adds them by hand.
- **Site plan:** show it to Sal; check the placed items' counts against the quote.
- **Visit form:** which services priced "each" (Pavers, Concrete, Fire Pits and the like) should have one Quantity field instead of areas.
- **Home screen app (D-179):** try the install on a real iPhone and Android phone at launchpad.qualityfirstturf.com.
- **Legacy jobs:** import in-progress jobs' quotes straight into the database once May sends them (`convex/crm/quoteImport.ts`).
- **Conversation notes sent to the client** (Sal's ask): notes a client can receive by email, kept apart from internal notes. Not started.
- **May's documents** (in the user's Downloads): the thermal reflection disclaimer (about 4,100 characters; disclaimers are capped at 3,000, `convex/crm/lib/disclaimers.ts`) and the concrete contract template (balance due on completion vs. within 30 days; its phone and Gmail differ from Settings > Businesses). Natural fit: contract templates per service, filled from the quote.
- A sealed PDF of the signed contract is not built; "Print or Save PDF" is what exists.
- Phone leftovers: New Request step names cut off at 360px; one Quotes list cell 7px too wide.
- The old "contract upload / signature save error" was never reproduced; ask for a screenshot before looking again.

## Reminders still open
- **Parked (2026-12-24): Bcc'd mail in the alias tabs (D-257).** Only if it turns out to be needed.
- Confirm each business's address and licence number (Settings > Businesses), and ask the supervisor for the quote wording.
- **"Turf roll 15 ft"** is a material on **dev only** (Landscape, unit roll, cost $1,200, formula `area / 1500`). It may be test data; find out before copying it to production or deleting it.
- Two decisions share the number **D-240** in `docs/decisions.md` (the property's entrance, and the services breakdown part 2). Refer to them by title.

## Not for Claude
Rotating system passwords (with May), confirming the info@ login, and moving the Google Drive "shared with me" files (price list, icons) to Zoho WorkDrive are for the user and Faarid. Sal renews the qualityfirstturf.com domain on Squarespace (it had lapsed, D-258).

## Lessons
- **Another Claude session may work in this repo at the same time.** Check `git status` and the newest decision number before writing, and never use `git stash`.
- `npx convex dev` may already be running; if a backend change does not show, `npx convex dev --once` pushes it to **dev**. Production only with the user's go-ahead.
- A stylesheet later in `app/layout.tsx`'s import list (`construction.css` after `globals.css`) wins at equal specificity.
