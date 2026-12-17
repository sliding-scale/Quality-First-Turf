/* QuickBooks Online (D-120, D-242): Intuit's sign-in and company addresses, and the calls the connection needs. Pure fetch, no Node. The
   invoice and payment sync (later) adds its own calls here. */

export const QBO_SCOPE = "com.intuit.quickbooks.accounting";
export const AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";

export type QboEnvironment = "sandbox" | "production";

export const apiBaseOf = (environment: QboEnvironment) =>
  environment === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com";

/** A QuickBooks company id (Intuit calls it realmId): digits only, so it can go into an address safely. */
export const REALM_ID = /^\d{1,32}$/;

export class QboError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
  /** Intuit no longer accepts the refresh token: the Admin has to connect again. */
  get refused() {
    return this.code === "invalid_grant" || this.status === 401;
  }
}

export type QboTokens = { accessToken: string; refreshToken: string; accessTokenExpiresAt: number; refreshTokenExpiresAt: number };
type Keys = { clientId: string; clientSecret: string };

const basic = (k: Keys) => `Basic ${btoa(`${k.clientId}:${k.clientSecret}`)}`;

async function tokenCall(k: Keys, form: Record<string, string>): Promise<QboTokens> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: basic(k), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") {
    const code = typeof body.error === "string" ? body.error : undefined;
    throw new QboError(`Intuit answered ${res.status}${code ? ` (${code})` : ""}.`, res.status, code);
  }
  const now = Date.now();
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    accessTokenExpiresAt: now + Number(body.expires_in ?? 3600) * 1000,
    refreshTokenExpiresAt: now + Number(body.x_refresh_token_expires_in ?? 8_640_000) * 1000,
  };
}

export const exchangeCode = (k: Keys & { code: string; redirectUri: string }) =>
  tokenCall(k, { grant_type: "authorization_code", code: k.code, redirect_uri: k.redirectUri });

/** Intuit hands back a new refresh token with each refresh; the old one stops working, so the new one must be stored. */
export const refreshTokens = (k: Keys & { refreshToken: string }) => tokenCall(k, { grant_type: "refresh_token", refresh_token: k.refreshToken });

/** Ends the app's access to that QuickBooks company. */
export async function revokeToken(k: Keys & { token: string }): Promise<void> {
  const res = await fetch(REVOKE_URL, {
    method: "POST",
    headers: { Authorization: basic(k), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ token: k.token }),
  });
  if (!res.ok) throw new QboError(`Intuit answered ${res.status}.`, res.status);
}

/** The QuickBooks company's name, as its owner set it. */
export async function companyName(environment: QboEnvironment, realmId: string, accessToken: string): Promise<string> {
  if (!REALM_ID.test(realmId)) throw new QboError("Not a QuickBooks company id.", 400);
  const res = await fetch(`${apiBaseOf(environment)}/v3/company/${realmId}/companyinfo/${realmId}?minorversion=75`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  if (!res.ok) throw new QboError(`Intuit answered ${res.status}.`, res.status);
  const body = (await res.json()) as { CompanyInfo?: { CompanyName?: unknown } };
  const name = body.CompanyInfo?.CompanyName;
  if (typeof name !== "string" || !name.trim()) throw new QboError("Intuit sent no company name.", 502);
  return name.trim();
}

/** Where the browser goes after Intuit: the CRM it came from when that is this CRM (CRM_APP_URL, a qualityfirstturf.com address over
 *  https, or localhost while developing), else CRM_APP_URL. Only the origin is kept, so nobody can be sent elsewhere. */
export function safeReturn(origin: string | undefined, appUrl: string): string {
  const fallback = appUrl.replace(/\/$/, "");
  if (!origin) return fallback;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return fallback;
  }
  if (fallback && u.origin === new URL(fallback).origin) return u.origin;
  if (u.protocol === "https:" && (u.hostname === "qualityfirstturf.com" || u.hostname.endsWith(".qualityfirstturf.com"))) return u.origin;
  if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return u.origin;
  return fallback;
}
