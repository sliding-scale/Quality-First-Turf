/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { signedInAs } from "./helpers";
import { NOW, seeded } from "./pipelineSeed";
import { signedQuote } from "./quoteSeed";

type World = Awaited<ReturnType<typeof seeded>>;

const details = { contactName: "", phone: "", email: "", website: "", address: "", supplies: "", portalUrl: "", notes: "", active: true };
const addSupplier = (w: World, name: string, over: Record<string, unknown> = {}) =>
  w.office.mutation(api.crm.suppliers.save, { businessId: w.qft, name, ...details, now: NOW, ...over });
const list = (w: World, as = w.pm) => as.query(api.crm.suppliers.list, { businessId: w.qft, search: "", page: 1 });
async function blindPm(w: World) {
  const blind = await signedInAs(w.base, { key: "blind", roles: ["pm"], businessIds: [w.qft], name: "Blind" });
  await w.base.run(async (ctx) => {
    const u = (await ctx.db.query("users").collect()).find((x) => x.name === "Blind")!;
    await ctx.db.patch(u._id, { permissions: { prices: "none" } });
  });
  return blind;
}
const wonProject = (w: World) =>
  w.base.run((ctx) =>
    ctx.db.insert("opportunities", { businessId: w.qft, clientId: w.clientId, code: "SUP-1", title: "Yard", pipeline: "Preplanning", stage: "Material Takeoff & Availability", requestedAt: 1, owner: "x", searchText: "SUP-1", outcome: "won", jobNumber: 9, closedAt: 1 }),
  );

