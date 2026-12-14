# AI grass pictures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From any area photo on the Visit tab, a salesperson on a phone makes, in about 10–30 seconds, the same photo with a chosen grass laid in by Google Gemini, from ready-made per-grass prompts, with a "Paint the area" fallback, every picture kept with the area and a daily limit per business.

**Architecture:** A Convex action reads the source photo (and an optional painted copy) from storage, fetches the grass's product photo, calls Gemini's `generateContent` with the photo, the grass photo and the grass's prompt, stores the returned image and records it in an `aiPictures` table linked to the visit area. The Visit read path merges these pictures into each area's photos, marked AI. Prompts, the model and the daily limit are per-business settings.

**Tech Stack:** Next.js 16 / React 19 (plain CSS), Convex (actions + `fetch`), Gemini API REST (`generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`), vitest + convex-test.

**Spec:** `CRM/docs/superpowers/specs/2026-12-14-ai-grass-pictures-design.md` (approved 2026-12-14, D-221).

## Global Constraints
- Dev deployment only (`npx convex dev --once` from the repo root); never `convex deploy`, never `--prod`.
- Gemini only. Key `GEMINI_API_KEY` from the Convex environment, read only inside actions; never sent to the browser, never logged.
- Default model `gemini-3.1-flash-image`; allowed models: `gemini-3.1-flash-image`, `gemini-3-pro-image`. Daily limit default 50 pictures per business per calendar day in the business's time zone; settable 0–500 (0 = off).
- Request timeout 60 s. Source photos over 15 MB are refused ("This photo is too large for an AI picture"), before any call.
- Every new CRM function starts with an access check (`convex/crm/lib/access.ts`): making/deleting a picture needs edit on the project's pipeline module (`requireProject(ctx, o, pipelineModule(o.pipeline), "edit")`); listing prompts needs business access; editing prompts/settings needs `requireModule(ctx, businessId, "settings", "edit")`.
- Additive schema only; no hyphens in file names under `convex/`.
- Product photos are fetched from the public site: `https://launchpad.qualityfirstturf.com` + the path from `productPhotoPath` (`convex/shared/productPhotos.ts`) — the files are public static assets; an uploaded grass photo is read from storage instead.
- The prompt template (exact text, `{grass}` and `{look}` filled per grass):
  "Edit the first photo. Replace only the existing lawn, dirt or bare ground with the artificial turf shown in the second photo ({grass}{look}): same blade colour, length and density, laid flat and even, with clean edges along paths, borders and planters. Keep everything else exactly as it is: the house, driveway, paths, curbs, pavement, road markings and the street, plants, trees, fences, sky, shadows, people and cars, the camera angle and the lighting. Do not change any colours outside the lawn. Photorealistic, natural daylight, no text."
  With a painted copy, a third image is sent and this is appended: "The third image is the same photo with the part to change tinted magenta: change only that part."
- Error texts (exact): not switched on (no key, or Gemini 402/403 billing): "AI pictures aren't switched on yet."; limit reached: "Today's AI pictures are used up. Ask the office."; any other failure: "The picture could not be made. Try again."
- UI rules from CRM/CLAUDE.md: Jobber-like and minimal, phone-first for this screen, 44 px touch targets, skeletons and `loading.tsx` for new pages, `.table` + `<colgroup>`, `ConfirmDelete` for deletes, hover feedback, motion 120–260 ms, red-on-submit validation, tokens not hex.
- Tests: `cd CRM && npx vitest run <files>`; the 27 known failures in `access.test.ts` and `invitations.test.ts` are unrelated. Gemini is always stubbed in tests (`vi.stubGlobal("fetch", …)`).
- Record decisions in `CRM/docs/decisions.md` D-221 as built; no commits.

## Review Focus
1. A Gemini answer with no image part (a text-only refusal or a safety block) → the "could not be made" error, nothing stored, the day's count not used up. → Task 2 test `no image in the answer`.
2. Two pictures started at once when one is left under the limit → only one runs (the count is reserved in a mutation before the call and released on failure). → Task 2 test `limit reserved before the call`.
3. A painted copy or source photo from another project or business → refused. → Task 2 test `foreign photo refused`.
4. The visit's own autosave never drops an AI picture (AI pictures are not written into `visitSheets` photo arrays). → Task 3 test `visit save keeps AI pictures`.
5. Billing switched off mid-day (Gemini 402) → "not switched on" message, count released. → Task 2 test.

---

### Task 1: Settings data — grass prompts, AI settings, starter prompts

**Files:** Modify `convex/schema.ts`; create `convex/crm/aiPrompts.ts`, `convex/crm/lib/aiPictureRules.ts`; test `CRM/tests/aiPrompts.test.ts`.

