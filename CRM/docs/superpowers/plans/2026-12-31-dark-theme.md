# Dark theme Implementation Plan

**Goal:** Light / Dark / Match my device per device, for the staff app only.
**Architecture:** Dark values of the `:root` tokens on `html.dark`; `.light-zone` re-declares the light ones. A pre-paint script and a shell component set the class.
**Spec:** `docs/superpowers/specs/2026-12-31-dark-theme-design.md`

## Global Constraints
- Default Light. Storage key `qft-theme` (`light` | `dark` | `system`), localStorage via `lib/store.ts`.
- Staff routes only (`app/(app)`); public, auth and hand-off routes never get `html.dark`.
- No new hex where a token exists (D-117). Motion rules (D-037) unchanged.

## Review Focus
- Native controls (select menus, date pickers, scrollbars) in dark: `color-scheme: dark`.
- Text on solid colours (green buttons, badges, avatars) must stay white: `--on-accent`.
- Schedule event blocks (inline pastel backgrounds from `lib/schedule.ts`) must stay readable.
- Device switching dark/light while "Match my device" is chosen: follows live.
- Signing out from dark: sign-in page must be light.

### Task 1: Tokens
- Add `--on-accent: #fff` to `:root`; replace `color|fill|stroke: var(--white)` and literal `white/#fff` used as foreground with `var(--on-accent)`; literal `white/#fff` used as background/border with `var(--white)`, across the staff stylesheets (not `intake.css`, `intake-flow.css`).
- `:root, .light-zone { color-scheme: light }`; `html.dark { dark tokens; color-scheme: dark }`; `.light-zone` repeats the light token values.
- Verify: light theme looks unchanged (build + browser spot check).

### Task 2: Choice and switching
- `lib/theme.ts`: `type ThemeChoice = "light" | "dark" | "system"`, `useThemeChoice(): [ThemeChoice, (c: ThemeChoice) => void]`, `applyTheme(choice)`.
- Root layout: pre-paint script (path check excludes `/q/ /i/ /plan/ /signoff/ /w/ /sign-in /accept-invite /sales-access`); `theme-color` per scheme.
- `ThemeSync` in the shell: applies the choice, follows `prefers-color-scheme` for `system`, removes the class on unmount.
- Settings > General: a Theme dropdown. Profile menu: the three choices.

### Task 3: Light zones and inline colours
- `.light-zone` on the `.nrf` wrapper, PDF previews, the site plan sheet, email bodies.
- Inline colours: error `#b3261e` → `var(--error)`; schedule events keep pastel backgrounds with fixed dark text in dark; Clerk appearance untouched (auth stays light).

### Task 4: Check
- `npx tsc --noEmit`, `npm run lint`, `npm run build`; browser pass over Home, Schedule, Clients, a project, Quotes, Settings, a dialog and a menu in dark at desktop and 393 px.
