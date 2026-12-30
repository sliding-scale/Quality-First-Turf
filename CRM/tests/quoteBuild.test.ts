/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { approveAVisit, seeded } from "./pipelineSeed";

/** The seeded project with an approved visit (a quote no longer needs one, D-259, but most tests here start from it). */
async function world() {
  const w = await seeded();
  await approveAVisit(w.base, w.project);
  return w;
}

const item = (name: string, quantity: number, unitPriceCents: number, over: Record<string, unknown> = {}) => ({ kind: "item" as const, name, description: "", quantity, unitPriceCents, optional: false, selected: true, ...over });
const content = (over: Record<string, unknown> = {}) => ({
  title: "Back yard turf", salesperson: "Sam Sales", introHeading: "Hello", introText: "Thanks for having us.", lines: [item("Turf", 2, 10000)], clientView: { quantities: true, unitPrices: true, lineTotals: true, totals: true },
  clientMessage: "", contract: "Valid for 30 days.", applyContractToFuture: false, ...over,
});

describe("creating and saving a quote", () => {
  it("numbers quotes per business, names the salesperson, and starts as a Draft with the default contract", async () => {
    const { sales, qft, clientId, project } = await world();
    const a = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "First" });
    const b = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "Second" });
    const qa = await sales.query(api.crm.quotes.get, { id: a });
    const qb = await sales.query(api.crm.quotes.get, { id: b });
    expect(qb!.number).toBe(qa!.number + 1);
    expect(qa).toMatchObject({ status: "Draft", salesperson: "Sam Sales" });
    expect(qa!.clientView).toEqual({ quantities: true, unitPrices: true, lineTotals: true, totals: true });
  });

  it("moves the project to Quote Draft when a quote is made for it, and writes the history", async () => {
    const { sales, base, qft, clientId, project } = await world();
    await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "Turf" });
    expect((await base.run((ctx) => ctx.db.get(project)))?.stage).toBe("Quote Draft & Site Plan / Design");
    const history = await sales.query(api.crm.pipeline.history, { id: project });
    expect(history[0]).toMatchObject({ from: "Onsite Consultation", to: "Quote Draft & Site Plan / Design" });
  });

  it("quotes a client with no project: the quote makes a New Request project named after it, then moves it to Quote Draft (D-259)", async () => {
    const { sales, base, qft } = await seeded();
    const clientId = await base.run((ctx) => ctx.db.insert("clients", {
      businessId: qft, type: "homeowner", name: "Nora Newclient", nameKey: "nora newclient", contactName: "Nora Newclient", company: "", phone: "", email: "",
      street1: "", street2: "", city: "", state: "CA", zip: "", notes: "", status: "lead", createdAt: 1, lastActivityAt: 1, searchText: "Nora Newclient",
    }));
    expect(await sales.query(api.crm.quoteDraft.projectChoices, { clientId })).toEqual([]);
    const id = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, title: "Front yard turf" });
    const quote = (await base.run((ctx) => ctx.db.get(id)))!;
    const made = (await base.run((ctx) => ctx.db.get(quote.opportunityId!)))!;
    expect(made).toMatchObject({ businessId: qft, clientId, title: "Front yard turf", pipeline: "Sales", stage: "Quote Draft & Site Plan / Design" });
    expect(made.code).toMatch(/\S/);
    const history = await sales.query(api.crm.pipeline.history, { id: made._id });
    expect(history[0]).toMatchObject({ from: "New Request", to: "Quote Draft & Site Plan / Design" });
    expect((await sales.query(api.crm.quoteDraft.projectChoices, { clientId })).map((c) => c.id)).toEqual([made._id]);
    // A new project needs the quote's title to be named after.
    await expect(sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, title: "  " })).rejects.toThrow(/title/i);
  });

  it("quotes a project with no visit, then saves and sends it, as in Jobber (D-259)", async () => {
    const { sales, base, qft, clientId, project } = await seeded({ stage: "New Request" });
    const choices = await sales.query(api.crm.quoteDraft.projectChoices, { clientId });
    expect(choices.some((c) => c.id === project)).toBe(true);
    const id = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "Turf" });
    expect((await base.run((ctx) => ctx.db.get(project)))?.stage).toBe("Quote Draft & Site Plan / Design");
    await sales.mutation(api.crm.quoteDraft.save, { id, ...content() });
    await sales.mutation(api.crm.quoteFlow.send, { id, now: 1 });
    expect((await sales.query(api.crm.quotes.get, { id }))!.status).toBe("Awaiting response");
    expect((await base.run((ctx) => ctx.db.get(project)))?.stage).toBe("Proposal Delivered — Awaiting Response");
  });

  it("refuses a project of another client", async () => {
    const { sales, base, qft, clientId, project } = await seeded();
    const otherClient = (await base.run((ctx) => ctx.db.query("clients").collect())).find((c) => c.businessId === qft && c._id !== clientId)!;
    await expect(sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId: otherClient._id, opportunityId: project, title: "Turf" })).rejects.toThrow(/does not belong/);
  });

  it("still lets a project that already has a quote have another, and a won one too", async () => {
    const { sales, base, qft, clientId, project } = await world();
    await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "First" });
    await base.run(async (ctx) => { for (const s of await ctx.db.query("visitSheets").take(10)) await ctx.db.delete(s._id); });
    await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "Second" });
    const w = await seeded();
    await w.base.run((ctx) => ctx.db.patch(w.project, { outcome: "won" }));
    await w.sales.mutation(api.crm.quoteDraft.create, { businessId: w.qft, clientId: w.clientId, opportunityId: w.project, title: "Change order" });
  });

  it("saves the lines in order and works the total out from them: optional, text lines, discount and tax", async () => {
    const { sales, qft, clientId, project } = await world();
    const id = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "T" });
    await sales.mutation(api.crm.quoteDraft.save, {
      id,
      ...content({
        lines: [item("Turf", 2, 10000), { kind: "text", name: "Includes haul-away", description: "", quantity: 1, unitPriceCents: 0, optional: false, selected: true }, item("Border", 1, 5000, { optional: true, selected: false })],
        discountKind: "percent", discountValue: 10, taxPercent: 8.75, depositKind: "percent", depositValue: 30,
      }),
    });
    const q = await sales.query(api.crm.quotes.get, { id });
    expect(q!.lines.map((l) => l.name)).toEqual(["Turf", "Includes haul-away", "Border"]);
    expect(q!.totals).toMatchObject({ subtotalCents: 20000, discountCents: 2000, taxCents: 1575, totalCents: 19575, depositCents: 5873 });
    const list = await sales.query(api.crm.quotes.list, { businessId: qft, status: "All", from: null, to: null, salesperson: null, search: "", sortKey: "number", dir: "asc", page: 1, size: 50 });
    expect(list.rows.find((r) => r.id === id)?.totalCents).toBe(19575);
  });

  it("refuses an empty or long title, a negative price or quantity, and too many lines", async () => {
    const { sales, qft, clientId, project } = await world();
    const id = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "T" });
    const save = (over: Record<string, unknown>) => sales.mutation(api.crm.quoteDraft.save, { id, ...content(over) } as never);
    await expect(save({ title: "   " })).rejects.toThrow(/title/i);
    await expect(save({ title: "x".repeat(201) })).rejects.toThrow(/title/i);
    await expect(save({ lines: [item("Turf", -1, 100)] })).rejects.toThrow(/quantity/i);
    await expect(save({ lines: [item("Turf", 1, -5)] })).rejects.toThrow(/price/i);
    await expect(save({ lines: [item("", 1, 100)] })).rejects.toThrow(/name/i);
    await expect(save({ lines: Array.from({ length: 201 }, (_, i) => item(`L${i}`, 1, 1)) })).rejects.toThrow(/200/);
  });

  it("keeps a contract as the default for future quotes when asked", async () => {
    const { sales, qft, clientId, project } = await world();
    const id = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "T" });
    await sales.mutation(api.crm.quoteDraft.save, { id, ...content({ contract: "Net 15, no refunds.", applyContractToFuture: true }) });
    const next = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "U" });
    expect((await sales.query(api.crm.quotes.get, { id: next }))!.contract).toBe("Net 15, no refunds.");
  });

  it("will not change a quote that is approved, rejected, converted or archived", async () => {
    const { sales, base, qft, clientId, project } = await world();
    const id = await sales.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "T" });
    for (const status of ["Approved", "Rejected", "Converted", "Archived"] as const) {
      await base.run((ctx) => ctx.db.patch(id, { status }));
      await expect(sales.mutation(api.crm.quoteDraft.save, { id, ...content() })).rejects.toThrow(/can no longer be edited/);
    }
  });

  it("refuses a Project Manager and a person from another business", async () => {
    const { pm, outsider, qft, clientId, project } = await world();
    await expect(pm.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "T" })).rejects.toThrow();
    await expect(outsider.mutation(api.crm.quoteDraft.create, { businessId: qft, clientId, opportunityId: project, title: "T" })).rejects.toThrow();
  });
});