describe("Suppliers (D-139)", () => {
  it("lets Preplanning add suppliers, Sales only look, and an installer see nothing", async () => {
    const w = await seeded();
    await addSupplier(w, "Sunburst Building", { contactName: "Ann", phone: "6264464994", supplies: "Rock" });
    expect((await list(w)).rows[0]).toMatchObject({ name: "Sunburst Building", contactName: "Ann", phone: "(626) 446-4994", supplies: "Rock", active: true, minOrderCents: null, leadTimeDays: null, orderMethod: null });
    expect((await list(w, w.sales)).total).toBe(1);
    await expect(w.sales.mutation(api.crm.suppliers.save, { businessId: w.qft, name: "X", ...details, now: NOW })).rejects.toThrow(/can view/);
    await expect(list(w, w.installer)).rejects.toThrow();
    await expect(w.outsider.query(api.crm.suppliers.list, { businessId: w.qft, search: "", page: 1 })).rejects.toThrow();
  });

  it("keeps names unique ignoring case and spaces, and searches name, contact, supplies and address", async () => {
    const w = await seeded();
    const id = await addSupplier(w, "Sunburst Building", { address: "282 Live Oak Ave" });
    await expect(addSupplier(w, "  sunburst   BUILDING ")).rejects.toThrow(/already exists/);
    await addSupplier(w, "Sunburst Building", { id, address: "282 Live Oak Ave", notes: "same name, same record" });
    await addSupplier(w, "Ontario", { supplies: "Boulders" });
    const find = async (search: string) => (await w.pm.query(api.crm.suppliers.list, { businessId: w.qft, search, page: 1 })).rows.map((r) => r.name);
    expect(await find("live oak")).toEqual(["Sunburst Building"]);
    expect(await find("boulder")).toEqual(["Ontario"]);
    expect(await find("")).toEqual(["Ontario", "Sunburst Building"]);
  });

  it("checks name, phone, email, lead time and minimum", async () => {
    const w = await seeded();
    await expect(addSupplier(w, "  ")).rejects.toThrow(/name/);
    await expect(addSupplier(w, "A", { phone: "951" })).rejects.toThrow(/10 digits/);
    await expect(addSupplier(w, "B", { email: "x" })).rejects.toThrow(/email/);
    await expect(addSupplier(w, "C", { leadTimeDays: 400 })).rejects.toThrow(/lead time/);
    await expect(addSupplier(w, "D", { minOrderCents: -1 })).rejects.toThrow(/minimum/);
  });

  it("hides the minimum without price access and keeps it on their save", async () => {
    const w = await seeded();
    const id = await addSupplier(w, "Ontario", { minOrderCents: 25000 });
    const blind = await blindPm(w);
    expect((await list(w, blind)).rows[0].minOrderCents).toBeNull();
    await blind.mutation(api.crm.suppliers.save, { id, businessId: w.qft, name: "Ontario Yard", ...details, now: NOW });
    expect((await list(w)).rows[0]).toMatchObject({ name: "Ontario Yard", minOrderCents: 25000 });
  });

  it("refuses another business's supplier", async () => {
    const w = await seeded();
    const id = await addSupplier(w, "Ontario");
    await expect(w.admin.mutation(api.crm.suppliers.save, { id, businessId: w.other, name: "Taken", ...details, now: NOW })).rejects.toThrow(/no longer exists/);
  });

  it("deletes only an unused supplier, and only with full access", async () => {
    const w = await seeded();
    const onMaterial = await addSupplier(w, "On material");
    const onLine = await addSupplier(w, "On line");
    const onOrder = await addSupplier(w, "On order");
    const unused = await addSupplier(w, "Unused");
    const project = await wonProject(w);
    await w.base.run(async (ctx) => {
      await ctx.db.insert("materials", { businessId: w.qft, name: "Rock", nameKey: "rock", sku: "", category: "", unit: "ton", supplier: "", sizeDetails: "", formula: "1", wastagePercent: 0, rounding: "up", suppliers: [{ supplierId: onMaterial }], createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("takeoffLines", { businessId: w.qft, opportunityId: project, position: 0, name: "Rock", sku: "", unit: "ton", formula: "1", wastagePercent: 0, rounding: "up", supplier: "On line", supplierId: onLine, notes: "" });
      await ctx.db.insert("purchaseOrders", { businessId: w.qft, number: "PO-1", supplier: "On order", supplierId: onOrder, status: "draft", lines: [], notes: "", createdByName: "x", createdAt: 1 });
    });
    for (const id of [onMaterial, onLine, onOrder] as Id<"suppliers">[]) await expect(w.admin.mutation(api.crm.suppliers.remove, { id })).rejects.toThrow(/switch it off/);
    await expect(w.office.mutation(api.crm.suppliers.remove, { id: unused })).rejects.toThrow();
    await w.admin.mutation(api.crm.suppliers.remove, { id: unused });
    expect((await list(w)).total).toBe(3);
  });
});

const material = { sku: "", category: "", unit: "ton", supplier: "", sizeDetails: "", formula: "1", wastagePercent: 0, rounding: "up" as const, now: NOW };
const saveMaterial = (w: World, name: string, over: Record<string, unknown> = {}, as = w.office) => as.mutation(api.crm.materials.save, { businessId: w.qft, name, ...material, ...over });
const materialRows = async (w: World, search = "") => (await w.pm.query(api.crm.materials.list, { businessId: w.qft, search, page: 1 })).rows;

describe("A material's suppliers (D-139)", () => {
  it("shows the first active supplier everywhere the material's supplier shows", async () => {
    const w = await seeded();
    const off = await addSupplier(w, "Sunburst", { active: false });
    const second = await addSupplier(w, "Southeast");
    await saveMaterial(w, "Boulders", { supplier: "typed before", suppliers: [{ supplierId: off }, { supplierId: second, costCents: 7000 }], costCents: 6000 });
    expect((await materialRows(w))[0]).toMatchObject({
      supplier: "Southeast", typed: "",
      suppliers: [{ supplierId: off, name: "Sunburst", active: false, costCents: null, leadTimeDays: null, oftenOut: false }, { supplierId: second, name: "Southeast", active: true, costCents: 7000 }],
    });
    expect(await materialRows(w, "southeast")).toHaveLength(1);
    expect((await w.pm.query(api.crm.materials.options, { businessId: w.qft }))[0].supplier).toBe("Southeast");
    expect((await w.pm.query(api.crm.stock.list, { businessId: w.qft })).items[0].supplier).toBe("Southeast");
    expect((await w.pm.query(api.crm.purchaseOrders.all, { businessId: w.qft })).materials[0]).toMatchObject({ supplier: "Southeast", supplierId: second });
  });

  it("keeps the list when a save leaves it out, and clears it when the list is empty", async () => {
    const w = await seeded();
    const a = await addSupplier(w, "Southeast");
    const id = await saveMaterial(w, "Boulders", { suppliers: [{ supplierId: a }] });
    await saveMaterial(w, "Boulders", { id });
    expect((await materialRows(w))[0].suppliers).toHaveLength(1);
    await saveMaterial(w, "Boulders", { id, suppliers: [], supplier: "Home Depot" });
    expect((await materialRows(w))[0]).toMatchObject({ suppliers: [], supplier: "Home Depot", typed: "Home Depot" });
  });

  it("keeps each supplier's price when someone without price access saves", async () => {
    const w = await seeded();
    const a = await addSupplier(w, "Southeast");
    const b = await addSupplier(w, "Ontario");
    const id = await saveMaterial(w, "Boulders", { suppliers: [{ supplierId: a, costCents: 7000 }] });
    const blind = await blindPm(w);
    expect((await blind.query(api.crm.materials.list, { businessId: w.qft, search: "", page: 1 })).rows[0].suppliers[0].costCents).toBeNull();
    await saveMaterial(w, "Boulders", { id, suppliers: [{ supplierId: b, costCents: 1 }, { supplierId: a, oftenOut: true }] }, blind);
    expect((await materialRows(w))[0].suppliers).toMatchObject([{ supplierId: b, costCents: null }, { supplierId: a, costCents: 7000, oftenOut: true }]);
  });

  it("refuses a repeated or foreign supplier and bad numbers", async () => {
    const w = await seeded();
    const a = await addSupplier(w, "Southeast");
    const foreign = await w.admin.mutation(api.crm.suppliers.save, { businessId: w.other, name: "Elsewhere", ...details, now: NOW });
    await expect(saveMaterial(w, "R", { suppliers: [{ supplierId: a }, { supplierId: a }] })).rejects.toThrow(/once/);
    await expect(saveMaterial(w, "R", { suppliers: [{ supplierId: foreign }] })).rejects.toThrow(/no longer exists/);
    await expect(saveMaterial(w, "R", { suppliers: [{ supplierId: a, leadTimeDays: 400 }] })).rejects.toThrow(/lead time/);
    await expect(saveMaterial(w, "R", { suppliers: [{ supplierId: a, costCents: 1.5 }] })).rejects.toThrow(/cost/);
  });

  it("offers carriers of everything first, then the first material's order, then the rest", async () => {
    const w = await seeded();
    const a = await addSupplier(w, "Alpha", { orderMethod: "phone", phone: "9095551234" });
    const b = await addSupplier(w, "Bravo", { leadTimeDays: 5 });
    const c = await addSupplier(w, "Charlie");
    await addSupplier(w, "Delta", { active: false });
    const x = await saveMaterial(w, "X", { costCents: 100, suppliers: [{ supplierId: a }, { supplierId: b, costCents: 250 }] });
    const y = await saveMaterial(w, "Y", { suppliers: [{ supplierId: b }] });
    const both = await w.pm.query(api.crm.suppliers.choices, { businessId: w.qft, materialIds: [x, y] });
    expect(both.map((s) => [s.id, s.listed, s.carriesAll, s.costCents])).toEqual([[b, true, true, null], [a, true, false, null], [c, false, false, null]]);
    const one = await w.pm.query(api.crm.suppliers.choices, { businessId: w.qft, materialIds: [x] });
    expect(one.map((s) => [s.id, s.costCents, s.leadTimeDays])).toEqual([[a, 100, null], [b, 250, 5], [c, 100, null]]);
    expect(one[0]).toMatchObject({ orderMethod: "phone", phone: "(909) 555-1234" });
    expect((await w.pm.query(api.crm.suppliers.choices, { businessId: w.qft, materialIds: [] })).every((s) => !s.carriesAll && !s.listed)).toBe(true);
    const blind = await blindPm(w);
    expect((await blind.query(api.crm.suppliers.choices, { businessId: w.qft, materialIds: [x] })).every((s) => s.costCents === null)).toBe(true);
  });
});

/** A material listing Southeast (priced 70.00, 5 days) then Ontario, with a project and a kit holding it. */
async function world4() {
  const w = await seeded();
  const southeast = await addSupplier(w, "Southeast", { leadTimeDays: 5 });
  const ontario = await addSupplier(w, "Ontario", { leadTimeDays: 2 });
  const material = await saveMaterial(w, "Boulders", { costCents: 6000, leadTimeDays: 9, suppliers: [{ supplierId: southeast, costCents: 7000 }, { supplierId: ontario }] });
  const project = await wonProject(w);
  const lines = async () => (await w.pm.query(api.crm.takeoff.get, { id: project }))!.lines;
  return { w, southeast, ontario, material, project, lines };
}
const lineEdit = (lineId: string, over: Record<string, unknown> = {}) => ({ lineId: lineId as Id<"takeoffLines">, qtyOverride: null, supplier: "Southeast", leadTimeDays: 5, unitCostCents: 7000, notes: "", ...over });

describe("Takeoff lines and suppliers (D-139)", () => {
  it("takes the suggested supplier, price and lead time however a line arrives, and on refresh", async () => {
    const { w, southeast, material, project, lines } = await world4();
    const suggested = { supplier: "Southeast", supplierId: southeast, unitCostCents: 7000, leadTimeDays: 5 };
    await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: material });
    expect((await lines())[0]).toMatchObject(suggested);
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit((await lines())[0].id, { supplier: "Typed", supplierId: null, leadTimeDays: 1, unitCostCents: 1 }));
    await w.pm.mutation(api.crm.takeoff.refreshLine, { lineId: (await lines())[0].id });
    expect((await lines())[0]).toMatchObject(suggested);

    await w.pm.mutation(api.crm.takeoff.removeLine, { lineId: (await lines())[0].id });
    const kitId = await w.base.run((ctx) => ctx.db.insert("materialKits", { businessId: w.qft, name: "Rock", nameKey: "rock", group: "", description: "", materialIds: [material], createdAt: 1, updatedAt: 1 }));
    await w.pm.mutation(api.crm.takeoff.addKit, { id: project, kitId });
    expect((await lines())[0]).toMatchObject(suggested);

    // The fill from the approved quote, which runs by itself when a sale is won.
    await w.base.run((ctx) => ctx.db.insert("serviceKits", { businessId: w.qft, key: "rock work", service: "Rock work", kitIds: [kitId], measure: "none", updatedAt: 1, updatedByName: "x" }));
    await signedQuote(w, { lines: [{ kind: "item" as const, name: "Rock work", description: "", quantity: 1, unitPriceCents: 100, optional: false, selected: true }] });
    await w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW });
    expect((await w.pm.query(api.crm.takeoff.get, { id: w.project }))!.lines[0]).toMatchObject(suggested);
  });

  it("stores the chosen supplier's name, and keeps the link when a save leaves it out", async () => {
    const { w, southeast, ontario, material, project, lines } = await world4();
    await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: material });
    const id = (await lines())[0].id;
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplierId: ontario, supplier: "ignored", leadTimeDays: 2, unitCostCents: 6000 }));
    expect((await lines())[0]).toMatchObject({ supplier: "Ontario", supplierId: ontario, leadTimeDays: 2, unitCostCents: 6000 });
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplier: "Ontario", notes: "note" }));
    expect((await lines())[0].supplierId).toBe(ontario);
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplier: "Home Depot" }));
    expect((await lines())[0]).toMatchObject({ supplier: "Home Depot", supplierId: null });
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplier: "Southeast", supplierId: southeast }));
    expect((await lines())[0].supplierId).toBe(southeast);
  });

  it("refuses a switched-off or foreign supplier, but keeps one the line already has", async () => {
    const { w, southeast, material, project, lines } = await world4();
    await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: material });
    const id = (await lines())[0].id;
    const off = await addSupplier(w, "Closed Yard", { active: false });
    const foreign = await w.admin.mutation(api.crm.suppliers.save, { businessId: w.other, name: "Elsewhere", ...details, now: NOW });
    await expect(w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplierId: off }))).rejects.toThrow(/switched off/);
    await expect(w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplierId: foreign }))).rejects.toThrow(/no longer exists/);
    await w.office.mutation(api.crm.suppliers.save, { id: southeast, businessId: w.qft, name: "Southeast", ...details, active: false, now: NOW });
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(id, { supplierId: southeast, notes: "still fine" }));
    expect((await lines())[0]).toMatchObject({ supplierId: southeast, notes: "still fine" });
  });
});

