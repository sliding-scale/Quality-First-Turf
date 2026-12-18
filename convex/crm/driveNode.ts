"use node";

import { ConvexError, v } from "convex/values";
import { internalAction } from "../_generated/server";
import { ZohoError } from "./lib/zohoMail";
import { DriveAccessError, DriveExistsError, uploadFile } from "./lib/zohoDrive";
import { driveBase, driveDownloadBase } from "./lib/zohoScopes";
import { zohoTokenFor } from "./zohoAccount";

/* The send of one upload to WorkDrive (crm/drive.ts `upload` checks everything first), in the Node runtime: its memory (512 MiB, against
   64 MiB in the default runtime) holds a file up to DRIVE_MAX_BYTES (250 MB). The stored Blob goes to fetch as it is, inside a FormData,
   with no ArrayBuffer copy made here. The token is looked up here from the person's own row and never passed as an argument. */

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
