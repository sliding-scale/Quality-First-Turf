/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seeded } from "./pipelineSeed";

/* Addresses for a visit draft's photos after a reload (follows D-225): the photos were uploaded but the visit was not saved yet. */

describe("photo addresses for a restored visit draft", () => {
  it("gives each photo's address, and null for one that is gone", async () => {
    const w = await seeded();
    const photo = (await w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(10)], { type: "image/jpeg" })))) as Id<"_storage">;
    const gone = (await w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(10)], { type: "image/jpeg" })))) as Id<"_storage">;
    await w.base.run((ctx) => ctx.storage.delete(gone));
    const out = await w.sales.query(api.crm.opportunityVisit.photoUrls, { id: w.project, ids: [photo, gone] });
    expect(out).toHaveLength(2);
    expect(out[0].id).toBe(photo);
    expect(typeof out[0].url).toBe("string");
    expect(out[1]).toEqual({ id: gone, url: null });
  });

  it("refuses someone who cannot see the project, and more than 40 photos", async () => {
    const w = await seeded();
    await expect(w.outsider.query(api.crm.opportunityVisit.photoUrls, { id: w.project, ids: [] })).rejects.toThrow();
    const photo = (await w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(10)], { type: "image/jpeg" })))) as Id<"_storage">;
    await expect(w.sales.query(api.crm.opportunityVisit.photoUrls, { id: w.project, ids: Array(41).fill(photo) })).rejects.toThrow(/40/);
  });
});