/** world4 plus an unlisted material, both on the takeoff of the project. */
async function world5() {
  const base = await world4();
  const { w, material, project } = base;
  const gravel = await saveMaterial(w, "Gravel", { costCents: 1000, leadTimeDays: 1, supplier: "Home Depot" });
  await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: material });
  await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: gravel });
  const orders = async (as = w.pm) => (await as.query(api.crm.purchaseOrders.list, { id: project }))!.orders;
  const make = () => w.pm.mutation(api.crm.purchaseOrders.createFromTakeoff, { id: project, now: NOW });
  const named = async (name: string) => (await orders()).find((o) => o.supplier === name)!;
  const stored = (id: string) => w.base.run((ctx) => ctx.db.get(id as Id<"purchaseOrders">));
  return { ...base, gravel, orders, make, named, stored };
}
const saveOrder = (w: World, id: string, over: Record<string, unknown>) => w.pm.mutation(api.crm.purchaseOrders.save, { id: id as Id<"purchaseOrders">, supplier: "", notes: "", ...over });
const place = (w: World, id: string, today?: number) => w.pm.mutation(api.crm.purchaseOrders.setStatus, { id: id as Id<"purchaseOrders">, status: "ordered", now: NOW, ...(today === undefined ? {} : { today }) });
const TODAY = Date.UTC(2026, 11, 1);
const DAY = 86_400_000;

