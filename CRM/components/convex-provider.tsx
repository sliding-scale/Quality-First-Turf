"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/** What the last token looked like, for the "your sign-in was not accepted" screen. Claim names, issuer and audience only. */
export type TokenInfo = { source: "template" | "session" | "none"; issuer: string; audience: string; claimNames: string[] };
let lastToken: TokenInfo = { source: "none", issuer: "", audience: "", claimNames: [] };
export const getTokenInfo = () => lastToken;

function remember(token: string, source: "template" | "session") {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part)) as Record<string, unknown>;
    const aud = claims.aud;
    lastToken = {
      source,
      issuer: typeof claims.iss === "string" ? claims.iss : "",
      audience: Array.isArray(aud) ? aud.join(",") : typeof aud === "string" ? aud : "(none)",
      claimNames: Object.keys(claims).sort(),
    };
  } catch {
    lastToken = { source, issuer: "", audience: "", claimNames: [] };
  }
}

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
const convex = url ? new ConvexReactClient(url) : null;

/* Why the token fetch retries (2026-12-07, D-183): Clerk's tokens live about a minute, so Convex fetches a new one about every minute. If a
   single fetch comes back empty, Convex stops trying and treats the person as logged out for good, and the app then sent them to the log-in
   page, where Clerk (which still had the session) said "You're already signed in." A dropped connection (the WebSocket's code 1006) or a
   phone waking from sleep is enough to make one fetch fail. So a failed fetch is tried again for about half a minute (sooner once the browser
   is back online) while Clerk still has a session, and only then reported as no token. A person who is really logged out gets no token at once. */
const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15000];

/** Waits `ms`, or less if the browser comes back online in the meantime. */
function waitOrOnline(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done);
  });
}

type GetToken = ReturnType<typeof useAuth>["getToken"];

/**
 * One attempt at the signed-in person's token. Convex's own Clerk adapter sends Clerk's plain *session token* whenever that token says
 * aud "convex" (which Clerk's Convex integration switch causes), and then never uses the "convex" token template. The session token has
 * no email, so the CRM could not tell who signed in (D-048). This asks for the "convex" template first, which carries the email, and falls
 * back to the session token only if the template cannot be had.
 */
async function tokenOnce(getToken: GetToken, skipCache: boolean): Promise<string | null> {
  try {
    const fromTemplate = await getToken({ template: "convex", skipCache });
    if (fromTemplate) {
      remember(fromTemplate, "template");
      return fromTemplate;
    }
  } catch {
    // No "convex" template on this Clerk instance, or the network failed: try the session token below.
  }
  try {
    const fromSession = await getToken({ skipCache });
    if (fromSession) remember(fromSession, "session");
    return fromSession;
  } catch {
    return null;
  }
}

/** Lets the access gate ask Convex to start signing in again, after the backend turned the person away (see access-gate.tsx). */
type AuthRetry = { autoRetries: number; retry: () => void; settled: () => void };
const AuthRetryContext = createContext<AuthRetry>({ autoRetries: 0, retry: () => {}, settled: () => {} });
export const useConvexAuthRetry = () => useContext(AuthRetryContext);
/** Carries the "try again" counter into useAuthFromClerk, which Convex calls inside its own provider. */
const NonceContext = createContext({ nonce: 0 });

function useAuthFromClerk() {
  const { isLoaded, isSignedIn, getToken, orgId, orgRole, sessionId } = useAuth();
  const clerk = useClerk();
  const { nonce } = useContext(NonceContext);
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      for (let attempt = 0; ; attempt++) {
        const token = await tokenOnce(getToken, forceRefreshToken || attempt > 0);
        if (token) return token;
        // Clerk has no session: really logged out, so there is nothing to wait for. Out of tries: report it.
        if (!clerk.session || attempt >= RETRY_DELAYS_MS.length) return null;
        await waitOrOnline(RETRY_DELAYS_MS[attempt]);
      }
    },
    // A new function (so Convex starts again) whenever the session changes, or when the access gate asks for another try (`nonce`).
    // getToken is not stable, so it is left out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgId, orgRole, sessionId, nonce],
  );
  return useMemo(() => ({ isLoading: !isLoaded, isAuthenticated: isSignedIn ?? false, fetchAccessToken }), [isLoaded, isSignedIn, fetchAccessToken]);
}

/** Connects the app to the shared Convex deployment named in NEXT_PUBLIC_CONVEX_URL, sending the signed-in person's Clerk token with every call. */
export function ConvexClientProvider({ children }: { children: ReactNode }) {
  const [nonce, setNonce] = useState(0);
  const [autoRetries, setAutoRetries] = useState(0);
  const retry = useCallback(() => {
    setAutoRetries((n) => n + 1);
    setNonce((n) => n + 1);
  }, []);
  const settled = useCallback(() => setAutoRetries(0), []);
  const retryValue = useMemo(() => ({ autoRetries, retry, settled }), [autoRetries, retry, settled]);
  const nonceValue = useMemo(() => ({ nonce }), [nonce]);
  if (!convex) {
    return (
      <main style={{ padding: 32, maxWidth: 560 }}>
        <h1>Backend not configured</h1>
        <p>Set <b>NEXT_PUBLIC_CONVEX_URL</b> in <b>CRM/.env.local</b> to the dev deployment&apos;s URL, then restart the dev server.</p>
      </main>
    );
  }
  return (
    <AuthRetryContext.Provider value={retryValue}>
      <NonceContext.Provider value={nonceValue}>
        <ConvexProviderWithAuth client={convex} useAuth={useAuthFromClerk}>
          {children}
        </ConvexProviderWithAuth>
      </NonceContext.Provider>
    </AuthRetryContext.Provider>
  );
}
