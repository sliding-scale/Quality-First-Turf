import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";
import { decodeEntities } from "./lib/zohoMail";

/* One-off repair (D-250): mail stored before the sync decoded Zoho's HTML codes kept them in its subject, sender name and preview ("You&#39;ve").
   This walks clientMailMessages, then clientMailThreads, a page at a time, and decodes those fields (and the dedupe key, so a twin from another
   mailbox still matches). Rows without a code are left alone. Run once per deployment: `npx convex run crm/mailEntitiesFix:run`. */

const PAGE = 200;
const CODE = /&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/i;
const fix = (s: string | undefined) => (s !== undefined && CODE.test(s) ? decodeEntities(s) : s);

export const run = internalMutation({
  args: { table: v.optional(v.union(v.literal("clientMailMessages"), v.literal("clientMailThreads"))), cursor: v.optional(v.union(v.string(), v.null())), fixed: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const table = a.table ?? "clientMailMessages";
    let fixed = a.fixed ?? 0;
    const page = await ctx.db.query(table).paginate({ numItems: PAGE, cursor: a.cursor ?? null });
    for (const row of page.page) {
      const patch: Record<string, string> = {};
      for (const key of ["subject", "fromName", "preview", "dedupeKey"] as const) {
        const before = (row as Record<string, unknown>)[key];
        if (typeof before !== "string") continue;
        const after = fix(before);
        if (after !== undefined && after !== before) patch[key] = key === "dedupeKey" ? after.toLowerCase() : after;
      }
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(row._id, patch);
        fixed += 1;
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.crm.mailEntitiesFix.run, { table, cursor: page.continueCursor, fixed });
    else if (table === "clientMailMessages") await ctx.scheduler.runAfter(0, internal.crm.mailEntitiesFix.run, { table: "clientMailThreads", cursor: null, fixed });
    else console.log(`mailEntitiesFix: ${fixed} rows decoded`);
    return null;
  },
});