describe("Orders and suppliers (D-139)", () => {
  it("makes one order per supplier under its current name, even across a rename", async () => {
    const { w, southeast, gravel, project, make, orders, lines } = await world5();
    await w.office.mutation(api.crm.suppliers.save, { id: southeast, businessId: w.qft, name: "Southeast Materials", ...details, now: NOW });
    const second = (await lines()).find((l) => l.materialId === gravel)!;
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(second.id, { supplierId: southeast, supplier: "" }));
    expect(await make()).toBe(1);
    expect((await orders())[0]).toMatchObject({ supplier: "Southeast Materials", supplierId: southeast });
    expect((await w.pm.query(api.crm.takeoff.get, { id: project }))!.lines[0].supplier).toBe("Southeast");
  });

  it("reprices a draft when its supplier changes; an unlisted material takes its own price", async () => {
    const { w, southeast, ontario, make, named, stored } = await world5();
    await make();
    const draft = await named("Southeast");
    expect(draft).toMatchObject({ supplierId: southeast, lines: [{ name: "Boulders", unitCostCents: 7000 }] });
    await saveOrder(w, draft.id, { supplierId: ontario });
    expect(await named("Ontario")).toMatchObject({ supplierId: ontario, lines: [{ unitCostCents: 6000 }] });
    await saveOrder(w, draft.id, { supplier: "One-off Yard", supplierId: null });
    expect(await named("One-off Yard")).toMatchObject({ supplierId: null, lines: [{ unitCostCents: 6000 }] });
    const depot = await named("Home Depot");
    await saveOrder(w, depot.id, { supplierId: southeast });
    expect(await stored(depot.id)).toMatchObject({ supplier: "Southeast", lines: [{ unitCostCents: 1000 }] });
    await place(w, depot.id, TODAY);
    // Southeast's lead time (5 days) came with it.
    expect((await stored(depot.id))!.expectedDate).toBe(TODAY + 5 * DAY);
  });

  it("changes only the name on an order already placed, and keeps the link when a save leaves it out", async () => {
    const { w, southeast, ontario, make, named } = await world5();
    await make();
    const draft = await named("Southeast");
    await saveOrder(w, draft.id, { supplier: "Southeast", notes: "call first" });
    expect(await named("Southeast")).toMatchObject({ supplierId: southeast, lines: [{ unitCostCents: 7000 }] });
    await place(w, draft.id);
    await saveOrder(w, draft.id, { supplierId: ontario });
    expect(await named("Ontario")).toMatchObject({ supplierId: ontario, lines: [{ unitCostCents: 7000 }] });
  });

  it("still saves an order naming a switched-off supplier, and refuses switching to one or to a foreign one", async () => {
    const { w, southeast, make, named } = await world5();
    await make();
    const draft = await named("Southeast");
    await w.office.mutation(api.crm.suppliers.save, { id: southeast, businessId: w.qft, name: "Southeast", ...details, active: false, now: NOW });
    await saveOrder(w, draft.id, { supplierId: southeast, notes: "still" });
    expect(await named("Southeast")).toMatchObject({ supplierId: southeast, notes: "still" });
    const off = await addSupplier(w, "Closed Yard", { active: false });
    const foreign = await w.admin.mutation(api.crm.suppliers.save, { businessId: w.other, name: "Elsewhere", ...details, now: NOW });
    await expect(saveOrder(w, draft.id, { supplierId: off })).rejects.toThrow(/switched off/);
    await expect(saveOrder(w, draft.id, { supplierId: foreign })).rejects.toThrow(/no longer exists/);
  });

  it("fills the expected date from the longest lead time when placed, unless one is typed or none is known", async () => {
    const { w, make, named, stored } = await world5();
    await make();
    const southeast = await named("Southeast");
    await place(w, southeast.id, TODAY);
    expect((await named("Southeast")).expectedDate).toBe(TODAY + 5 * DAY);
    const depot = await named("Home Depot");
    await saveOrder(w, depot.id, { supplier: "Home Depot", expectedDate: TODAY + 30 * DAY });
    await place(w, depot.id, TODAY);
    expect((await named("Home Depot")).expectedDate).toBe(TODAY + 30 * DAY);
    const sand = await saveMaterial(w, "Sand", {});
    const noLead = await w.pm.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "Anyone", notes: "", state: "ordered", lines: [{ materialId: sand, qty: 1 }], today: TODAY, now: NOW });
    expect((await stored(noLead))!.expectedDate).toBeUndefined();
  });

  it("warns on a draft about the minimum and items often out, hides the minimum without prices, and drops both once placed", async () => {
    const { w, southeast, material, make, named, orders } = await world5();
    await w.office.mutation(api.crm.suppliers.save, { id: southeast, businessId: w.qft, name: "Southeast", ...details, leadTimeDays: 5, minOrderCents: 25000, now: NOW });
    await saveMaterial(w, "Boulders", { id: material, costCents: 6000, suppliers: [{ supplierId: southeast, costCents: 7000, oftenOut: true }] });
    await make();
    const draft = await named("Southeast");
    expect(draft.minimum).toEqual({ state: "under", minCents: 25000, totalCents: 7000, shortCents: 18000 });
    expect(draft.lines[0].oftenOut).toBe(true);
    const blind = await blindPm(w);
    expect((await orders(blind)).find((o) => o.id === draft.id)).toMatchObject({ minimum: null, lines: [{ oftenOut: true, unitCostCents: null }] });
    expect((await w.pm.query(api.crm.purchaseOrders.all, { businessId: w.qft })).orders.find((o) => o.id === draft.id)!.minimum?.state).toBe("under");
    await place(w, draft.id);
    expect(await named("Southeast")).toMatchObject({ minimum: null, lines: [{ oftenOut: false }] });
  });

  it("prices an added order by the chosen supplier, and keeps a blind person's switch priced", async () => {
    const { w, southeast, ontario, material, stored } = await world5();
    const id = await w.pm.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "", supplierId: southeast, notes: "", state: "ordered", lines: [{ materialId: material, qty: 2 }], today: TODAY, now: NOW });
    expect(await stored(id)).toMatchObject({ supplier: "Southeast", supplierId: southeast, expectedDate: TODAY + 5 * DAY, lines: [{ unitCostCents: 7000, leadTimeDays: 5 }] });
    const blind = await blindPm(w);
    const draft = await blind.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "", supplierId: southeast, notes: "", state: "draft", lines: [{ materialId: material, qty: 1 }], now: NOW });
    await blind.mutation(api.crm.purchaseOrders.save, { id: draft, supplier: "", supplierId: ontario, notes: "" });
    expect((await stored(draft))!.lines[0].unitCostCents).toBe(6000);
  });
});

