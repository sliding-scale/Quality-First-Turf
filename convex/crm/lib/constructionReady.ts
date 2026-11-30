/* What a project needs before it goes to Construction (user, 2026-11-30): a project manager, at least one crew, and the install dates on its
   work package. Everyone is held to it, an Admin included. */

import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";

export async function constructionMissing(ctx: QueryCtx, p: Doc<"opportunities">): Promise<string[]> {
  const missing: string[] = [];
  if (!p.projectManagerId) missing.push("a project manager");
  if (!(p.crewIds ?? []).length) missing.push("a crew");
  const w = await ctx.db.query("workPackages").withIndex("by_opportunity", (q) => q.eq("opportunityId", p._id)).unique();
  if (w?.startDate === undefined || w?.endDate === undefined) missing.push("the install dates");
  return missing;
}

const listed = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

export const missingMessage = (missing: string[]) => `Before Construction, this project needs ${listed(missing)}. Set them on the Work package tab.`;
