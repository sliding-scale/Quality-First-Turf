/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { areaSizes, groundcover, MAX_PHOTOS, OVERVIEW_TITLE, pickQuote, scheduleGroups, sheetPages, withoutPlaced } from "../../convex/crm/lib/sitePlanSheet";
import { catalogue } from "../../convex/shared/catalogue";
import { priceUnit } from "../../convex/shared/priceList";
import { seeded } from "./pipelineSeed";

/* The plan sheet (D-218): which quote gives the schedules, which measured sizes go on the plan, and how quote lines are grouped. */

const line = (over: Partial<Parameters<typeof scheduleGroups>[0][number]> = {}) => ({ name: "X", description: "", quantity: 1, optional: false, selected: true, position: 0, ...over });
const light = catalogue.find((c) => c.service === "Low Voltage Lighting")!;
const rock = catalogue.find((c) => c.service === "Decorative Rock")!;
const planting = catalogue.find((c) => c.service === "Planting")!;

describe("pickQuote", () => {
  it("prefers the newest approved", () => {
    expect(pickQuote([{ status: "Approved", createdAt: 1 }, { status: "Draft", createdAt: 2 }])?.createdAt).toBe(1);
    expect(pickQuote([{ status: "Converted", createdAt: 1 }, { status: "Approved", createdAt: 3 }, { status: "Draft", createdAt: 5 }])?.createdAt).toBe(3);
  });
  it("falls back to the newest open", () => {
    expect(pickQuote([{ status: "Awaiting response", createdAt: 1 }, { status: "Draft", createdAt: 2 }])?.createdAt).toBe(2);
  });
  it("ignores rejected and archived", () => {
    expect(pickQuote([{ status: "Rejected", createdAt: 1 }, { status: "Archived", createdAt: 2 }])).toBeNull();
    expect(pickQuote([])).toBeNull();
  });
});

describe("areaSizes", () => {
  it("reads linked sections only", () => {
    const sections = [
      { planShapeId: "a", size: 692 }, { planShapeId: "b", size: 0 }, { planShapeId: "c", size: null }, { size: 50 },
    ];
    expect(areaSizes([{ sections }, {}])).toEqual({ a: 692 });
  });
});

describe("scheduleGroups", () => {
  it("groups by catalogue service", () => {
    const got = scheduleGroups([line({ catalogueName: light.name, name: "Lights" }), line({ catalogueName: "Nope", name: "Thing", position: 1 })]);
    expect(got).toEqual([
      { service: "Low Voltage Lighting", lines: [{ name: "Lights", description: "", quantity: 1, unit: priceUnit(light) }] },
      { service: "Other items", lines: [{ name: "Thing", description: "", quantity: 1, unit: "" }] },
    ]);
  });
  it("falls back to the line's own name for the catalogue", () => {
    expect(scheduleGroups([line({ name: rock.name })])[0].service).toBe("Decorative Rock");
  });
  it("drops text and unselected optional lines", () => {
    const got = scheduleGroups([
      line({ name: "words", kind: "text" }), line({ name: "off", optional: true, selected: false }), line({ name: "on", optional: true, selected: true }),
    ]);
    expect(got.flatMap((g) => g.lines.map((l) => l.name))).toEqual(["on"]);
  });
  it("orders groups by service, Other items last, lines by position, first description line", () => {
    const got = scheduleGroups([
      line({ name: "z", catalogueName: "Nope", position: 0 }),
      line({ name: "l2", catalogueName: light.name, position: 3 }),
      line({ name: "r", catalogueName: rock.name, position: 1, description: "  Mexican Beach Pebble \nsecond line" }),
      line({ name: "l1", catalogueName: light.name, position: 2 }),
    ]);
    expect(got.map((g) => g.service)).toEqual(["Low Voltage Lighting", "Decorative Rock", "Other items"]);
    expect(got[0].lines.map((l) => l.name)).toEqual(["l1", "l2"]);
    expect(got[1].lines[0].description).toBe("Mexican Beach Pebble");
  });
  it("has no prices", () => {
    expect(JSON.stringify(scheduleGroups([line({ catalogueName: light.name, unitPriceCents: 500 } as never)]))).not.toContain("Cents");
  });
});