describe("Loading the suppliers from Bigin (D-139)", () => {
  const load = (w: World, as = w.admin) => as.mutation(api.crm.suppliers.loadStarter, { businessId: w.qft, now: NOW });

  it("adds the nine once, and keeps one already there as it is", async () => {
    const w = await seeded();
    const mine = await addSupplier(w, "ontario  building materials", { notes: "mine" });
    expect(await load(w)).toEqual({ added: 8, kept: 1, linked: 0 });
    expect(await load(w)).toEqual({ added: 0, kept: 9, linked: 0 });
    const rows = (await list(w)).rows;
    expect(rows).toHaveLength(9);
    expect(rows.find((r) => r.id === mine)).toMatchObject({ name: "ontario building materials", notes: "mine", address: "" });
    expect(rows.find((r) => r.name === "Ewing Irrigation")).toMatchObject({
      contactName: "Jarred Hutto", phone: "(951) 653-1107", email: "", address: "6479 Box Spring Blvd, Riverside, CA 92507", supplies: "", orderMethod: null, minOrderCents: null, leadTimeDays: null, active: true,
    });
    expect(rows.find((r) => r.name === "O.F. Wolfinbarger Inc.")).toMatchObject({ phone: "(909) 627-7481", supplies: "Mulch, decorative rock, decomposed granite, soils" });
  });

  it("links names already typed that match, in this business only", async () => {
    const w = await seeded();
    const material = await saveMaterial(w, "Pipe", { supplier: "EWING  irrigation" });
    await saveMaterial(w, "Nails", { supplier: "Home Depot" });
    const project = await wonProject(w);
    await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: material });
    const order = await w.pm.mutation(api.crm.purchaseOrders.create, { businessId: w.qft, supplier: "Ewing Irrigation", notes: "", state: "draft", lines: [{ materialId: material, qty: 1 }], now: NOW });
    const elsewhere = await w.base.run((ctx) => ctx.db.insert("purchaseOrders", { businessId: w.other, number: "PO-X", supplier: "Ewing Irrigation", status: "draft", lines: [], notes: "", createdByName: "x", createdAt: 1 }));
    expect(await load(w)).toEqual({ added: 9, kept: 0, linked: 3 });
    const ewing = (await list(w)).rows.find((r) => r.name === "Ewing Irrigation")!.id;
    expect((await materialRows(w, "Pipe"))[0]).toMatchObject({ typed: "", supplier: "Ewing Irrigation", suppliers: [{ supplierId: ewing }] });
    expect((await materialRows(w, "Nails"))[0]).toMatchObject({ typed: "Home Depot", suppliers: [] });
    expect((await w.pm.query(api.crm.takeoff.get, { id: project }))!.lines[0]).toMatchObject({ supplierId: ewing, supplier: "EWING  irrigation" });
    expect(await w.base.run((ctx) => ctx.db.get(order))).toMatchObject({ supplierId: ewing, supplier: "Ewing Irrigation" });
    expect((await w.base.run((ctx) => ctx.db.get(elsewhere)))!.supplierId).toBeUndefined();
    expect((await load(w)).linked).toBe(0);
  });

  it("is for full access only", async () => {
    const w = await seeded();
    await expect(load(w, w.office)).rejects.toThrow();
  });
});

