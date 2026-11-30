/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { lineReadiness, readinessOf } from "../../convex/crm/lib/purchaseOrders";
import { seeded } from "./pipelineSeed";

/* Stock and supplier orders (D-138, D-141). */

const NOW = Date.UTC(2026, 10, 27);
type World = Awaited<ReturnType<typeof seeded>>;

describe("a quantity of nothing", () => {
  it("says there is no quantity, not that it is in stock", () => {
    expect(lineReadiness({ id: "a", qty: 0, inStock: null }, []).state).toBe("none");
    expect(lineReadiness({ id: "a", qty: 0, inStock: 5 }, []).state).toBe("none");
    expect(readinessOf([{ id: "a", qty: 0, inStock: null }], []).ready).toBe(false);
    expect(readinessOf([{ id: "a", qty: 0, inStock: null }, { id: "b", qty: 1, inStock: 2 }], []).ready).toBe(true);
  });
});

const material = (w: World, name: string, formula: string, inStock?: number) =>
  w.admin.mutation(api.crm.materials.save, { businessId: w.qft, name, sku: "", category: "", unit: "bag", supplier: "SandCo", sizeDetails: "", formula, wastagePercent: 0, rounding: "up", ...(inStock === undefined ? {} : { inStock }), now: NOW });
describe("stock in the yard", () => {
  const job = (w: World, code: string, closedAt: number) =>
    w.base.run((ctx) => ctx.db.insert("opportunities", { businessId: w.qft, clientId: w.clientId, code, title: code, pipeline: "Preplanning", stage: "Material Takeoff & Availability", requestedAt: 1, owner: "x", searchText: code, outcome: "won", jobNumber: closedAt, closedAt }));
  async function yard() {
    const w = await seeded();
    const infill = await material(w, "Infill", "quantity", 10);
    const first = await job(w, "JOB-1", 1);
    const second = await job(w, "JOB-2", 2);
    for (const [id, qty] of [[first, 7], [second, 6]] as const) {
      await w.office.mutation(api.crm.takeoff.addLine, { id, materialId: infill });
      await w.office.mutation(api.crm.takeoff.saveInputs, { id, inputs: { quantity: qty }, now: NOW });
    }
    const line = async (id: Id<"opportunities">) => (await w.office.query(api.crm.takeoff.get, { id }))!.lines[0];
    const stock = async () => (await w.office.query(api.crm.stock.list, { businessId: w.qft })).items[0];
    return { ...w, infill, first, second, line, stock };
  }

  it("gives the earlier job the stock first, so two jobs never count the same bags", async () => {
    const w = await yard();
    expect(await w.line(w.first)).toMatchObject({ onHand: 10, inStock: 10 });
    expect(await w.line(w.second)).toMatchObject({ onHand: 10, inStock: 3 });
    expect(await w.stock()).toMatchObject({ inStock: 10, needed: 13, jobs: 2, countedBy: "Sal" });
    // The later job orders only what is short for it.
    await w.office.mutation(api.crm.purchaseOrders.createFromTakeoff, { id: w.second, now: NOW });
    expect((await w.office.query(api.crm.purchaseOrders.list, { id: w.second }))!.orders[0].lines[0]).toMatchObject({ qty: 3, materialId: w.infill });
  });

  it("is corrected by counting, and says when and by whom", async () => {
    const w = await yard();
    await w.office.mutation(api.crm.stock.count, { businessId: w.qft, counts: [{ materialId: w.infill, qty: 4 }], now: NOW + 5 });
    expect(await w.stock()).toMatchObject({ inStock: 4, countedAt: NOW + 5, countedBy: "Olga Office" });
    const history = await w.office.query(api.crm.stock.history, { materialId: w.infill });
    expect(history.map((h) => [h.reason, h.change, h.after])).toEqual([["count", -6, 4], ["count", 10, 10]]);
    await expect(w.sales.mutation(api.crm.stock.count, { businessId: w.qft, counts: [{ materialId: w.infill, qty: 1 }], now: NOW })).rejects.toThrow();
  });

  it("tracks every material, counting nothing recorded as none in the yard, with what is short first", async () => {
    const w = await yard();
    const sand = await material(w, "Sand", "quantity");
    await w.office.mutation(api.crm.takeoff.addLine, { id: w.first, materialId: sand });
    await w.office.mutation(api.crm.takeoff.saveInputs, { id: w.first, inputs: { quantity: 7 }, now: NOW });
    await material(w, "Unused", "quantity");
    const items = (await w.office.query(api.crm.stock.list, { businessId: w.qft })).items;
    expect(items.map((i) => [i.name, i.inStock, i.needed])).toEqual([["Infill", 10, 13], ["Sand", 0, 7], ["Unused", 0, 0]]);
    const lines = (await w.office.query(api.crm.takeoff.get, { id: w.first }))!.lines;
    expect(lines.find((l) => l.name === "Sand")).toMatchObject({ onHand: 0, inStock: 0 });
    // Nothing is suggested from the yard for a material the yard does not hold.
    expect((await w.office.query(api.crm.stock.usage, { id: w.first }))!.rows.find((r) => r.name === "Sand")?.suggested).toBe(0);
  });

  it("takes what a finished job used out of the yard once, and frees the others", async () => {
    const w = await yard();
    await w.base.run((ctx) => ctx.db.patch(w.first, { pipeline: "Finance", stage: "Send Final Invoice" }));
    expect((await w.office.query(api.crm.stock.list, { businessId: w.qft })).toRecord.map((j) => j.code)).toEqual(["JOB-1"]);
    expect((await w.office.query(api.crm.stock.usage, { id: w.first }))!.rows).toMatchObject([{ name: "Infill", inStock: 10, suggested: 7 }]);
    await w.office.mutation(api.crm.stock.recordUse, { id: w.first, rows: [{ materialId: w.infill, used: 7 }], now: NOW });
    expect(await w.stock()).toMatchObject({ inStock: 3, needed: 6, jobs: 1 });
    expect((await w.office.query(api.crm.stock.list, { businessId: w.qft })).toRecord).toEqual([]);
    await expect(w.office.mutation(api.crm.stock.recordUse, { id: w.first, rows: [], now: NOW })).rejects.toThrow(/already recorded/);
  });

  /** Orders what a job is short of and marks it delivered; `toStock` is what actually arrived, left out for all of it. */
  async function deliver(w: Awaited<ReturnType<typeof yard>>, id: Id<"opportunities">, toStock?: { materialId: Id<"materials">; qty: number }[]) {
    await w.office.mutation(api.crm.purchaseOrders.createFromTakeoff, { id, now: NOW });
    const po = (await w.office.query(api.crm.purchaseOrders.list, { id }))!.orders.find((o) => o.status === "draft")!.id;
    await w.office.mutation(api.crm.purchaseOrders.setStatus, { id: po, status: "ordered", now: NOW });
    await w.office.mutation(api.crm.purchaseOrders.setStatus, { id: po, status: "delivered", now: NOW, ...(toStock ? { toStock } : {}) });
  }
  const orders = async (w: World, id: Id<"opportunities">) => (await w.office.query(api.crm.purchaseOrders.list, { id }))!;

  it("puts a whole delivery for a job into stock", async () => {
    const w = await yard();
    await deliver(w, w.second);
    expect(await w.stock()).toMatchObject({ inStock: 13, needed: 13 });
    expect(await orders(w, w.second)).toMatchObject({ toOrderCount: 0, readiness: { ready: true, lines: [{ state: "delivered" }] } });
  });

  it("keeps what was delivered for a job aside for it, even from a job installing sooner", async () => {
    const w = await yard();
    await w.office.mutation(api.crm.stock.count, { businessId: w.qft, counts: [{ materialId: w.infill, qty: 0 }], now: NOW });
    await deliver(w, w.second);
    expect(await w.line(w.second)).toMatchObject({ onHand: 6, inStock: 6 });
    expect(await w.line(w.first)).toMatchObject({ onHand: 6, inStock: 0 });
  });

  it("leaves what did not arrive still to be ordered", async () => {
    const w = await yard();
    await deliver(w, w.second, [{ materialId: w.infill, qty: 1 }]);
    expect(await w.stock()).toMatchObject({ inStock: 11 });
    // One arrived for this job and the first job leaves three: two of its six are still short.
    expect(await w.line(w.second)).toMatchObject({ inStock: 4 });
    expect(await orders(w, w.second)).toMatchObject({ toOrderCount: 1, readiness: { ready: false, open: 1 } });
    await w.office.mutation(api.crm.purchaseOrders.createFromTakeoff, { id: w.second, now: NOW });
    expect((await orders(w, w.second)).orders.find((o) => o.status === "draft")!.lines[0].qty).toBe(2);
  });

  it("counts a job order delivered before this rule as already with the job", async () => {
    const w = await yard();
    await deliver(w, w.second, []);
    const po = (await orders(w, w.second)).orders[0].id;
    await w.base.run((ctx) => ctx.db.patch(po, { received: undefined }));
    expect(await w.stock()).toMatchObject({ inStock: 10, needed: 10 });
    expect(await orders(w, w.second)).toMatchObject({ toOrderCount: 0, readiness: { ready: true } });
    expect((await w.office.query(api.crm.stock.usage, { id: w.second }))!.rows[0].suggested).toBe(3);
  });

  it("suggests everything a job needed as used, and what is not used stays in stock", async () => {
    const w = await yard();
    await deliver(w, w.second);
    expect((await w.office.query(api.crm.stock.usage, { id: w.second }))!.rows[0].suggested).toBe(6);
    await w.office.mutation(api.crm.stock.recordUse, { id: w.second, rows: [{ materialId: w.infill, used: 4 }], now: NOW });
    expect(await w.stock()).toMatchObject({ inStock: 9, needed: 7, jobs: 1 });
  });

  it("orders for the yard or a job from the Orders tab, and logs what was already bought", async () => {
    const w = await yard();
    const draft = await w.office.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "SandCo", notes: "", state: "draft", lines: [{ materialId: w.infill, qty: 5 }], now: NOW });
    expect(await w.stock()).toMatchObject({ inStock: 10 });
    await w.office.mutation(api.crm.purchaseOrders.setStatus, { id: draft, status: "ordered", now: NOW });
    await w.office.mutation(api.crm.purchaseOrders.setStatus, { id: draft, status: "delivered", now: NOW, toStock: [{ materialId: w.infill, qty: 5 }] });
    await w.office.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "Home Depot", notes: "", lines: [{ materialId: w.infill, qty: 2 }], state: "received", date: NOW, now: NOW });
    expect(await w.stock()).toMatchObject({ inStock: 17 });
    // Bought for a job: it goes into stock too, set aside for that job.
    await w.office.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, opportunityId: w.second, supplier: "SandCo", notes: "", lines: [{ materialId: w.infill, qty: 6 }], state: "received", date: NOW, now: NOW });
    expect(await w.stock()).toMatchObject({ inStock: 23, needed: 13, jobs: 2 });
    expect(await w.line(w.second)).toMatchObject({ inStock: 16 });
    const all = await w.office.query(api.crm.purchaseOrders.all, { businessId: w.qft });
    expect(all.orders.map((o) => [o.number, o.status, o.job?.code ?? "stock"]).sort()).toEqual([["PO-JOB-2-1", "delivered", "JOB-2"], ["PO-STOCK-1", "delivered", "stock"], ["PO-STOCK-2", "delivered", "stock"]]);
    await expect(w.office.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "x", notes: "", state: "draft", lines: [], now: NOW })).rejects.toThrow(/at least one/);
    await expect(w.office.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "x", notes: "", state: "received", lines: [{ materialId: w.infill, qty: 1 }], now: NOW })).rejects.toThrow(/day it was bought/);
    const onWay = await w.office.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "x", notes: "", state: "ordered", date: NOW + 1, lines: [{ materialId: w.infill, qty: 1 }], now: NOW });
    expect(await w.base.run((ctx) => ctx.db.get(onWay))).toMatchObject({ status: "ordered", orderedAt: NOW, expectedDate: NOW + 1 });
    expect(await w.stock()).toMatchObject({ inStock: 23 });
    await expect(w.sales.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "x", notes: "", state: "draft", lines: [{ materialId: w.infill, qty: 1 }], now: NOW })).rejects.toThrow();
  });
});