describe("sheet pages (D-219)", () => {
  const a = (id: string, service?: string, location?: string) => ({ id, service, location });
  const none = { shrubs: [], trees: [], lights: [], features: [] };

  it("one page when the areas name fewer than two places", () => {
    expect(sheetPages([a("1", "SOD", "Front Yard"), a("2", "SOD", "front yard ")], {})).toEqual([
      { title: OVERVIEW_TITLE, kind: "overview", areaIds: null, itemIds: null, groundcover: [{ service: "Natural Grass", size: 0, unmeasured: 2 }], counts: none },
    ]);
    expect(sheetPages([], {})).toEqual([{ title: OVERVIEW_TITLE, kind: "overview", areaIds: null, itemIds: null, groundcover: [], counts: none }]);
  });

  it("a page per place, in the order first drawn, places matched without case", () => {
    const pages = sheetPages([a("1", "SOD", "Back Yard"), a("2", "Decorative Rock", "Front Yard"), a("3", "SOD", "back yard"), a("4", "SOD")], { 1: 500, 3: 100, 4: 9 });
    expect(pages.map((p) => [p.title, p.areaIds])).toEqual([[OVERVIEW_TITLE, null], ["BACK YARD", ["1", "3"]], ["FRONT YARD", ["2"]]]);
    expect(pages[0].groundcover).toEqual([{ service: "Natural Grass", size: 609, unmeasured: 0 }, { service: "Decorative Rock", size: 0, unmeasured: 1 }]);
    expect(pages[1].groundcover).toEqual([{ service: "Natural Grass", size: 600, unmeasured: 0 }]);
  });

  it("a place typed with extra spaces is the same place (review)", () => {
    const pages = sheetPages([a("1", "SOD", "Front  Yard"), a("2", "SOD", "front yard"), a("3", "SOD", "Back Yard")], {});
    expect(pages.map((p) => [p.title, p.areaIds])).toEqual([[OVERVIEW_TITLE, null], ["FRONT YARD", ["1", "2"]], ["BACK YARD", ["3"]]]);
  });

  it("groundcover leaves out areas with no service and labels Demo", () => {
    expect(groundcover([a("1"), a("2", "Demo")], { 2: 40 })).toEqual([{ service: "Demolition", size: 40, unmeasured: 0 }]);
  });
});

