/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { quoteWorld, full } from "./quoteSeed";

/* A quote's own pictures (a line's picture and the introduction picture) only accept files uploaded for quotes (2026-12-14, user: fix the
   related gap after D-224): a file must be registered by the uploader after uploading, or already be on the quote. Otherwise a crafted save
   could put another project's file on a public quote page, and removing the line would delete that file. */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const line = (over: Record<string, unknown> = {}) => ({ kind: "item" as const, name: "Turf", description: "", quantity: 1, unitPriceCents: 100, optional: false, selected: true, ...over });

describe("quote pictures", () => {
  it("drops an unregistered line picture and an unregistered introduction picture, and deletes neither file", async () => {
    const w = await quoteWorld();
    const foreign = await w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" })));
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line({ imageId: foreign })], introImageId: foreign }) });
    const q = await w.sales.query(api.crm.quotes.get, { id: w.quoteId });
    expect(q!.lines[0].imageUrl).toBeNull();
    expect(q!.introImageUrl).toBeNull();
    // Saving again without it must not delete the file, which never belonged to the quote.
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line()] }) });
    expect(await w.base.run((ctx) => ctx.storage.getUrl(foreign))).not.toBeNull();
  });

  it("keeps a picture registered by the uploader for this business", async () => {
    const w = await quoteWorld();
    const file = await w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" })));
    await w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.qft, storageId: file });
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line({ imageId: file })] }) });
    const q = await w.sales.query(api.crm.quotes.get, { id: w.quoteId });
    expect(q!.lines[0].imageUrl).not.toBeNull();
  });

  it("refuses to register a non-image, a file registered twice, and for a business the user is not in", async () => {
    const w = await quoteWorld();
    const text = await w.base.run((ctx) => ctx.storage.store(new Blob(["hi"], { type: "text/plain" })));
    await expect(w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.qft, storageId: text })).rejects.toThrow();
    const file = await w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" })));
    await w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.qft, storageId: file });
    await expect(w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.qft, storageId: file })).rejects.toThrow();
    const other = await w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" })));
    await expect(w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.other, storageId: other })).rejects.toThrow();
  });

  it("a picture the quote already had stays across saves", async () => {
    const w = await quoteWorld();
    const file = await w.base.run((ctx) => ctx.storage.store(new Blob([JPEG], { type: "image/jpeg" })));
    await w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.qft, storageId: file });
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line({ imageId: file })], introImageId: file }) });
    const lineId = await w.base.run(async (ctx) => (await ctx.db.query("quoteLineItems").withIndex("by_quoteId_and_position", (q) => q.eq("quoteId", w.quoteId)).first())!._id);
    await w.sales.mutation(api.crm.quoteDraft.save, { id: w.quoteId, ...full({ lines: [line({ id: lineId, imageId: file })], introImageId: file }) });
    const q = await w.sales.query(api.crm.quotes.get, { id: w.quoteId });
    expect(q!.lines[0].imageUrl).not.toBeNull();
    expect(q!.introImageUrl).not.toBeNull();
  });
});
