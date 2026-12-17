import { httpAction } from "../_generated/server";
import { internal } from "../_generated/api";

/* Where Intuit sends the browser back after "Connect" (D-242): /quickbooks/callback. It finishes the connection and returns the Admin to
   Settings > QuickBooks in the CRM they came from, with a short result. No tokens or codes are put in that address. */

export const callback = httpAction(async (ctx, req) => {
  const url = new URL(req.url);
  const state = url.searchParams.get("state");
  if (!state) return new Response("This link is not valid.", { status: 400 });
  const r = await ctx.runAction(internal.crm.quickbooks.finish, {
    state,
    code: url.searchParams.get("code") ?? undefined,
    realmId: url.searchParams.get("realmId") ?? undefined,
    denied: Boolean(url.searchParams.get("error")),
  });
  if (!r.returnTo) return new Response("The CRM address is not set up.", { status: 500 });
  return new Response(null, { status: 302, headers: { Location: `${r.returnTo}/settings/quickbooks?qbo=${r.ok ? "connected" : r.error}` } });
});