describe("sheet counts", () => {
  type A = Parameters<typeof sheetPages>[3] extends infer R ? NonNullable<R> : never;
  const asset = (kind: string, name = kind): A[string] => ({ name, botanical: "", size: "", kind: kind as never, symbol: "round", color: "green", spread: 3, pending: false });
  const assets: A = { s: asset("shrub"), g: asset("groundcover"), t: asset("tree"), p: asset("palm"), l: asset("path light"), x: asset("transformer"), f: asset("feature") };
  const at = { lat: 33.68, lng: -117.82 };
  const sq = (dx: number) => [{ lat: at.lat - 0.0001, lng: at.lng + dx - 0.0001 }, { lat: at.lat - 0.0001, lng: at.lng + dx + 0.0001 }, { lat: at.lat + 0.0001, lng: at.lng + dx + 0.0001 }, { lat: at.lat + 0.0001, lng: at.lng + dx - 0.0001 }];
  const mk = (id: string, assetId: string, over: object = {}) => ({ id, assetId, at, rotation: 0, ...over });
  const areas = [{ id: "1", service: "SOD", location: "Front Yard", points: sq(0), closed: true }, { id: "2", service: "SOD", location: "Back Yard", points: sq(0.01), closed: true }];

  it("page 1 counts every item by asset", () => {
    const items = [mk("1", "s"), mk("2", "s"), mk("3", "g"), mk("4", "t"), mk("5", "p"), mk("6", "l"), mk("7", "f")];
    const first = sheetPages([], {}, items, assets)[0];
    expect(first.counts).toEqual({ shrubs: [{ assetId: "s", qty: 2 }, { assetId: "g", qty: 1 }], trees: [{ assetId: "t", qty: 1 }, { assetId: "p", qty: 1 }], lights: [{ assetId: "l", qty: 1 }], features: [{ assetId: "f", qty: 1 }] });
    expect(first.itemIds).toBeNull();
  });

  it("a place page counts its own items", () => {
    const items = [mk("1", "s"), mk("2", "t", { at: { lat: at.lat, lng: at.lng + 0.01 } }), mk("3", "s", { at: { lat: at.lat, lng: at.lng + 0.01 } })];
    const pages = sheetPages(areas, {}, items, assets);
    const [, front, back] = pages;
    expect(front.itemIds).toEqual(["1"]);
    expect(front.counts).toEqual({ shrubs: [{ assetId: "s", qty: 1 }], trees: [], lights: [], features: [] });
    expect(back.itemIds).toEqual(["2", "3"]);
    expect(back.counts.trees).toEqual([{ assetId: "t", qty: 1 }]);
    expect(pages[0].counts.shrubs).toEqual([{ assetId: "s", qty: 2 }]);
  });

  it("an item outside areas with a hand-set place counts on that page", () => {
    const far = { lat: at.lat + 0.5, lng: at.lng };
    const pages = sheetPages(areas, {}, [mk("1", "s", { at: far, place: "back  yard" })], assets);
    expect(pages[2].itemIds).toEqual(["1"]);
    expect(pages[1].itemIds).toEqual([]);
  });

  it("lighting page appears only with lights, counting lights only", () => {
    expect(sheetPages([], {}, [mk("1", "s")], assets).map((p) => p.kind)).toEqual(["overview"]);
    const pages = sheetPages([], {}, [mk("1", "s"), mk("2", "l"), mk("3", "l"), mk("4", "x")], assets);
    expect(pages.map((p) => p.kind)).toEqual(["overview", "lighting"]);
    expect(pages[1]).toEqual({
      title: "LOW VOLTAGE LIGHTING", kind: "lighting", areaIds: null, itemIds: null, groundcover: [],
      counts: { shrubs: [], trees: [], lights: [{ assetId: "l", qty: 2 }, { assetId: "x", qty: 1 }], features: [] },
    });
    const withPlaces = sheetPages(areas, {}, [mk("2", "l")], assets);
    expect(withPlaces.map((p) => p.kind)).toEqual(["overview", "place", "place", "lighting"]);
  });

  it("features are counted on page 1 and their place page, never on the lighting page", () => {
    const items = [mk("1", "f"), mk("2", "f", { at: { lat: at.lat, lng: at.lng + 0.01 } }), mk("3", "f"), mk("4", "l")];
    const [first, front, back, lighting] = sheetPages(areas, {}, items, assets);
    expect(first.counts.features).toEqual([{ assetId: "f", qty: 3 }]);
    expect(front.counts.features).toEqual([{ assetId: "f", qty: 2 }]);
    expect(back.counts.features).toEqual([{ assetId: "f", qty: 1 }]);
    expect(lighting.kind).toBe("lighting");
    expect(lighting.counts.features).toEqual([]);
  });

  it("an item whose asset is missing is skipped", () => {
    const pages = sheetPages([], {}, [mk("1", "gone"), mk("2", "s")], assets);
    expect(pages[0].counts.shrubs).toEqual([{ assetId: "s", qty: 1 }]);
  });

  it("an inactive asset still counts", () => {
    // Inactive rows stay in the assets map the sheet is given; counting does not look at them.
    expect(sheetPages([], {}, [mk("1", "s")], { s: { ...asset("shrub"), active: false } as never })[0].counts.shrubs).toEqual([{ assetId: "s", qty: 1 }]);
  });

  it("drops the quote's planting and lighting lines once placed", () => {
    const lines = [line({ name: "Plants", catalogueName: planting.name }), line({ name: "Lights", catalogueName: light.name, position: 1 }), line({ name: "Rock", catalogueName: rock.name, position: 2 })];
    const names = (placed: Parameters<typeof withoutPlaced>[1]) => scheduleGroups(withoutPlaced(lines, placed)).flatMap((g) => g.lines.map((l) => l.name));
    expect(names({ plants: false, lights: false }).sort()).toEqual(["Lights", "Plants", "Rock"]);
    expect(names({ plants: true, lights: false }).sort()).toEqual(["Lights", "Rock"]);
    expect(names({ plants: false, lights: true }).sort()).toEqual(["Plants", "Rock"]);
    expect(names({ plants: true, lights: true })).toEqual(["Rock"]);
  });
});

