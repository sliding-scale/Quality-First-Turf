/* Where a person who already has a session goes when they open the log-in page: the address they were heading for (the `redirect_url` the
   CRM adds when it sends someone to log in), else Home. Only an address on this same site is used, so the log-in page can never be used to
   send someone elsewhere. The server's page and the browser's form both use this. */

const HOME = "/home";

/** `raw` is the redirect_url as received (it can arrive encoded twice); `host` is this site's host, for a full address. */
export function signInTarget(raw: string | null | undefined, host?: string): string {
  try {
    let v = raw ?? "";
    for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(v); i++) v = decodeURIComponent(v);
    if (!v) return HOME;
    let url: URL;
    if (v.startsWith("/") && !v.startsWith("//")) {
      url = new URL(v, "http://local");
      if (url.host !== "local") return HOME; // "/\evil.com" reads as another site
    } else {
      url = new URL(v);
      if (!host || url.host !== host) return HOME;
    }
    const path = url.pathname;
    if (path === "/" || path.startsWith("/sign-in") || path.startsWith("/accept-invite")) return HOME;
    return path + url.search;
  } catch {
    return HOME;
  }
}
