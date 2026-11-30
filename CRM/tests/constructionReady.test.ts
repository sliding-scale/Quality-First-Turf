/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { PREPLANNING_STAGES } from "../../convex/crm/lib/stages";
import { NOW, readyForConstruction, seeded } from "./pipelineSeed";
import { signedQuote } from "./quoteSeed";

/* A project goes to Construction only with its team and install dates set (user, 2026-11-30), and the work package's files and email. */

const LAST = PREPLANNING_STAGES[PREPLANNING_STAGES.length - 1];

async function won() {
  const w = await seeded();
  await signedQuote(w);
  await w.sales.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW });
  return w;
}

describe("going to Construction", () => {
  it("is refused, Admins included, naming what is missing", async () => {
    const w = await won();
    await expect(w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: LAST, now: NOW + 1 })).rejects.toThrow(/project manager, a crew and the install dates/);
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))!.pipeline).toBe("Preplanning");
  });

  it("goes once the project manager, a crew and the install dates are set", async () => {
    const w = await won();
    await readyForConstruction(w.base, w.project);
    await w.office.mutation(api.crm.pipeline.moveStage, { id: w.project, to: LAST, now: NOW + 1 });
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))!.pipeline).toBe("Construction");
  });

  it("names only what is still missing", async () => {
    const w = await won();
    await readyForConstruction(w.base, w.project, { dates: false });
    await expect(w.office.mutation(api.crm.pipeline.moveStage, { id: w.project, to: LAST, now: NOW + 1 })).rejects.toThrow(/needs the install dates\./);
  });
});

describe("the work package's files and email", () => {
  it("offers the quote's attachments as well as the project's files, and shows the chosen ones on the installer's page", async () => {
    const w = await won();
    const quoteFile = await w.base.run(async (ctx) => {
      const quote = (await ctx.db.query("quotes").withIndex("by_opportunityId", (q) => q.eq("opportunityId", w.project)).first())!;
      const storageId = await ctx.storage.store(new Blob([new Uint8Array(10)], { type: "application/pdf" }));
      return ctx.db.insert("quoteAttachments", { quoteId: quote._id, storageId, name: "Site plan.pdf", contentType: "application/pdf", size: 10, createdAt: 1 });
    });
    const pkg = (await w.office.query(api.crm.workPackages.get, { id: w.project }))!;
    expect(pkg.quoteFiles.map((f) => f.name)).toEqual(["Site plan.pdf"]);
    await w.office.mutation(api.crm.workPackages.save, {
      id: w.project, scope: "", scheduleNotes: "", siteAccess: "", customerAvailability: "", installerNotes: "", includeMaterials: false, fileIds: [], quoteFileIds: [quoteFile], now: NOW,
    });
    expect((await w.office.query(api.crm.workPackages.get, { id: w.project }))!.quoteFileIds).toEqual([quoteFile]);
    const { token } = await w.office.mutation(api.crm.workPackages.share, { id: w.project, days: 7, now: Date.now() });
    expect((await w.base.query(api.crm.clientWorkPackage.get, { token }))!.files.map((f) => f.name)).toEqual(["Site plan.pdf"]);
  });

  it("refuses an email with no link yet, and a bad address", async () => {
    const w = await won();
    const send = (to: string[]) => w.office.action(api.crm.workPackages.email, { id: w.project, to, message: "", origin: "https://crm.test" });
    await w.office.mutation(api.crm.workPackages.save, { id: w.project, scope: "", scheduleNotes: "", siteAccess: "", customerAvailability: "", installerNotes: "", includeMaterials: false, fileIds: [], now: NOW });
    await expect(send(["crew@example.com"])).rejects.toThrow(/Make a link/);
    await w.office.mutation(api.crm.workPackages.share, { id: w.project, days: 7, now: Date.now() });
    await expect(send(["not an address"])).rejects.toThrow(/not a usable email/);
    await expect(send([])).rejects.toThrow(/Add an email/);
    await expect(w.sales.action(api.crm.workPackages.email, { id: w.project, to: ["a@b.co"], message: "", origin: "https://crm.test" })).rejects.toThrow(/view/);
  });
});

describe("stock is taken when the job goes to Construction", () => {
  it("takes what the takeoff needs from the yard, no more than it holds, once", async () => {
    const w = await won();
    const ids = await w.base.run(async (ctx) => {
      const mk = (name: string, inStock: number) => ctx.db.insert("materials", { businessId: w.qft, name, nameKey: name.toLowerCase(), sku: "", category: "", unit: "bag", supplier: "", sizeDetails: "", formula: "1", wastagePercent: 0, rounding: "up", inStock, createdAt: 1, updatedAt: 1 });
      const sand = await mk("Sand", 10);
      const pins = await mk("Pins", 2);
      for (const [materialId, calcQty, position] of [[sand, 4, 0], [pins, 5, 1]] as const) {
        await ctx.db.insert("takeoffLines", { businessId: w.qft, opportunityId: w.project, materialId, position, name: "x", sku: "", unit: "bag", formula: "1", wastagePercent: 0, rounding: "up", calcQty, supplier: "", notes: "" });
      }
      return { sand, pins };
    });
    await readyForConstruction(w.base, w.project);
    await w.office.mutation(api.crm.pipeline.moveStage, { id: w.project, to: LAST, now: NOW + 1 });
    const stock = async (id: typeof ids.sand) => (await w.base.run((ctx) => ctx.db.get(id)))!.inStock;
    expect([await stock(ids.sand), await stock(ids.pins)]).toEqual([6, 0]);
    expect((await w.office.query(api.crm.stock.usage, { id: w.project }))!.recordedAt).toBe(NOW + 1);
  });
});

describe("ordering what is short", () => {
  it("makes the drafts with the quantities typed, and leaves out a line set to nothing", async () => {
    const w = await won();
    const [a, b] = await w.base.run(async (ctx) => {
      const out = [];
      for (const [name, position] of [["Turf", 0], ["Pins", 1]] as const) {
        const materialId = await ctx.db.insert("materials", { businessId: w.qft, name, nameKey: name.toLowerCase(), sku: "", category: "", unit: "bag", supplier: "S", sizeDetails: "", formula: "1", wastagePercent: 0, rounding: "up", createdAt: 1, updatedAt: 1 });
        out.push(await ctx.db.insert("takeoffLines", { businessId: w.qft, opportunityId: w.project, materialId, position, name, sku: "", unit: "bag", formula: "1", wastagePercent: 0, rounding: "up", calcQty: 3, supplier: "S", notes: "" }));
      }
      return out;
    });
    const list = (await w.office.query(api.crm.purchaseOrders.list, { id: w.project }))!;
    expect(list.toOrder.map((l) => [l.name, l.qty])).toEqual([["Turf", 3], ["Pins", 3]]);
    await w.office.mutation(api.crm.purchaseOrders.createFromTakeoff, { id: w.project, qtys: [{ takeoffLineId: a, qty: 7 }, { takeoffLineId: b, qty: 0 }], now: NOW });
    const orders = (await w.office.query(api.crm.purchaseOrders.list, { id: w.project }))!.orders;
    expect(orders.flatMap((o) => o.lines.map((l) => [l.name, l.qty]))).toEqual([["Turf", 7]]);
  });
});
