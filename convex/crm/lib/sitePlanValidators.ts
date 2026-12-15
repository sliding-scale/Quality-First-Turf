import { v } from "convex/values";

export const sitePoint = v.object({ lat: v.number(), lng: v.number() });

/** An item from the Settings item list placed on a plan (grid canvas): which list entry, where, turned how far, and an optional place chosen by hand. */
export const sitePlanItem = v.object({
  id: v.string(),
  assetId: v.id("sitePlanAssets"),
  at: sitePoint,
  rotation: v.number(),
  place: v.optional(v.string()),
});

export const siteShape =v.object({
  id: v.string(),
  kind: v.union(v.literal("area"), v.literal("driveway"), v.literal("property")),
  /** Areas only, optional, as the worksheet's Area name. */
  name: v.optional(v.string()),
  /** Areas only (D-173): the service and the worksheet location it belongs to, such as "Artificial Grass" and "Front Yard". */
  service: v.optional(v.string()),
  location: v.optional(v.string()),
  /** Areas only (D-232): the visit's area ("loc1~s1") it was drawn for from the Missing box, so it becomes that area on the worksheet. */
  visitPlace: v.optional(v.string()),
  points: v.array(sitePoint),
  closed: v.boolean(),
});
