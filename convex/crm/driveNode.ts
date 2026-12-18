"use node";

import { ConvexError, v } from "convex/values";
import { internalAction } from "../_generated/server";
import { ZohoAuthError, ZohoError, ZohoRateLimitError } from "./lib/zohoMail";
import { DriveAccessError, DriveExistsError, uploadFile } from "./lib/zohoDrive";
import { driveBase, driveDownloadBase } from "./lib/zohoScopes";
import { zohoTokenFor } from "./zohoAccount";

/* The send of one upload to WorkDrive (crm/drive.ts `upload` checks everything first), in the Node runtime: its memory (512 MiB, against
   64 MiB in the default runtime) holds a file up to DRIVE_MAX_BYTES (250 MB). The stored Blob goes to fetch as it is, inside a FormData,
   with no ArrayBuffer copy made here. The token is looked up here from the person's own row and never passed as an argument. */

export type CopySent =
  | { ok: true; id: string }
  /** exists: the name is taken in the folder. missing: the Convex file is gone. rateLimited: Zoho is limiting requests (429). wait: the setup
   *  Admin's login cannot be used right now (refused, or its refresh failed). Both stop the run without counting a failure. error: this file failed. */
  | { ok: false; reason: "exists" | "missing" | "rateLimited" | "wait" | "error"; message: string };

const clip = (e: unknown) => (e instanceof Error ? e.message : "failed").replace(/Zoho-oauthtoken\s+\S+/gi, "[removed]").slice(0, 200);

/** The copy job's send (crm/driveCopy.ts): one Convex upload into a project's WorkDrive folder with the setup Admin's login (`userId` is
 *  driveSettings.setupUserId, read by the job, never from a caller). Never replaces a file of the same name, never deletes the Convex file,
 *  and never throws for Zoho: the outcome comes back so the job can record it. */
export const sendCopy = internalAction({
  args: { userId: v.id("users"), folderId: v.string(), storageId: v.id("_storage"), name: v.string() },
  handler: async (ctx, a): Promise<CopySent> => {
    const blob = await ctx.storage.get(a.storageId);
    if (!blob) return { ok: false, reason: "missing", message: "The file is no longer in Convex." };
    let got: Awaited<ReturnType<typeof zohoTokenFor>>;
    try {
      got = await zohoTokenFor(ctx, a.userId);
    } catch (e) {
      return { ok: false, reason: "wait", message: e instanceof ConvexError && typeof e.data === "string" ? e.data : `Zoho could not be reached: ${clip(e)}` };
    }
    const { token, account } = got;
    try {
      const id = await uploadFile({ base: driveBase(account.accountsUrl), download: driveDownloadBase(account.accountsUrl), token }, a.folderId, a.name, blob, { overrideName: false });
      return { ok: true, id };
    } catch (e) {
      if (e instanceof DriveExistsError) return { ok: false, reason: "exists", message: "A file with that name is already in the folder." };
      if (e instanceof ZohoRateLimitError) return { ok: false, reason: "rateLimited", message: e.message };
      if (e instanceof ZohoAuthError) return { ok: false, reason: "wait", message: "WorkDrive refused the setup Admin's Zoho login (401). They may need to connect again in Settings > My Zoho." };
      if (e instanceof DriveAccessError) return { ok: false, reason: "error", message: "The setup Admin's Zoho login cannot add files to this folder in WorkDrive." };
      return { ok: false, reason: "error", message: e instanceof ZohoError ? e.message : `The file could not be sent to WorkDrive: ${clip(e)}` };
    }
  },
});

export const send = internalAction({
  args: { userId: v.id("users"), folderId: v.string(), storageId: v.id("_storage"), name: v.string() },
  handler: async (ctx, a): Promise<{ ok: true; id: string } | { ok: false; reason: "exists" }> => {
    const blob = await ctx.storage.get(a.storageId);
    if (!blob) throw new ConvexError("The uploaded file is no longer there. Upload it again.");
    const { token, account } = await zohoTokenFor(ctx, a.userId);
    if (!account.driveEnabled) throw new ConvexError("WorkDrive is turned off in My Zoho.");
    try {
      const id = await uploadFile({ base: driveBase(account.accountsUrl), download: driveDownloadBase(account.accountsUrl), token }, a.folderId, a.name, blob, { overrideName: false });
      return { ok: true, id };
    } catch (e) {
      if (e instanceof DriveExistsError) return { ok: false, reason: "exists" };
      if (e instanceof DriveAccessError) throw new ConvexError("You do not have access to this folder in WorkDrive.");
      if (e instanceof ZohoError) throw new ConvexError(e.message);
      throw new ConvexError("The file could not be sent to WorkDrive. Try again.");
    }
  },
});
