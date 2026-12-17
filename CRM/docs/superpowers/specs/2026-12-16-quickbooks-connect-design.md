# Connect QuickBooks (design, 2026-12-16)

Short design, approved by the user on 2026-12-16. Decision: D-242 (first slice of D-120).

## Intent
The client keeps its books in QuickBooks Online and wants the CRM to create invoices there and read invoices and payments back (D-120). This step builds only the **connection**: an Admin signs in to QuickBooks once per business and the CRM holds the access. We do not have Intuit's keys yet, so the code must be complete and work the moment the keys are set as env vars. The user is not yet sure this is what they want, so it is built on the `staging` branch first.

## Goals
- Settings > QuickBooks, Admin only, one row per business: status, the QuickBooks company's name, Connect, Disconnect.
- Works with no code change once `QBO_CLIENT_ID`, `QBO_CLIENT_SECRET` and `QBO_ENVIRONMENT` are set.
- The connection never lapses quietly: a daily refresh, and a visible "Needs reconnecting" when Intuit refuses.

## Non-goals
Invoice or payment sync, account mapping, "sync from" date, webhooks, Intuit's app review.

## Anti-goals
Tokens never reach the browser or the logs. Nothing breaks on a deployment without the keys.

## Approaches
1. **Copy the Zoho Calendar connection's pattern** (chosen): a one-use state row, an HTTP callback on the Convex site, tokens encrypted with the existing helper. Proven in this codebase and tested the same way.
2. A Next.js API route in the CRM for the callback: keeps the secret in Vercel, but splits token storage across two systems and the shared Convex backend already holds every other integration's secrets.
3. A third-party connector service: adds a vendor and a cost for a single OAuth flow.

## How it works
- `quickbooksConnections` (one row per business): `businessId`, `realmId`, `companyName`, `environment`, encrypted `refreshToken` and `accessToken`, their expiry times, `status` (`connected` | `needsReconnect`), `connectedAt`, `connectedBy`, `lastRefreshAt`, `lastError`. `quickbooksOauthStates`: one-use states, 10 minutes.
- `convex/crm/quickbooks.ts`: `overview` (query, Admin), `start` (mutation, Admin, returns Intuit's address), `finish` (internal action, from the callback), `disconnect` (mutation, Admin), `refreshAll` (internal action, daily cron).
- `convex/crm/quickbooksHttp.ts`: `/quickbooks/callback`, returns to `<CRM>/settings/quickbooks?qbo=<result>`.
- `convex/crm/lib/quickbooksApi.ts`: Intuit's addresses, code exchange, refresh, revoke, company name.
- Several businesses on the same QuickBooks company share one token set (see D-242).
- Screen: `CRM/components/quickbooks-settings-page.tsx`, route `app/(app)/settings/quickbooks`, a skeleton (D-034), and a link under Business management.

## Left to the builder
Copy, layout details, test shape.