describe("Found in the final review (D-139)", () => {
  it("reprices a takeoff line when someone without price access changes its supplier, and leaves the price when they do not", async () => {
    const { w, southeast, ontario, material, project, lines } = await world4();
    await w.pm.mutation(api.crm.takeoff.addLine, { id: project, materialId: material });
    const id = (await lines())[0].id;
    const blind = await blindPm(w);
    const price = async () => (await lines())[0].unitCostCents;
    const as = (over: Record<string, unknown>) => blind.mutation(api.crm.takeoff.updateLine, lineEdit(id, { unitCostCents: null, ...over }));
    await as({ supplierId: southeast, notes: "same supplier" });
    expect(await price()).toBe(7000);
    await as({ supplierId: ontario, supplier: "Ontario" });
    expect(await price()).toBe(6000);
    await as({ supplierId: southeast });
    expect(await price()).toBe(7000);
    await as({ supplierId: null, supplier: "One-off Yard" });
    expect(await price()).toBe(6000);
  });

  it("says when a choice carries a material's own terms, so a line whose material is gone keeps its price", async () => {
    const { w, material } = await world4();
    const choices = () => w.pm.query(api.crm.suppliers.choices, { businessId: w.qft, materialIds: [material] });
    expect((await choices()).every((c) => c.forMaterial)).toBe(true);
    await w.base.run((ctx) => ctx.db.delete(material));
    expect((await choices()).every((c) => !c.forMaterial)).toBe(true);
  });
});

