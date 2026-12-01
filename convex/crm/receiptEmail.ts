import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { sendMail } from "./automationSend";
import { followUpHtml } from "./lib/automationRules";
import { customerPhone } from "./lib/customerPhone";
import { ZohoError } from "./lib/zohoMail";
import { safeMessage, zohoSettings } from "./zohoMailSync";

/* The customer is told their answers arrived (D-160): one email for each new customer-form submission and each New Request staff fill in,
   from the office mailbox through Zoho. It follows the business's sending mode from Automations settings, like the booking confirmation
   (bookingEmail.ts). The form is public, so nothing typed into it goes into the message except a first name made of letters: followUpHtml turns
   addresses into links, and ours must not send a stranger's. */

type Status = "sent" | "tested" | "logged" | "skipped" | "failed";
type Prep =
  | { go: false }
  | { go: true; mode: "log" | "test" | "live"; to: string; subject: string; text: string; wouldEmail: string };

const NAME = /^\p{L}[\p{L}\p{M}'’-]{0,39}$/u;

export const prepare = internalQuery({
  args: { opportunityId: v.id("opportunities") },
  handler: async (ctx, { opportunityId }): Promise<Prep> => {
    const request = await ctx.db.get(opportunityId);
    if (request === null || request.receiptEmail !== undefined || !request.sourceProjectId) return { go: false };
    const form = await ctx.db.get(request.sourceProjectId);
    const client = await ctx.db.get(request.clientId);
    if (form === null || client === null) return { go: false };
    const business = await ctx.db.get(request.businessId);
    const settings = await ctx.db.query("automationSettings").withIndex("by_business", (q) => q.eq("businessId", request.businessId)).unique();
    const mode = settings?.mode ?? "log";
    const answered = form.submitted ?? form;
    const typed = answered.firstName.trim().split(/\s+/)[0] ?? "";
    const phone = customerPhone(settings?.companyPhone ?? business?.phone ?? "");
    const lines = [
      `Hi ${NAME.test(typed) ? typed : "there"},`,
      `Thank you for contacting ${business?.name ?? "us"}. We have received your answers, and your request is with our team.`,
      "We will be in touch about the next step.",
      ...(request.code ? [`Your reference number is ${request.code}.`] : []),
      `If you need to add or change anything, just reply to this email${phone ? ` or call us at ${phone}` : ""}.`,
      `Thank you,\n${business?.name ?? "The team"}`,
    ];
    // The address typed on this submission; an existing client may have been matched by their phone number.
    const customer = answered.email.trim() || client.email.trim();
    const to = mode === "test" ? (settings?.testAddress ?? "") : customer;
    return { go: true, mode, to, wouldEmail: customer, subject: "We have received your request", text: lines.join("\n\n") };
  },
});

export const finish = internalMutation({
  args: {
    opportunityId: v.id("opportunities"),
    status: v.union(v.literal("sent"), v.literal("tested"), v.literal("logged"), v.literal("skipped"), v.literal("failed")), detail: v.string(),
  },
  handler: async (ctx, a) => {
    if ((await ctx.db.get(a.opportunityId)) === null) return;
    await ctx.db.patch(a.opportunityId, { receiptEmail: { status: a.status, detail: a.detail, at: Date.now() } });
  },
});

/** Sends (or logs) the receipt for one request. */
export const send = internalAction({
  args: { opportunityId: v.id("opportunities") },
  handler: async (ctx, { opportunityId }): Promise<void> => {
    const prep: Prep = await ctx.runQuery(internal.crm.receiptEmail.prepare, { opportunityId });
    if (!prep.go) return;
    const done = async (status: Status, detail: string): Promise<void> => {
      await ctx.runMutation(internal.crm.receiptEmail.finish, { opportunityId, status, detail });
    };
    if (prep.mode === "log") return await done("logged", `Would email ${prep.wouldEmail || "no address"}: ${prep.subject}`);
    if (!prep.to) {
      return await done("skipped", prep.mode === "test" ? "No test address is set in Automations settings." : "The customer gave no email address.");
    }
    try {
      const settings = zohoSettings();
      if (!settings.configured) throw new ZohoError("Zoho Mail isn't connected. Set ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET and ZOHO_REFRESH_TOKEN.", 400);
      await sendMail(ctx, settings, { to: prep.to, subject: prep.subject, html: followUpHtml(prep.text, null) });
      await done(prep.mode === "test" ? "tested" : "sent", `Emailed ${prep.to}`);
    } catch (e) {
      console.error(`Could not email the receipt for ${opportunityId}`, e);
      await done("failed", safeMessage(e));
    }
  },
});
