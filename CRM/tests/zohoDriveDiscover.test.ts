/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { encryptToken } from "../../convex/crm/lib/calendarCrypto";
import { seeded } from "./pipelineSeed";

/* Finding the person's WorkDrive (team and private space) when they connect Zoho, and again from Sync now.
   WorkDrive answers 415 to a request that does not ask for JSON:API (Accept: application/vnd.api+json), which is what My Zoho showed (2026-12-21). */

const KEY = Buffer.alloc(32, 7).toString("base64");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeZoho() {
  const z = { driveCalls: [] as { path: string; accept: string }[] };
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === "/oauth/v2/token") return json({ access_token: "AT-fresh", expires_in_sec: 3600 });
    if (!url.pathname.startsWith("/workdrive/api/v1")) return json({ message: "not found" }, 404);
    const accept = new Headers(init?.headers).get("accept") ?? "";
    const p = url.pathname.replace("/workdrive/api/v1", "");
    z.driveCalls.push({ path: p, accept });
    if (accept !== "application/vnd.api+json") return new Response("", { status: 415 });
    if (p === "/users/me") return json({ data: { id: "U1", type: "users" } });
    if (p === "/users/U1/teams") return json({ data: [{ id: "T1", type: "teams" }] });
    if (p === "/teams/T1/currentuser") return json({ data: { id: "M1", type: "users" } });
    if (p === "/users/M1/privatespace") return json({ data: [{ id: "PS1", type: "privatespace" }] });
    return json({ message: "not found" }, 404);
  };
  return { z, impl };
}

async function world() {
  const w = await seeded();
  const zoho = fakeZoho();
  vi.stubGlobal("fetch", zoho.impl);
  const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.email === "sales-1@example.com")!;
  const refreshToken = await encryptToken("RT-secret", KEY);
  const account = () => w.base.run((ctx) => ctx.db.query("zohoAccounts").withIndex("by_userId", (q) => q.eq("userId", sam._id)).unique());
  return { ...w, zoho, sam, refreshToken, account };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
  process.env.ZOHO_CAL_CLIENT_ID = "cal-client";
  process.env.ZOHO_CAL_CLIENT_SECRET = "cal-secret";
  process.env.CALENDAR_TOKEN_KEY = KEY;
  process.env.CONVEX_SITE_URL = "https://site.convex.test";
  process.env.CRM_APP_URL = "https://crm.test";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("finding the person's WorkDrive", () => {
  it("connecting Zoho finds the team and private space, asking WorkDrive for JSON:API", async () => {
    const w = await world();
    await w.base.action(internal.crm.zohoAccount.saveFromGrant, {
      userId: w.sam._id, accountsUrl: "https://accounts.zoho.com", refreshToken: w.refreshToken, accessToken: "AT-sam", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x", now: Date.now(),
    });
    const a = (await w.account())!;
    expect(a.driveTeamId).toBe("T1");
    expect(a.drivePrivateSpaceId).toBe("PS1");
    expect(a.lastError).not.toContain("WorkDrive");
    expect(w.zoho.z.driveCalls.every((c) => c.accept === "application/vnd.api+json")).toBe(true);
  });

  it("Sync now looks for WorkDrive again when it was not found, and clears the WorkDrive note", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      await ctx.db.insert("zohoAccounts", {
        userId: w.sam._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken: w.refreshToken, accessToken: "AT-sam", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: false, driveEnabled: true, mailAccounts: [], connectedAt: 1, lastError: "Mail: no mailbox. WorkDrive: Zoho request failed (415).",
      });
    });
    await w.sales.mutation(api.crm.zohoAccount.syncNow, {});
    await w.base.finishAllScheduledFunctions(vi.runAllTimers);
    const a = (await w.account())!;
    expect(a.driveTeamId).toBe("T1");
    expect(a.drivePrivateSpaceId).toBe("PS1");
    expect(a.lastError).toBe("Mail: no mailbox.");
  });

  it("Sync now does not look again when WorkDrive is already found or turned off", async () => {
    const w = await world();
    await w.base.run(async (ctx) => {
      await ctx.db.insert("zohoAccounts", {
        userId: w.sam._id, status: "connected", accountsUrl: "https://accounts.zoho.com", refreshToken: w.refreshToken, accessToken: "AT-sam", accessTokenExpiresAt: Date.now() + 3_600_000, scopes: "x",
        mailEnabled: false, driveEnabled: false, mailAccounts: [], connectedAt: 1, lastError: "",
      });
    });
    await w.sales.mutation(api.crm.zohoAccount.syncNow, {});
    await w.base.finishAllScheduledFunctions(vi.runAllTimers);
    expect(w.zoho.z.driveCalls).toHaveLength(0);
  });
});
