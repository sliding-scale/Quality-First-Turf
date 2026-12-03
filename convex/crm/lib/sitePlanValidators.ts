import { v } from "convex/values";

export const sitePoint = v.object({ lat: v.number(), lng: v.number() });

export const siteShape = v.object({
  id: v.string(),
  kind: v.union(v.literal("area"), v.literal("driveway"), v.literal("property")),
  /** Areas only, optional, as the worksheet's Area name. */
  name: v.optional(v.string()),
  /** Areas only (D-173): the service and the worksheet location it belongs to, such as "Artificial Grass" and "Front Yard". */
  service: v.optional(v.string()),
  location: v.optional(v.string()),
  points: v.array(sitePoint),
  closed: v.boolean(),
});
