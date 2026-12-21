import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { httpAction, internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";
import { zohoTokenFor } from "./zohoAccount";
import { downloadAttachment } from "./lib/zohoMailApi";
import { DriveAccessError, downloadStream } from "./lib/zohoDrive";
import { driveBase, driveDownloadBase, mailBase } from "./lib/zohoScopes";

/* Short-lived download tickets for Zoho files (one-use, except a WorkDrive preview: see `reusable`). The browser link carries only a random ticket; the file is fetched with the owner's own Zoho grant,
   and no token is ever in the address or the response. Kind "mail" is a mail attachment, kind "drive" a WorkDrive file (crm/drive.ts fileLink). */

export const TICKET_SECONDS = 60;

export const issue = internalMutation({
  args: { userId: v.id("users"), kind: v.union(v.literal("mail"), v.literal("drive")), ref: v.string(), inline: v.boolean(), now: v.number() },
  handler: async (ctx, a) => {
    for (const old of await ctx.db.query("zohoFileTickets").withIndex("by_expiresAt", (q) => q.lt("expiresAt", a.now)).take(20)) await ctx.db.delete(old._id);
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await ctx.db.insert("zohoFileTickets", { token, userId: a.userId, kind: a.kind, ref: a.ref, inline: a.inline, expiresAt: a.now + TICKET_SECONDS * 1000 });
    return token;
  },
});

/** Whether a ticket may be used more than once within its 60 seconds: a WorkDrive preview (inline), because a PDF viewer asks for the file
 *  again (ruling R13). Downloads and every mail ticket stay one-use. */
export const reusable = (t: { kind: "mail" | "drive"; inline: boolean }) => t.kind === "drive" && t.inline;

/** Uses the ticket: a one-use ticket is deleted whether or not it was still valid; a reusable one stays until it expires. */
export const consume = internalMutation({
  args: { token: v.string(), now: v.number() },
  handler: async (ctx, a) => {
    const t = await ctx.db.query("zohoFileTickets").withIndex("by_token", (q) => q.eq("token", a.token)).unique();
    if (!t) return null;
    const expired = t.expiresAt < a.now;
    if (expired || !reusable(t)) await ctx.db.delete(t._id);
    if (expired) return null;
    return { userId: t.userId as Id<"users">, kind: t.kind, ref: t.ref, inline: t.inline };
  },
});

const SAFE_INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/i;
const cleanName = (n: string) => n.replace(/[\u0000-\u001f\u007f"\\/;]/g, "_").replace(/\s+/g, " ").trim().slice(0, 150) || "attachment";

const refuse = (status: number, text: string) => new Response(text, { status, headers: { "Cache-Control": "no-store" } });

/** Chrome will not run its PDF viewer in a sandboxed document, so a WorkDrive PDF preview gets this instead of `sandbox`: nothing may load or
 *  run (no scripts, frames, forms or fetches) except the viewer's own embed of the PDF itself. */
export const PDF_PREVIEW_CSP = "default-src 'none'; object-src 'self'; script-src 'none'; style-src 'none'; base-uri 'none'; form-action 'none'";

/** The file as a download (or shown in the browser, for the safe types only), never sniffed or run. `pdfViewer`: a WorkDrive preview, where an
 *  inline PDF gets PDF_PREVIEW_CSP rather than `sandbox` so the browser's viewer can show it. */
function fileResponse(upstream: Response, wantInline: boolean, rawName: string, pdfViewer = false): Response {
  const type = (upstream.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim();
  const inline = wantInline && SAFE_INLINE.test(type);
  const pdf = pdfViewer && inline && type.toLowerCase() === "application/pdf";
  const name = cleanName(rawName);
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": inline ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": pdf ? PDF_PREVIEW_CSP : "sandbox",
      "Cache-Control": "no-store",
    },
  });
}

export const download = httpAction(async (ctx, req) => {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  if (!token) return refuse(400, "Missing link.");
  const ticket = await ctx.runMutation(internal.crm.zohoFileHttp.consume, { token, now: Date.now() });
  if (!ticket) return refuse(410, "This link has expired. Open the file again from the CRM.");
  try {
    const { token: access, account } = await zohoTokenFor(ctx, ticket.userId);
    if (ticket.kind === "drive") {
      const r = JSON.parse(ticket.ref) as { fileId: string; name: string };
      if (!account.driveEnabled) return refuse(403, "WorkDrive is turned off in My Zoho.");
      const upstream = await downloadStream({ base: driveBase(account.accountsUrl), download: driveDownloadBase(account.accountsUrl), token: access }, r.fileId);
      return fileResponse(upstream, ticket.inline, r.name, true);
    }
    const r = JSON.parse(ticket.ref) as { accountId: string; folderId: string; messageId: string; attachmentId: string; name: string };
    if (!account.mailEnabled || !account.mailAccounts.some((m) => m.accountId === r.accountId)) return refuse(403, "That mailbox is not yours.");
    const upstream = await downloadAttachment({ base: mailBase(account.accountsUrl), token: access, accountId: r.accountId }, r.folderId, r.messageId, r.attachmentId);
    return fileResponse(upstream, ticket.inline, r.name);
  } catch (e) {
    // The owner must connect Zoho (again): say so. WorkDrive refused this person the file: 403. Anything else is Zoho or the network.
    if (e instanceof ConvexError) return refuse(401, typeof e.data === "string" ? e.data : "Connect Zoho again in Settings > My Zoho.");
    if (e instanceof DriveAccessError) return refuse(403, "You do not have access to this file in WorkDrive.");
    return refuse(502, "The file could not be fetched from Zoho.");
  }
});