describe("sheet data", () => {
  const NOW = 1_700_000_000_000;
  const P = { lat: 33.68, lng: -117.82 };
  const sq = [P, { lat: P.lat, lng: P.lng + 0.0001 }, { lat: P.lat + 0.0001, lng: P.lng + 0.0001 }];

  async function world(opts: { plan?: boolean; items?: boolean } = {}) {
    const w = await seeded();
    const id = w.project;
    const ids = await w.base.run(async (ctx) => {
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      if (opts.plan !== false) {
        await ctx.db.insert("sitePlans", {
          businessId: w.qft, opportunityId: id, address: "12 Orange St", center: P, zoom: 20, locatedBy: "manual",
          shapes: [{ id: "a1", kind: "area", service: "Artificial Grass", location: "Front Yard", points: sq, closed: true }], updatedAt: 1, updatedBy: by,
        });
      }
      const mk = (name: string, kind: "shrub" | "path light", photo?: Id<"_storage">) => ctx.db.insert("sitePlanAssets", {
        businessId: w.qft, name, size: "", kind, symbol: kind === "shrub" ? "round" : "pathLight", color: "green", spread: 3, active: false, position: 0, updatedAt: 1, updatedByName: "x", ...(photo ? { photoId: photo } : {}),
      });
      const photo = await ctx.storage.store(new Blob([new Uint8Array(10)], { type: "image/png" }));
      const shrub = await mk("Dwarf Olive", "shrub", photo);
      const lamp = await mk("Path light", "path light");
      if (opts.items) {
        const plan = (await ctx.db.query("sitePlans").first())!;
        await ctx.db.patch(plan._id, { items: [{ id: "i1", assetId: shrub, at: P, rotation: 0 }, { id: "i2", assetId: shrub, at: P, rotation: 0 }, { id: "i3", assetId: lamp, at: P, rotation: 0 }] });
      }
      return { by, shrub, lamp };
    });
    const get = () => w.sales.query(api.crm.sitePlan.get, { id });
    const sheet = (who = w.sales) => who.query(api.crm.sitePlan.sheet, { id });
    const designs = () => w.sales.query(api.crm.sitePlan.designs, { id });
    const customer = (token: string) => w.base.query(api.crm.clientSitePlan.get, { token });
    const share = (who = w.sales) => who.mutation(api.crm.sitePlan.shareLink, { id });
    const visit = (size: number, label = "Front Yard", start = NOW) => w.base.run(async (ctx) => {
      const eventId = await ctx.db.insert("calendarEvents", {
        businessId: w.qft, type: "consultation", title: "Consultation", opportunityId: id, clientId: w.clientId, start, end: start + 3_600_000, anytime: false,
        assigneeIds: [], status: "completed", notes: "", repeat: "none", createdBy: ids.by, createdAt: NOW, updatedAt: NOW,
      });
      await ctx.db.insert("visitSheets", {
        businessId: w.qft, opportunityId: id, eventId, completedAt: NOW, approvedAt: NOW, updatedAt: NOW, updatedByName: "x",
        areas: [{ id: "L1", label, service: "Artificial Grass", installType: "", length: null, width: null, quantity: size, notes: "", photoIds: [],
          sections: [{ id: "a1", name: "", length: null, width: null, size, photoIds: [], planShapeId: "a1" }] }],
      });
      return eventId;
    });
    const quoteLine = (quoteId: Id<"quotes">, position: number, name: string, catalogueName: string) => w.base.run((ctx) => ctx.db.insert("quoteLineItems", {
      quoteId, position, name, description: "", quantity: 3, unitPriceCents: 100, optional: false, selected: true, catalogueName, imagePath: `/images/${name}.webp`,
    }));
    const quote = (number: number, status: "Approved" | "Draft" | "Rejected", createdAt: number, lineName: string, visitEventId?: Id<"calendarEvents">) => w.base.run(async (ctx) => {
      const q = await ctx.db.insert("quotes", {
        businessId: w.qft, clientId: w.clientId, opportunityId: id, number, title: "Q", status, salesperson: "Sam Sales", createdAt,
        introHeading: "", introText: "", clientMessage: "", contract: "", depositPercent: 0, totalCents: 0, searchText: "Q", ...(visitEventId ? { visitEventId } : {}),
      });
      await ctx.db.insert("quoteLineItems", { quoteId: q, position: 0, name: lineName, description: "", quantity: 12, unitPriceCents: 20000, optional: false, selected: true, catalogueName: light.name });
      return q;
    });
    const store = (type: string) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(100)], { type })));
    return { ...w, ids, quoteLine, id, get, sheet, designs, customer, share, visit, quote, store };
  }

  it("sheet without visit or quote", async () => {
    const w = await world();
    const sheet = await w.sheet();
    expect(sheet!.sizes).toEqual({});
    expect(sheet!.schedule).toEqual([]);
    expect(sheet!.quote).toBeNull();
    expect(sheet!.address).toBe("12 Orange St");
  });

  it("sizes come from the quote's visit", async () => {
    const w = await world();
    const ev = await w.visit(692);
    await w.quote(1142, "Approved", NOW, "Path lights", ev);
    expect((await w.sheet())!.sizes).toEqual({ a1: 692 });
  });

  it("pages and photos come with the sheet", async () => {
    const w = await world();
    const q = await w.quote(1142, "Approved", NOW, "Path lights");
    await w.base.run(async (ctx) => {
      for (let i = 1; i <= MAX_PHOTOS + 2; i++) {
        await ctx.db.insert("quoteLineItems", { quoteId: q, position: i, name: i === 2 ? "Path lights" : `Turf ${i}`, description: "", quantity: 1, unitPriceCents: 1, optional: false, selected: true, imagePath: `/images/products/${i}.webp` });
      }
      await ctx.db.insert("quoteLineItems", { quoteId: q, position: 50, name: "Skipped", description: "", quantity: 1, unitPriceCents: 1, optional: true, selected: false, imagePath: "/x.webp" });
    });
    const sheet = (await w.sheet())!;
    expect(sheet.pages[0]).toEqual({ title: OVERVIEW_TITLE, kind: "overview", areaIds: null, itemIds: null, groundcover: [{ service: "Artificial Grass", size: 0, unmeasured: 1 }], counts: { shrubs: [], trees: [], lights: [], features: [] } });
    // The plan's one area has its own page (D-233).
    expect(sheet.pages.slice(1).map((p) => [p.kind, p.areaIds])).toEqual([["area", ["a1"]]]);
    // A line without a picture gives none; the first six pictured lines are kept, the unselected optional one is not.
    expect(sheet.photos.map((p) => p.name)).toEqual(["Turf 1", "Path lights", "Turf 3", "Turf 4", "Turf 5", "Turf 6"]);
    expect(sheet.photos[0].url).toBe("/images/products/1.webp");
  });

  it("schedule from the approved quote", async () => {
    const w = await world();
    await w.quote(1142, "Approved", NOW, "Path lights");
    await w.quote(1150, "Draft", NOW + 10, "Bullet lights");
    const sheet = (await w.sheet())!;
    expect(sheet.quote).toEqual({ number: 1142, date: NOW });
    expect(sheet.schedule.flatMap((g) => g.lines.map((l) => l.name))).toEqual(["Path lights"]);
  });

  it("shareLink is stable and needs a plan", async () => {
    const w = await world();
    const t = await w.share();
    expect(t).toHaveLength(64);
    expect(await w.share()).toBe(t);
    await expect(w.share(w.installer)).rejects.toThrow();
    const bare = await world({ plan: false });
    await expect(bare.share()).rejects.toThrow("Draw the site plan first.");
  });

  it("unknown token returns null", async () => {
    const w = await world();
    expect(await w.base.query(api.crm.clientSitePlan.get, { token: "nope" })).toBeNull();
    expect(await w.base.query(api.crm.clientSitePlan.get, { token: "x".repeat(64) })).toBeNull();
  });

  it("customer link shows the sheet", async () => {
    const w = await world();
    await w.quote(1142, "Approved", NOW, "Path lights");
    const token = await w.share();
    const page = (await w.base.query(api.crm.clientSitePlan.get, { token }))!;
    expect(page.sheet).toEqual(await w.sheet());
  });

  it("customer link leaves out quantities the quote hides (review)", async () => {
    const w = await world();
    const q = await w.quote(1142, "Approved", NOW, "Path lights");
    await w.base.run((ctx) => ctx.db.patch(q, { clientView: { quantities: false, unitPrices: false, lineTotals: false, totals: true } }));
    const token = await w.share();
    const page = (await w.base.query(api.crm.clientSitePlan.get, { token }))!;
    expect(page.sheet.schedule[0].lines[0].quantity).toBeNull();
    expect((await w.sheet())!.schedule[0].lines[0].quantity).toBe(12);
  });

  it("customer link never shows a draft quote (review)", async () => {
    const w = await world();
    await w.quote(1150, "Draft", NOW, "Bullet lights");
    const token = await w.share();
    const page = (await w.base.query(api.crm.clientSitePlan.get, { token }))!;
    expect(page.sheet.quote).toBeNull();
    expect(page.sheet.schedule).toEqual([]);
    expect((await w.sheet())!.quote?.number).toBe(1150);
  });

  it("splitting a project does not copy the customer's link (review)", async () => {
    const w = await world();
    await w.quote(1142, "Approved", NOW, "Path lights");
    await w.quote(1143, "Approved", NOW + 5, "Bullet lights");
    const token = await w.share();
    const { slug, code } = await w.base.run(async (ctx) => {
      if (!(await ctx.db.query("users").collect()).some((u) => u.email === "admin@qualityfirstturf.com")) {
        const { _id, _creationTime, ...u } = (await ctx.db.query("users").first())!;
        await ctx.db.insert("users", { ...u, email: "admin@qualityfirstturf.com" });
      }
      return { slug: (await ctx.db.get(w.qft))!.slug, code: (await ctx.db.get(w.id))!.code };
    });
    await w.base.mutation(internal.crm.activeImport.splitQuote, { businessSlug: slug, projectCode: code, quoteNumber: 1143, title: "Split off", invoiceNumbers: [], fileNames: [] });
    const holders = await w.base.run(async (ctx) => (await ctx.db.query("sitePlans").collect()).filter((p) => p.shareToken === token).map((p) => p.opportunityId));
    expect(holders).toEqual([w.id]);
  });

  it("an area's label and its size come from the same visit (review)", async () => {
    const w = await world();
    const older = await w.visit(692, "Front Yard", NOW);
    await w.visit(10, "Back Yard", NOW + 86_400_000);
    await w.quote(1142, "Approved", NOW, "Path lights", older);
    const sheet = (await w.sheet())!;
    expect(sheet.sizes).toEqual({ a1: 692 });
    expect(sheet.plan.labels.a1).toMatch(/Front Yard/);
  });

  it("an area on no worksheet of the quoted visit takes its letter from the visit being worked on, as the Site plan tab shows it (D-233 check)", async () => {
    const w = await world();
    const quoted = await w.visit(692, "Front Yard", NOW);
    await w.quote(1142, "Approved", NOW, "Path lights", quoted);
    await w.base.run(async (ctx) => {
      const plan = (await ctx.db.query("sitePlans").first())!;
      await ctx.db.patch(plan._id, { shapes: [...plan.shapes, { id: "a2", kind: "area", service: "Artificial Grass", location: "Front Yard", points: sq, closed: true }] });
      const by = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!._id;
      const eventId = await ctx.db.insert("calendarEvents", {
        businessId: w.qft, type: "visit", title: "Follow-up visit 1", opportunityId: w.id, clientId: w.clientId, start: NOW + 86_400_000, end: NOW + 90_000_000, anytime: false,
        assigneeIds: [], status: "upcoming", notes: "", repeat: "none", createdBy: by, createdAt: NOW, updatedAt: NOW,
      } as never);
      const sec = (id: string, planShapeId?: string) => ({ id, name: "", length: null, width: null, size: null, photoIds: [], ...(planShapeId ? { planShapeId } : {}) });
      await ctx.db.insert("visitSheets", {
        businessId: w.qft, opportunityId: w.id, eventId, updatedAt: NOW, updatedByName: "x",
        areas: [{ id: "L1", label: "Front Yard", service: "Artificial Grass", installType: "", length: null, width: null, quantity: null, notes: "", photoIds: [],
          sections: [sec("a1", "a1"), sec("x"), sec("a2", "a2")] }],
      });
    });
    const sheet = (await w.sheet())!;
    // a1 keeps the quoted visit's letter and size; a2, on the follow-up's worksheet only, is C there, so C on the sheet too.
    expect(sheet.sizes).toEqual({ a1: 692 });
    expect(sheet.plan.letters).toMatchObject({ a1: "A", a2: "C" });
    expect(sheet.plan.labels.a2).toMatch(/Front Yard C/);
    expect(sheet.pages.find((p) => p.area?.id === "a2")!.area!.letter).toBe("C");
  });

  it("staff without quote access see the plan but not the quote's lines (review)", async () => {
    const w = await world();
    await w.quote(1142, "Approved", NOW, "Path lights");
    await w.base.run(async (ctx) => {
      const sam = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!;
      await ctx.db.patch(sam._id, { permissions: { quotes: "none" } });
    });
    const sheet = (await w.sheet())!;
    expect(sheet.schedule).toEqual([]);
    expect(sheet.photos).toEqual([]);
    expect(sheet.quote).toBeNull();
    expect(sheet.plan.shapes).toHaveLength(1);
  });

  it("the plan query no longer carries the sheet; it has its own (review)", async () => {
    const w = await world();
    const got = (await w.get())!;
    expect("sheet" in got).toBe(false);
    expect("designs" in got).toBe(false);
    expect((await w.sheet())!.address).toBe("12 Orange St");
    expect(await w.designs()).toEqual([]);
  });

  it("a reset link stops working and a new one is made (review)", async () => {
    const w = await world();
    const first = await w.share();
    await w.sales.mutation(api.crm.sitePlan.resetLink, { id: w.id });
    expect(await w.customer(first)).toBeNull();
    expect((await w.get())!.shareToken).toBeNull();
    const second = await w.share();
    expect(second).not.toBe(first);
    expect(await w.customer(second)).not.toBeNull();
  });

  it("a lost project's link shows nothing (review)", async () => {
    const w = await world();
    const token = await w.share();
    await w.base.run((ctx) => ctx.db.patch(w.id, { outcome: "lost" }));
    expect(await w.customer(token)).toBeNull();
  });

  it("the public page carries no staff names on final designs (review)", async () => {
    const w = await world();
    const storageId = await w.store("application/pdf");
    await w.sales.mutation(api.crm.opportunityPage.addFile, { id: w.id, storageId, name: "Final.pdf", kind: "plan", design: true, now: NOW });
    const page = (await w.customer(await w.share()))!;
    expect(Object.keys(page.designs[0]).sort()).toEqual(["contentType", "id", "name", "url"]);
    expect((await w.designs())[0].by).toBe("Sam Sales");
  });

  it("a final design is found however many other files the project has (review)", async () => {
    const w = await world();
    const storageId = await w.store("application/pdf");
    await w.sales.mutation(api.crm.opportunityPage.addFile, { id: w.id, storageId, name: "Final.pdf", kind: "plan", design: true, now: NOW });
    await w.base.run(async (ctx) => {
      for (let i = 0; i < 205; i++) {
        await ctx.db.insert("opportunityFiles", { businessId: w.qft, opportunityId: w.id, storageId, name: `p${i}.jpg`, contentType: "image/jpeg", size: 1, kind: "photo", uploadedByName: "x", createdAt: NOW + i });
      }
    });
    expect((await w.designs()).map((d) => d.name)).toEqual(["Final.pdf"]);
  });

  it("only design files are public", async () => {
    const w = await world();
    const token = await w.share();
    const design = await w.sales.mutation(api.crm.opportunityPage.addFile, { id: w.id, storageId: await w.store("application/pdf"), name: "Final.pdf", kind: "other", now: 5, design: true });
    await w.sales.mutation(api.crm.opportunityPage.addFile, { id: w.id, storageId: await w.store("application/pdf"), name: "Internal.pdf", kind: "plan", now: 6 });
    const page = (await w.base.query(api.crm.clientSitePlan.get, { token }))!;
    expect(page.designs.map((d) => d.name)).toEqual(["Final.pdf"]);
    expect((await w.base.run((ctx) => ctx.db.get(design)))!.kind).toBe("plan");
    await w.sales.mutation(api.crm.opportunityPage.removeFile, { fileId: design });
    expect((await w.base.query(api.crm.clientSitePlan.get, { token }))!.designs).toEqual([]);
  });

  it("no prices", async () => {
    const w = await world();
    await w.quote(1142, "Approved", NOW, "Path lights");
    const token = await w.share();
    expect(JSON.stringify(await w.base.query(api.crm.clientSitePlan.get, { token }))).not.toContain("Cents");
  });

  it("work package carries the sheet", async () => {
    const w = await world();
    await w.quote(1142, "Approved", NOW, "Path lights");
    await w.sales.mutation(api.crm.opportunityPage.addFile, { id: w.id, storageId: await w.store("application/pdf"), name: "Final.pdf", kind: "plan", now: 5, design: true });
    const token = "w".repeat(64);
    await w.base.run(async (ctx) => {
      await ctx.db.insert("workPackages", {
        businessId: w.qft, opportunityId: w.id, scope: "", scheduleNotes: "", siteAccess: "", customerAvailability: "", installerNotes: "", budgetLines: [], fileIds: [],
        includeMaterials: false, updatedAt: NOW, updatedByName: "x", shareToken: token,
      });
    });
    const wp = (await w.base.query(api.crm.clientWorkPackage.get, { token }))!;
    const page = (await w.base.query(api.crm.clientSitePlan.get, { token: await w.share() }))!;
    expect(wp.sitePlan!.schedule).toEqual(page.sheet.schedule);
    expect(wp.designs.map((d) => d.name)).toEqual(["Final.pdf"]);
  });

  it("quote Planting lines drop once a plant is placed, other services stay; lights likewise", async () => {
    const w = await world({ items: true });
    const q = await w.quote(1142, "Approved", NOW, "Path lights");
    await w.quoteLine(q, 1, "Shrubs", planting.name);
    await w.quoteLine(q, 2, "Rock", rock.name);
    const got = (await w.sheet())!;
    // The helper's own line is a lighting line (catalogueName light.name); a light is placed too, so it drops as well.
    expect(got.schedule.flatMap((g) => g.lines.map((l) => l.name))).toEqual(["Rock"]);
    const noLight = await world();
    const q2 = await noLight.quote(1142, "Approved", NOW, "Path lights");
    await noLight.quoteLine(q2, 1, "Shrubs", planting.name);
    expect((await noLight.sheet())!.schedule.flatMap((g) => g.lines.map((l) => l.name)).sort()).toEqual(["Path lights", "Shrubs"]);
  });

  it("sheet carries items, used assets only, and counts on the lighting page", async () => {
    const w = await world({ items: true });
    const extra = await w.base.run((ctx) => ctx.db.insert("sitePlanAssets", { businessId: w.qft, name: "Unused", size: "", kind: "tree", symbol: "canopy", color: "green", spread: 8, active: true, position: 1, updatedAt: 1, updatedByName: "x" }));
    const sheet = (await w.sheet())!;
    expect(sheet.plan.items.map((i) => i.id)).toEqual(["i1", "i2", "i3"]);
    expect(Object.keys(sheet.assets).sort()).toEqual([w.ids.shrub, w.ids.lamp].sort());
    expect(sheet.assets[extra]).toBeUndefined();
    expect(sheet.assets[w.ids.shrub]).toMatchObject({ name: "Dwarf Olive", kind: "shrub", pending: false });
    expect(sheet.pages.map((p) => p.kind)).toEqual(["overview", "lighting", "area"]);
    expect(sheet.pages[0].counts).toEqual({ shrubs: [{ assetId: w.ids.shrub, qty: 2 }], trees: [], lights: [{ assetId: w.ids.lamp, qty: 1 }], features: [] });
  });

  it("an item whose asset was removed is left out of the sheet", async () => {
    const w = await world({ items: true });
    await w.base.run((ctx) => ctx.db.delete(w.ids.lamp));
    const sheet = (await w.sheet())!;
    expect(sheet.pages.map((p) => p.kind)).toEqual(["overview", "area"]);
    expect(sheet.pages[0].counts.lights).toEqual([]);
  });

  it("item photos come before quote photos", async () => {
    const w = await world({ items: true });
    const q = await w.quote(1142, "Approved", NOW, "Path lights");
    await w.quoteLine(q, 1, "Rock", rock.name);
    const photos = (await w.sheet())!.photos;
    expect(photos.map((p) => p.name)).toEqual(["Dwarf Olive", "Rock"]);
  });

  it("page-1 photos leave out quote lines the plan already shows", async () => {
    const w = await world({ items: true });
    const q = await w.quote(1142, "Approved", NOW, "Path lights");
    // A placed plant drops the quote's Planting lines from the schedule, so their pictures go too.
    await w.quoteLine(q, 1, "Shrubs", planting.name);
    await w.quoteLine(q, 2, "Rock", rock.name);
    const photos = (await w.sheet())!.photos;
    expect(photos.map((p) => p.name)).toEqual(["Dwarf Olive", "Rock"]);
  });

  it("an item whose asset was removed is read once however many copies the plan has", async () => {
    const w = await world({ items: true });
    await w.base.run(async (ctx) => {
      const plan = (await ctx.db.query("sitePlans").first())!;
      const items = Array.from({ length: 50 }, (_, i) => ({ id: `g${i}`, assetId: w.ids.lamp, at: P, rotation: 0 }));
      await ctx.db.patch(plan._id, { items: [...(plan.items ?? []), ...items] });
      await ctx.db.delete(w.ids.lamp);
    });
    const sheet = (await w.sheet())!;
    expect(Object.keys(sheet.assets)).toEqual([w.ids.shrub]);
    expect(sheet.pages[0].counts.lights).toEqual([]);
  });

  it("customer page shows counts even when the quote hides quantities", async () => {
    const w = await world({ items: true });
    const q = await w.quote(1142, "Approved", NOW, "Path lights");
    await w.base.run((ctx) => ctx.db.patch(q, { clientView: { quantities: false, unitPrices: false, lineTotals: false, totals: true } }));
    const page = (await w.customer(await w.share()))!;
    expect(page.sheet.pages[0].counts.shrubs).toEqual([{ assetId: w.ids.shrub, qty: 2 }]);
  });
});
