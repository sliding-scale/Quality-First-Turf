import { ConvexError } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

/* Claiming a temporary upload (mail attachments, WorkDrive uploads) for the person who made it. A claimed file is later deleted by the send or
   the hourly sweep, so only a file uploaded in the last few minutes and not claimed before may be claimed: storage ids of project photos, plans
   and signatures reach the browser elsewhere, and must never be claimable (and so deletable, mailable or copied to WorkDrive) by anyone. */

/** How fresh an upload must be to be claimed. The browser claims right after uploading. */
export const CLAIM_WINDOW_MS = 10 * 60_000;

export async function claimUpload(ctx: MutationCtx, storageId: Id<"_storage">, userId: Id<"users">): Promise<void> {
  if (await ctx.db.query("mailUploads").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first()) throw new ConvexError("That file is already in use.");
  const meta = await ctx.db.system.get("_storage", storageId);
  if (!meta) throw new ConvexError("That upload was not found.");
  if (meta._creationTime < Date.now() - CLAIM_WINDOW_MS) throw new ConvexError("That upload is too old to attach. Upload the file again.");
  await ctx.db.insert("mailUploads", { storageId, userId, createdAt: Date.now() });
}