**Interfaces — produces:**
- Table `grassPrompts { businessId, name, look: string, photoPath?: string, photoId?: Id<"_storage">, active: boolean, position: number, updatedAt, updatedByName }`, index `by_business_and_position`.
- `businesses.aiPictures?: { model: "gemini-3.1-flash-image" | "gemini-3-pro-image"; dailyLimit: number }` (absent = defaults).
- `aiPictureRules.ts` (pure): `PROMPT_TEMPLATE`, `PAINTED_SUFFIX`, `promptFor(name, look, painted: boolean): string`, `DEFAULT_MODEL`, `MODELS`, `DEFAULT_DAILY_LIMIT = 50`, `ERRORS` (the three exact texts), `STARTER_GRASSES: { name, look }[]` — one per product in `convex/shared/productPhotos.ts` with a short look description (e.g. Pasadena "olive and lime green, medium blades", Players Choice "bright green, shorter, sport-style blades"; the implementer writes one for each product from its photo).
- `api.crm.aiPrompts.list({ businessId })` (business staff) → rows by position with `photoUrl` (storage URL or the public product path); `ensureStarter({ businessId })` (business staff; once per business, like `sitePlanAssets.ensureStarter`); `save({ businessId, id?, name, look, photoId?, removePhoto?, active })` and `remove({ id })` (settings edit; photo rules as in `sitePlanAssets.save`: image only, ≤ 10 MB, not used elsewhere); `settings({ businessId })` → `{ model, dailyLimit, usedToday }` (whether AI is switched on is learnt from the first `make`, which answers "not switched on" without a key or credit); `saveSettings({ businessId, model, dailyLimit })` (settings edit, validates model in MODELS and 0 ≤ limit ≤ 500).
- [ ] **Step 1: Write failing tests**: starter added once with one row per product, photoPath from `productPhotoPath`; `promptFor` fills name/look and appends the painted suffix; access (sales lists; only settings edit saves/removes; outsider refused); validation (name 1–60, look ≤ 200); `saveSettings` rejects an unknown model and a limit of 501.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/aiPrompts.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; push to dev.

### Task 2: Making a picture (the Gemini action)

**Files:** create `convex/crm/aiPictures.ts`, `convex/crm/lib/gemini.ts`; modify `convex/schema.ts`; test `CRM/tests/aiPictures.test.ts`.