describe("One supplier, one group (D-139)", () => {
  /** Two takeoff lines for Southeast written under its old name, and one typed with a name added to the list by hand afterwards. */
  async function renamed() {
    const base = await world5();
    const { w, southeast, gravel, lines } = base;
    const second = (await lines()).find((l) => l.materialId === gravel)!;
    await w.pm.mutation(api.crm.takeoff.updateLine, lineEdit(second.id, { supplierId: southeast, supplier: "" }));
    const sand = await saveMaterial(w, "Sand", { supplier: "siteone  riverside" });
    await w.pm.mutation(api.crm.takeoff.addLine, { id: base.project, materialId: sand });
    await w.office.mutation(api.crm.suppliers.save, { id: southeast, businessId: w.qft, name: "Southeast Materials", ...details, now: NOW });
    const siteone = await addSupplier(w, "SiteOne Riverside");
    const boulder2 = await saveMaterial(w, "Edging", { suppliers: [{ supplierId: siteone }] });
    await w.pm.mutation(api.crm.takeoff.addLine, { id: base.project, materialId: boulder2 });
    return { ...base, siteone };
  }

  it("groups the takeoff summary by the supplier, under its current name, while each line keeps what was written", async () => {
    const { w, project } = await renamed();
    const got = (await w.pm.query(api.crm.takeoff.get, { id: project }))!;
    expect(got.summary.suppliers.map((g) => [g.supplier, g.lines.map((l) => l.name).sort()])).toEqual([
      ["SiteOne Riverside", ["Edging", "Sand"]], ["Southeast Materials", ["Boulders", "Gravel"]],
    ]);
    expect(got.lines.map((l) => [l.name, l.supplier, l.supplierGroup]).sort()).toEqual([
      ["Boulders", "Southeast", "Southeast Materials"], ["Edging", "SiteOne Riverside", "SiteOne Riverside"], ["Gravel", "Southeast", "Southeast Materials"], ["Sand", "siteone  riverside", "SiteOne Riverside"],
    ]);
  });

  it("puts a typed name that matches a supplier on that supplier's order", async () => {
    const { make, orders, siteone, southeast } = await renamed();
    expect(await make()).toBe(2);
    expect((await orders()).map((o) => [o.supplier, o.supplierId, o.lines.map((l) => l.name).sort()]).sort()).toEqual([
      ["SiteOne Riverside", siteone, ["Edging", "Sand"]], ["Southeast Materials", southeast, ["Boulders", "Gravel"]],
    ]);
  });

  it("tells an open order which suppliers carry its materials, and a finished one nothing", async () => {
    const { w, southeast, ontario, make, named } = await world5();
    await make();
    expect((await named("Southeast")).carriers).toEqual({ all: [southeast, ontario], listed: [southeast, ontario], first: [southeast, ontario] });
    expect((await named("Home Depot")).carriers).toEqual({ all: [], listed: [], first: [] });
    const draft = await named("Southeast");
    await w.pm.mutation(api.crm.purchaseOrders.setStatus, { id: draft.id, status: "cancelled", now: NOW });
    expect((await named("Southeast")).carriers).toEqual({ all: [], listed: [], first: [] });
  });
});
