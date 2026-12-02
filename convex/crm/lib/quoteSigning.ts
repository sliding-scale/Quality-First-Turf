import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

/* A contract is complete when the client and the company have both signed in the CRM, in either order (D-170). The client's signature is
   what approves a quote; the company's is the countersignature, given by an Office or Admin login. */

type Signable = Pick<Doc<"quotes">, "signedAt" | "signatureImageId" | "countersignedAt" | "countersignatureImageId">;

export const clientSigned = (q: Signable) => q.signedAt !== undefined && q.signatureImageId !== undefined;
export const companySigned = (q: Signable) => q.countersignedAt !== undefined && q.countersignatureImageId !== undefined;
export const contractComplete = (q: Signable) => clientSigned(q) && companySigned(q);

/** Who may sign for the company: Office and Admin (the user's call, 2026-12-02; more roles can be added here). */
export const canCountersign = (roles: readonly string[]) => roles.includes("admin") || roles.includes("office");

/** Takes the company's signature off a quote (its content changed, or it was reopened) and deletes the stored picture. */
export async function clearCountersignature(ctx: MutationCtx, quote: Doc<"quotes">) {
  if (quote.countersignatureImageId) await ctx.storage.delete(quote.countersignatureImageId);
  await ctx.db.patch(quote._id, { countersignedBy: undefined, countersignedByUserId: undefined, countersignatureImageId: undefined, countersignedAt: undefined });
}

/** Tells the Office and Admin logins of the quote's business that it is waiting for the company's signature. */
export async function notifyCountersign(ctx: MutationCtx, quote: Doc<"quotes">, byName: string, now: number, byUserId?: Id<"users">) {
  if (!quote.opportunityId || companySigned(quote)) return;
  const users = await ctx.db.query("users").take(500);
  for (const u of users) {
    if (u.status !== "active" || u._id === byUserId || !canCountersign(u.roles)) continue;
    if (!u.roles.includes("admin") && !u.businessIds.includes(quote.businessId)) continue;
    await ctx.db.insert("noteMentions", {
      businessId: quote.businessId, userId: u._id, byName, ...(byUserId ? { byUserId } : {}), kind: "stage", opportunityId: quote.opportunityId,
      excerpt: `Quote #${quote.number} was signed by the client and needs the company's signature.`, at: now,
    });
  }
}
