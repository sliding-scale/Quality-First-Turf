# Connect QuickBooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Admin connects each business to QuickBooks Online from Settings, and the connection is kept alive, before Intuit's keys exist.

**Architecture:** Mirrors the Zoho Calendar connection (`convex/crm/calendarConnect.ts`): a one-use state row, a callback on the Convex site, tokens encrypted with `convex/crm/lib/calendarCrypto.ts`. Intuit calls live in one small library file so the sync work later reuses them.

**Tech Stack:** Convex (shared backend, dev deployment), Next.js 16 CRM, convex-test + Vitest.

**Spec:** `CRM/docs/superpowers/specs/2026-12-16-quickbooks-connect-design.md` (D-242)

## Global Constraints
- Env vars: `QBO_CLIENT_ID`, `QBO_CLIENT_SECRET`, `QBO_ENVIRONMENT` (`sandbox` | `production`, default `sandbox`), declared in `convex/convex.config.ts`. Token key: `CALENDAR_TOKEN_KEY`.
- Redirect address: `${CONVEX_SITE_URL}/quickbooks/callback`. Return: `<crm>/settings/quickbooks?qbo=<result>`.
- Scope `com.intuit.quickbooks.accounting`. Authorize `https://appcenter.intuit.com/connect/oauth2`; tokens `https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer`; revoke `https://developer.api.intuit.com/v2/oauth2/tokens/revoke`; API `https://sandbox-quickbooks.api.intuit.com` or `https://quickbooks.api.intuit.com`.
- Additive only: new tables, new files; `schema.ts`, `http.ts`, `crons.ts`, `convex.config.ts` get additions only. File names without hyphens under `convex/`.
- Admin only (`requireAdmin`). Tokens never returned by a public function.
- Screen ships with a skeleton and `loading.tsx` (D-034); tokens from `app/globals.css` only.

## Review Focus
1. Two businesses on the same QuickBooks company: a reconnect or refresh updates both; Disconnect of one does not revoke the other's access.
2. Intuit refuses a refresh (`invalid_grant`): every row of that company becomes `needsReconnect`, nothing is deleted.
3. The return address cannot be pointed at an outside site.
4. A state is one-use and expires after 10 minutes.
5. No keys on the deployment: `overview` says not available, `start` refuses, the page greys the buttons.

---

### Task 1: Backend (tables, Intuit library, functions, route, cron)

**Files:**
- Create: `convex/crm/lib/quickbooksApi.ts`, `convex/crm/quickbooks.ts`, `convex/crm/quickbooksHttp.ts`
- Modify: `convex/schema.ts` (add `quickbooksConnections` with `by_businessId`, `by_realmId`; `quickbooksOauthStates` with `by_state`), `convex/http.ts`, `convex/crons.ts` (daily), `convex/convex.config.ts`
- Test: `CRM/tests/quickbooks.test.ts`

**Interfaces (produces):**
- `api.crm.quickbooks.overview({})` → `{ available: boolean, environment: "sandbox" | "production", businesses: { businessId, name, connection: null | { status, companyName, connectedAt, environment, lastError } }[] }`
- `api.crm.quickbooks.start({ businessId, now, returnTo })` → `{ url }`
- `api.crm.quickbooks.disconnect({ businessId })` → `null`
- `internal.crm.quickbooks.finish({ code, state, realmId })` → `{ ok: true } | { ok: false, error, returnTo }`
- `internal.crm.quickbooks.refreshAll({})`
- `safeReturn(origin, appUrl)` in `quickbooksApi.ts` → string

- [ ] Step 1: tests with a fake Intuit `fetch`: start URL holds client id, scope, redirect, state; finish stores encrypted tokens and company name; overview leaks no token; state one-use; non-Admin refused; second business on same realm shares tokens; refresh rotates tokens; `invalid_grant` marks `needsReconnect`; disconnect revokes only for the last business on the realm; `safeReturn` refuses an outside origin; no keys → `available: false` and `start` throws.
- [ ] Step 2: run `npx vitest run tests/quickbooks.test.ts` in `CRM/`, expect failures.
- [ ] Step 3: implement.
- [ ] Step 4: run again, expect PASS; `npx tsc --noEmit` in `CRM/`.

### Task 2: Screen

**Files:**
- Create: `CRM/components/quickbooks-settings-page.tsx`, `CRM/app/(app)/settings/quickbooks/page.tsx` and `loading.tsx`
- Modify: `CRM/components/skeletons.tsx` (`QuickBooksSettingsSkeleton`), `CRM/components/settings-nav.tsx` (Admin link "QuickBooks" under Business management), `CRM/app/pipeline.css` (only if the `mc-` classes lack something)

- [ ] Step 1: page uses `overview`, Connect calls `start` with `window.location.origin` and follows the URL, Disconnect confirms in `PipelineModal`, `?qbo=` result is toasted once.
- [ ] Step 2: `npm run lint`, `npx tsc --noEmit`, `npm run build` in `CRM/`; open the page on dev without keys and see the greyed state.

### Task 3: Docs
- Modify: `convex/README.md` (module, tables, route, cron, env vars), `CRM/docs/phases.md` (note the connection is built on staging), D-242 "Built" line.