**Interfaces — consumes** Task 1. **Produces:**
- Table `aiPictures { businessId, opportunityId, eventId: Id<"calendarEvents">, areaId: string, sectionId?: string, sourcePhotoId: Id<"_storage">, storageId: Id<"_storage">, promptId: Id<"grassPrompts">, grassName: string, model: string, painted: boolean, createdAt, createdByName }`, indexes `by_opportunity` (["opportunityId", "createdAt"]) and `by_storage` (["storageId"]).
- Table `aiPictureDays { businessId, day: string /* YYYY-MM-DD business time */, count: number }`, index `by_business_and_day`.
- `lib/gemini.ts` (pure): `buildRequest({ photo: { mime, b64 }, grass: { mime, b64 }, painted?: { mime, b64 }, prompt }): object` (parts order: photo, grass, painted?, text); `readImage(json): { mime: string; b64: string } | null` (first `inlineData` part); `classify(status: number, json): "not_enabled" | "failed"` (402/403 → not_enabled).
- `api.crm.aiPictures.make` (action) `({ opportunityId, eventId, areaId, sectionId?, sourcePhotoId, promptId, paintedPhotoId? }) → { ok: true, id, url } | { ok: false, error: string }`: checks access and that `sourcePhotoId` is a photo of that visit area/section and `paintedPhotoId` was uploaded by this user for this picture (internal query); missing key → not switched on; reserves one from the day's count via an internal mutation (refuses at the limit); reads blobs; 60 s timeout (`AbortController`); on success stores the image (`ctx.storage.store`) and inserts the row; on any failure releases the reservation and returns the exact error text.
- `api.crm.aiPictures.remove({ id })` (pipeline edit; deletes the stored image and the row).
- [ ] **Step 1: Write failing tests** with a stubbed `fetch`: success stores one picture and counts one; `no image in the answer` → failed, nothing stored, count released; Gemini 402 → "AI pictures aren't switched on yet.", count released; no key → same message, no fetch made; `limit reserved before the call` (limit 1, two calls → one success, one "used up"); `foreign photo refused`; a painted copy adds the third image and the suffix to the request; 16 MB source refused before any fetch; remove deletes storage and row; access (installer without the project, outsider) refused.
- [ ] **Step 2: Run** `cd CRM && npx vitest run tests/aiPictures.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; push to dev; then one live call on dev with a generated or stock yard photo (no real customer photo) to confirm the request shape works against the real API — note the result and cost in the report.

### Task 3: AI pictures on the Visit tab's read path

**Files:** modify `convex/crm/opportunityVisit.ts` (the `photosOf`/area mapping), test `CRM/tests/aiPictures.test.ts` (add) and the visit tests if their expected shapes change.

**Interfaces — produces:** each area and section in the Visit query carries `aiPictures: { id, url, grassName, painted, createdAt, sourcePhotoId }[]` (newest first) for that event/area/section; real `photos` unchanged. Anything else that lists visit photos for quote lines (search for `visitPhotoIds` pickers) shows AI pictures too, labelled "AI".
- [ ] **Step 1: Failing tests**: the visit query returns the picture under the right area/section; `visit save keeps AI pictures` (saving the visit sheet with its photo arrays leaves `aiPictures` untouched); another project's pictures never appear.
- [ ] **Step 2–4**: run, implement, run → PASS.

### Task 4: Settings › AI pictures page

**Files:** create `CRM/app/(app)/settings/ai-pictures/page.tsx`, `loading.tsx`, `CRM/components/ai-pictures-settings.tsx`; modify `CRM/components/settings-nav.tsx` (link after Site plan items, shown to Admins and settings viewers), `CRM/components/skeletons.tsx`.

**Produces:** a page with the **Model** dropdown (fast / higher quality, with the rough cost per picture) and **Daily limit** (digits only), saved with Save; below it the **Grass prompts** table (colgroup: Photo 64 px, Grass 30%, Look 50%, Active 10%, actions 56 px), Add / edit dialog (Name, Look, Photo upload/remove, Active), Remove through ConfirmDelete; a read-only box showing the full prompt template; `ensureStarter` on first open; read-only for people without settings edit.
- [ ] **Step 1:** Build; tsc + eslint clean.
- [ ] **Step 2:** In Chrome on dev: starter rows; edit a look; Add/Remove; red-on-submit; 393 px; hover.

### Task 5: "Generate with AI" on the Visit tab (phone first)

**Files:** create `CRM/components/ai-picture-dialog.tsx`, `CRM/components/paint-area.tsx`, `CRM/app/ai-pictures.css` (import in `CRM/app/layout.tsx`); modify the Visit tab's photo strip component (find where area/section photos render in `CRM/components/visit-tab.tsx` / `visit-card.tsx`).

**Produces:**
- A **Generate with AI** button on each area/section photo strip (people who can edit the visit). Opens a full-screen dialog on a phone (a large modal on desktop): photo picker (that area's photos, the tapped one first), **Grass** dropdown (active prompts, the area's own `product` first if it has one), **Make**.
- While making: "Making your picture… about 20 seconds" with Cancel (ignores the late answer); on success a **before/after slider** over the photo; it is already saved (Task 2), shown under the strip with an "AI · Pasadena" tag; **Try again**; previous versions as a small strip, each deletable (ConfirmDelete).
- Errors shown inline with the exact texts.
- **Paint the area:** full-screen canvas over the photo, finger/mouse brush (size slider), Undo, Clear, Done → a copy of the photo with the painted part tinted magenta (#ff00ff at 45%), scaled to at most 1536 px on its long side, uploaded via `api.crm.noteFiles.generateUploadUrl`, then `make` with `paintedPhotoId`.
- AI pictures in photo strips carry a small "AI" badge everywhere they show.
- [ ] **Step 1:** Pure helpers first with tests where logic exists (e.g. `scaleToFit(w, h, max)` and the tint compositing parameters) in `CRM/lib/ai-picture.ts`, `CRM/tests/aiPicture.test.ts`.
- [ ] **Step 2:** Build the dialog and paint tool; tsc + eslint clean.
- [ ] **Step 3:** In Chrome on dev, with a generated or stock yard photo added to a test project's visit: Make, slider, Try again, delete a version, Paint the area then Make, the limit message (set the limit to 1), 393 px touch. (The "not switched on" path is covered by Task 2's tests.)

### Task 6: Docs and wrap-up
- [ ] Update D-221 (built on dev, what was checked), `CRM/docs/phases.md`, `CRM/docs/next-steps.md`, `convex/README.md` (new tables and functions, `GEMINI_API_KEY`), and the spec's status line.
- [ ] Full suite `cd CRM && npx vitest run` (only the 27 known failures), tsc, lint, push to dev.

## Final review
A fresh reviewer on the most capable model reads the whole change against the spec and this plan's Review Focus; Critical and Important findings are fixed with a failing test first.
