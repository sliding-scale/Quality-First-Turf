# AI pictures: an area shown with a chosen grass (D-221)

Status: approved and built on dev, 2026-12-14.

## Why
On site, in front of the customer, the salesperson takes photos of the areas to be done. The client wants them to show the customer, there and then, what an area would look like with a specific grass (Budget Friendly, Pasadena, Players Choice…), made by AI from ready-made prompts, so the result is consistent and nobody types a prompt. It is a selling tool: a believable picture in under half a minute.

## Decided by the user (D-221)
- Made **on site, in front of the customer**, by the salesperson on a phone.
- **Marking: option 3.** One tap by default and the AI finds the lawn; if it changed the wrong part, the salesperson paints the area with a finger and tries again.
- **Google Gemini only** (no FLUX, no switch between AIs). The key is `GEMINI_API_KEY` in the Convex environment, a separate key for dev and production (both set, 2026-12-14). Image making needs billing on the Google Cloud project; until then every request is refused ("quota exceeded"), checked on dev 2026-12-14.

## Goals
1. From any photo of an area on the Visit tab, one tap gives the same photo with the chosen grass laid in, in about 10 to 30 seconds.
2. One ready-made prompt per grass, written once by the office and used by everyone.
3. Every picture kept with the area, so it can be shown again, put on a quote line, or sent.
4. Spending cannot run away.

## Non-goals
- Pictures of rock, pavers, plants or lighting (turf first; the same machinery can take other products later).
- 3D models or walk-throughs.
- Pictures made from the site plan drawing.
- Any AI other than Gemini.

## Anti-goals
- A picture that changes the house, the driveway or the sky: it misleads the customer.
- The key reaching the phone, or a bill nobody saw coming.
- A spinner with no end on a weak signal.

## Approaches (picked: our backend calls Gemini directly)
1. **Our backend calls Gemini directly (picked).** A Convex action sends the photo, the product's own photo and the prompt; the key stays on the server. One provider, one bill (user's choice).
2. The phone calls Gemini itself. Rejected: the key would be on every phone.
3. A middleman service. Rejected: the user chose Gemini only.

## The design

### Where it is
On the **Visit** tab, each area's photos (Front Yard › Area A) get a **Generate with AI** button. It opens a full-screen picture view on a phone:

```
┌ Area A · Front Yard ────────────── ✕ ┐
│  [ photo ]            [ with grass ]   │   side by side on a laptop,
│                                        │   one above the other on a phone,
│  Grass: [ Pasadena ▾ ]   (Make)        │   a slider to compare
│  ( Paint the area )  ( Try again )     │
│  Saved to Area A's photos · AI         │
└────────────────────────────────────────┘
```

1. Pick the grass (the list is the grasses that have a prompt; the area's own product first if the visit names one).
2. **Make** → "Making your picture… about 20 seconds" with a cancel. The picture appears beside the photo, and a before/after slider lets the customer compare.
3. It is **saved at once** to that area's photos, marked **AI** and the grass's name, so it survives a lost signal and shows up wherever visit photos do (the quote line's photos, the work package).
4. **Paint the area** (option 3): the photo opens full screen, the salesperson paints over the part to change with a finger (a brush size slider, Undo, Clear), then Make again. The painted part is sent to Gemini as a copy of the photo with that part tinted, plus the words "change only the tinted part" (Gemini has no mask input; this is its usual way).
5. **Try again** makes another version; every version is kept, the newest first, and any can be deleted (ConfirmDelete).

### The prompts (Settings › Grass prompts)
A list each business edits (golden rule D-091, step 3), one row per grass: the grass's name, its photo (the product photos we already have for every turf in `public/images/products`, or an uploaded one), the prompt, and on/off. It starts with a prompt for each turf in the product list, all built from one tested template, e.g.:

> Edit the first photo. Replace only the existing lawn, dirt or bare ground with the artificial turf shown in the second photo ({grass name}): same blade colour, length and density, laid flat and even, with clean edges along paths, borders and planters. Keep everything else exactly as it is: the house, driveway, paths, plants, trees, fences, sky, shadows, people and cars, the camera angle and the lighting. Photorealistic, natural daylight, no text.

The office tunes the wording for free in Google AI Studio first (it makes images there without billing), then pastes it here. An Admin can also choose the Gemini image model in the same settings (default `gemini-3.1-flash-image`, the fast one; `gemini-3-pro-image` for higher quality at about twice the cost).

### Limits and cost
- A **daily limit per business** (Settings, default 50 pictures a day), shown to the salesperson when it is reached ("Today's AI pictures are used up; ask the office"). My call.
- Rough cost at 2026 prices: about 4 to 7 cents a picture with the fast model, so 50 a day is at most about $3.50 a day. A Google Cloud budget alert is recommended on each project.
- Who may make pictures: anyone who can edit the project's visit (the existing permission).

### When it cannot make a picture
- **Billing not on / key missing:** the button shows "AI pictures aren't switched on yet" and does nothing else (today's state).
- **Gemini refuses or times out (60 s):** "The picture could not be made. Try again." The photo is untouched; nothing is charged by us.
- **No signal:** the request starts only with a connection; the saved photo is the safety net.

### Privacy
The photo goes to Google to be edited. On a paid (billed) Gemini API project Google does not use the content to improve its products (its paid-tier terms); the free AI Studio website may, so only test photos go there. Pictures are kept in our own storage like other visit photos.

### Data (additive)
- `grassPrompts` (per business): name, product photo path or stored photo, prompt, active, position; seeded from the product list on first open.
- `aiPictureSettings` on the business (or a small table): model, daily limit.
- Visit photos gain an optional `ai: { prompt id, grass name, model, made at, by }` so an AI picture is marked and never mistaken for a real photo.
- A per-day count per business for the limit.
- `GEMINI_API_KEY` already allowed in `convex.config.ts`.

## Left to the builder
The exact screen styling (Jobber-like, D-019), the slider, the brush, image sizes sent (the photo is scaled to about 1536 px on its long side before sending).

## How it is checked
- Tests: prompts list (permissions, seeding), the daily limit, the request built for Gemini (with and without a painted area) against a stubbed Gemini answer, the "not switched on" state, a refused request, saving as an AI photo.
- With billing on: the client's own yard photos × Budget Friendly, Pasadena, Players Choice, judged by the user and the client before it is shown to customers.
