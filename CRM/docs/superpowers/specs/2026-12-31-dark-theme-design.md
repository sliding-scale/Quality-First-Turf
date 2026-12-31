# Dark theme (design, approved by the user 2026-12-31, D-265)

## Why
Sal (client) asked for it: "I typically use dark theme." Each person chooses for themselves; nobody's screen changes unless they choose.

## Decided (user)
- A choice of **Light / Dark / Match my device**, in Settings > General and in the profile menu (top right). Default **Light**.
- Saved **per device** (localStorage, like the chosen business), not on the account. No backend change, no deploy needed for the backend.
- No white flash: the page opens in the chosen theme.
- Stays light on purpose: everything customers see (`/q`, `/i`, `/plan`, `/signoff`, `/w`), sign-in and invitation pages, the sales hand-off pages, quote and invoice PDF previews and the site plan sheet ("paper", D-182), and email bodies in Messages.
- The New Request flow keeps its own fixed look (the forms app's, D-079).
- Dark colours: dark grey-blue backgrounds (not pure black), light text, Jobber's green lightened to stay readable, dark versions of the status colours.

## Approaches considered
1. **Second set of the colour tokens** on `html.dark`, with light zones re-declaring the light set (picked: almost every colour already comes from the `:root` tokens in `globals.css`, D-117, so one block covers most screens).
2. CSS `filter: invert()` on the page: cheap, but photos, logos and status colours come out wrong. Rejected.
3. A separate dark stylesheet per area: duplicates every rule. Rejected.

## How (builder's calls)
- `--white` is the card surface and goes dark; a new `--on-accent` (always white) is used for text, icons and strokes on green, blue, red and other solid colours. Literal `white`/`#fff` in the stylesheets is replaced by the right one of the two.
- A light zone is a class (`.light-zone`) that re-declares the light tokens and `color-scheme: light`; `html.dark` sets the dark tokens and `color-scheme: dark` (native scrollbars, selects and date pickers follow).
- A small script in the root layout sets `html.dark` before paint, only on staff routes; a client component in the shell keeps it in step with the choice and with the device's setting (Match my device), and removes it when the shell unmounts.
- Inline colours in components (schedule event colours, a few error colours) get dark-safe values or tokens.
- The phone's status bar colour (`theme-color`) follows the theme.