describe("attachments, notes, duplicate and archive", () => {
  const file = (w: Awaited<ReturnType<typeof world>>, bytes: number, type: string) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)], { type })));

  it("accepts a PDF and an image and refuses other files and anything over 15 MB", async () => {
    const w = await world();
    const id = await w.sales.mutation(api.crm.quoteDraft.create, { businessId: w.qft, clientId: w.clientId, opportunityId: w.project, title: "T" });
    const add = async (bytes: number, type: string, name: string) => w.sales.mutation(api.crm.quoteDraft.addAttachment, { quoteId: id, storageId: await file(w, bytes, type) as Id<"_storage">, name });
    await add(1000, "application/pdf", "site-plan.pdf");
    await add(1000, "image/png", "photo.png");
    await expect(add(1000, "text/plain", "notes.txt")).rejects.toThrow(/PDF or an image/);
    await expect(add(16 * 1024 * 1024, "application/pdf", "huge.pdf")).rejects.toThrow(/15 MB/);
    const q = await w.sales.query(api.crm.quotes.get, { id });
    expect(q!.attachments.map((a) => a.name)).toEqual(["site-plan.pdf", "photo.png"]);
    await w.sales.mutation(api.crm.quoteDraft.removeAttachment, { id: q!.attachments[0].id });
    expect((await w.sales.query(api.crm.quotes.get, { id }))!.attachments).toHaveLength(1);
  });

  it("adds an internal note with the author's name", async () => {
    const w = await world();
    const id = await w.sales.mutation(api.crm.quoteDraft.create, { businessId: w.qft, clientId: w.clientId, opportunityId: w.project, title: "T" });
    await w.sales.mutation(api.crm.quoteDraft.addNote, { quoteId: id, text: "  Call before delivery  " });
    await expect(w.sales.mutation(api.crm.quoteDraft.addNote, { quoteId: id, text: "  " })).rejects.toThrow();
    expect((await w.sales.query(api.crm.quotes.get, { id }))!.notes.map((n) => [n.text, n.author])).toEqual([["Call before delivery", "Sam Sales"]]);
  });

  it("copies a quote's pictures, attachments and notes into files of the copy's own", async () => {
    const w = await world();
    const store = (bytes: number, type: string) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)], { type }))) as Promise<Id<"_storage">>;
    const id = await w.sales.mutation(api.crm.quoteDraft.create, { businessId: w.qft, clientId: w.clientId, opportunityId: w.project, title: "T" });
    const intro = await store(10, "image/png");
    const picture = await store(11, "image/png");
    const plan = await store(12, "application/pdf");
    const noteFile = await store(13, "image/jpeg");
    // Pictures are registered right after uploading, as the quote builder does (fix of 2026-12-14).
    for (const storageId of [intro, picture]) await w.sales.mutation(api.crm.quoteDraft.registerImage, { businessId: w.qft, storageId });
    await w.sales.mutation(api.crm.quoteDraft.save, { id, ...content({ introImageId: intro, lines: [item("Turf", 2, 10000, { imageId: picture })] }) });
    await w.sales.mutation(api.crm.quoteDraft.addAttachment, { quoteId: id, storageId: plan, name: "site-plan.pdf" });
    await w.sales.mutation(api.crm.quoteDraft.addNote, { quoteId: id, text: "Call before delivery", files: [{ storageId: noteFile, name: "gate.jpg" }] });
    const copy = await w.sales.action(api.crm.quoteDraft.duplicate, { id });
    const b = (await w.sales.query(api.crm.quotes.get, { id: copy }))!;
    expect(b.introImageUrl).toBeTruthy();
    expect(b.lines[0].imageUrl).toBeTruthy();
    expect(b.attachments.map((x) => x.name)).toEqual(["site-plan.pdf"]);
    expect(b.notes.map((n) => [n.text, n.author, n.files.map((f) => f.name)])).toEqual([["Call before delivery", "Sam Sales", ["gate.jpg"]]]);
    // The copy's files are its own, so deleting it leaves the original's where they were.
    await w.base.run(async (ctx) => { const { deleteQuote } = await import("../../convex/crm/lib/quoteData"); await deleteQuote(ctx, (await ctx.db.get(copy))!); });
    for (const f of [intro, picture, plan, noteFile]) expect(await w.base.run((ctx) => ctx.storage.getUrl(f))).not.toBeNull();
    expect((await w.base.run((ctx) => ctx.db.query("quoteAttachments").collect())).map((x) => x.storageId)).toEqual([plan]);
    await expect(w.outsider.action(api.crm.quoteDraft.duplicate, { id })).rejects.toThrow();
  });

  it("duplicates a quote as a new Draft with the same lines, and archives one", async () => {
    const w = await world();
    const id = await w.sales.mutation(api.crm.quoteDraft.create, { businessId: w.qft, clientId: w.clientId, opportunityId: w.project, title: "T" });
    await w.sales.mutation(api.crm.quoteDraft.save, { id, ...content() });
    const copy = await w.sales.action(api.crm.quoteDraft.duplicate, { id });
    const a = await w.sales.query(api.crm.quotes.get, { id });
    const b = await w.sales.query(api.crm.quotes.get, { id: copy });
    expect(b!.number).toBeGreaterThan(a!.number);
    expect(b!.status).toBe("Draft");
    expect(b!.lines.map((l) => l.name)).toEqual(a!.lines.map((l) => l.name));
    await w.sales.mutation(api.crm.quoteDraft.archive, { id });
    expect((await w.sales.query(api.crm.quotes.get, { id }))!.status).toBe("Archived");
  });
});
