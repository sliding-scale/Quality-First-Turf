/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { visitTimeState } from "../../convex/crm/lib/visitTime";
import { seeded } from "./pipelineSeed";

/* A visit's date and time (user, 2026-11-30): locked once it is done; once its time has passed it is moved only after saying it did not happen. */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The tests' "now", and a time three days after it. */
const NOW = 1_900_000_000_000;
const AT = NOW + 3 * DAY;

type W = Awaited<ReturnType<typeof seeded>>;
const book = (w: W, over: Record<string, unknown> = {}) =>
  w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type: "consultation", title: "Consultation", start: AT, end: AT + HOUR, assigneeIds: [], opportunityId: w.project, now: NOW, ...over });
const move = (w: W, id: Id<"calendarEvents">, by: number, over: Record<string, unknown> = {}) =>
  w.sales.mutation(api.crm.schedule.update, { id, start: AT + by, end: AT + by + HOUR, now: NOW, ...over });
const get = (w: W, id: Id<"calendarEvents">) => w.base.run((ctx) => ctx.db.get(id));
/** Only the assigned salesperson fills in a visit (D-165), so Sam is made the project's. */
const assign = (w: W) => w.base.run(async (ctx) => {
  const sam = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!;
  await ctx.db.patch(w.project, { salespersonId: sam._id });
});
const complete = async (w: W, id: Id<"calendarEvents">) => {
  await assign(w);
  await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: id, areas: [], now: NOW });
};

describe("which visits may be moved", () => {
  const v = { status: "upcoming" as const, start: AT, end: AT + HOUR, anytime: false };
  it("is free before its time, passed after it, and done once completed", () => {
    expect(visitTimeState(v, NOW)).toBe("free");
    expect(visitTimeState(v, AT + 2 * HOUR)).toBe("passed");
    expect(visitTimeState({ ...v, status: "completed" }, NOW)).toBe("done");
    expect(visitTimeState({ ...v, status: "lost" }, AT + 2 * HOUR)).toBe("free");
  });
  it("gives an Anytime visit its whole day, and leaves a visit recorded as done offline movable", () => {
    expect(visitTimeState({ ...v, anytime: true, end: AT }, AT + HOUR)).toBe("free");
    expect(visitTimeState({ ...v, anytime: true, end: AT }, AT + 2 * DAY)).toBe("passed");
    expect(visitTimeState({ ...v, status: "completed", offline: true }, NOW)).toBe("free");
  });
});

describe("rescheduling", () => {
  it("moves a visit that has not happened, and writes the old and new times in the project's activity", async () => {
    const w = await seeded();
    const id = await book(w);
    await move(w, id, DAY);
    expect((await get(w, id))!.start).toBe(AT + DAY);
    const entry = (await w.sales.query(api.crm.opportunityPage.activity, { id: w.project })).find((a) => a.title === "Visit rescheduled")!;
    expect(entry.detail).toMatch(/Consultation: from .+ to .+/);
    expect(entry.who).toBe("Sam Sales");
  });

  it("locks the date and time of a completed visit, however it is changed", async () => {
    const w = await seeded();
    const id = await book(w);
    await complete(w, id);
    await expect(move(w, id, DAY)).rejects.toThrow(/done/);
    await expect(move(w, id, DAY, { missed: true })).rejects.toThrow(/done/);
    await expect(w.sales.mutation(api.crm.schedule.update, { id, end: AT + 2 * HOUR, now: NOW })).rejects.toThrow(/done/);
    await expect(w.sales.mutation(api.crm.schedule.bulkReschedule, { businessId: w.qft, ids: [id], shiftMs: DAY, now: NOW })).rejects.toThrow(/done/);
    expect((await get(w, id))!.start).toBe(AT);
    // Its other details can still be changed.
    await w.sales.mutation(api.crm.schedule.update, { id, notes: "gate code", start: AT, end: AT + HOUR, now: NOW });
    expect((await get(w, id))!.notes).toBe("gate code");
  });

  it("moves a visit whose time has passed only once it is said not to have happened", async () => {
    const w = await seeded();
    const id = await book(w);
    const later = AT + DAY;
    await expect(move(w, id, 5 * DAY, { now: later })).rejects.toThrow(/time has passed/);
    await expect(w.sales.mutation(api.crm.schedule.bulkReschedule, { businessId: w.qft, ids: [id], shiftMs: DAY, now: later })).rejects.toThrow(/time has passed/);
    await move(w, id, 5 * DAY, { now: later, missed: true });
    expect((await get(w, id))!.start).toBe(AT + 5 * DAY);
  });

  it("leaves ordinary events free to move", async () => {
    const w = await seeded();
    const id = await book(w, { type: "event", opportunityId: undefined });
    await w.sales.mutation(api.crm.schedule.setStatus, { id, status: "completed" });
    await move(w, id, DAY);
    expect((await get(w, id))!.start).toBe(AT + DAY);
  });

  it("reopens a completed visit only when asked to, and then it can be moved", async () => {
    const w = await seeded();
    const id = await book(w);
    await assign(w);
    await w.sales.mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId: id, areas: [], complete: true, now: NOW });
    await expect(w.sales.mutation(api.crm.schedule.setStatus, { id, status: "upcoming" })).rejects.toThrow(/Reopen/);
    await w.sales.mutation(api.crm.schedule.setStatus, { id, status: "upcoming", reopen: true });
    const visit = (await w.sales.query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits[0];
    expect(visit).toMatchObject({ status: "upcoming", completedAt: null });
    await move(w, id, DAY);
    expect((await w.sales.query(api.crm.opportunityPage.activity, { id: w.project })).some((a) => a.title === "Visit reopened")).toBe(true);
  });

  it("is not moved by the sales form once done", async () => {
    const w = await seeded();
    const formId = await w.base.run(async (ctx) => {
      const id = await ctx.db.insert("projects", {
        status: "discovery saved", firstName: "F", lastName: "C", phone: "", email: "", street1: "1 St", street2: "", city: "T", state: "CA", zip: "92592",
        services: [], products: [], addOns: [], answers: [], notes: "", measurements: [], jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null, shortCode: "FRM2",
      });
      await ctx.db.patch(w.project, { sourceProjectId: id });
      return id;
    });
    const send = (date: string, existingId?: string) => w.base.mutation(internal.crm.formsConsultation.book, {
      formsProjectId: formId, email: "sales-1@example.com", name: "Sam Sales", date, time: "09:30", minutes: 60, instructions: "", visit: 0, ...(existingId ? { existingId } : {}),
    });
    const id = (await send("2030-06-04"))!;
    await complete(w, id);
    await expect(send("2030-06-10", id)).rejects.toThrow(/done/);
    // Saved again with the same time, it stays completed.
    await send("2030-06-04", id);
    expect((await get(w, id))!.status).toBe("completed");
  });
});

describe("the sales form asks before moving a visit whose time has passed", () => {
  async function sales() {
    const w = await seeded();
    const formId = await w.base.run(async (ctx) => {
      const id = await ctx.db.insert("projects", {
        status: "discovery saved", firstName: "F", lastName: "C", phone: "", email: "", street1: "1 St", street2: "", city: "T", state: "CA", zip: "92592",
        services: [], products: [], addOns: [], answers: [], notes: "", measurements: [], jobberClientId: null, jobberQuoteId: null, missingMapping: null, integrationError: null, shortCode: "FRM3",
      });
      await ctx.db.patch(w.project, { sourceProjectId: id });
      return id;
    });
    const send = (date: string, over: { existingId?: string; missed?: boolean } = {}) => w.base.mutation(internal.crm.formsConsultation.book, {
      formsProjectId: formId, email: "sales-1@example.com", name: "Sam Sales", date, time: "09:30", minutes: 60, instructions: "", visit: 0, ...over,
    });
    const state = (id: string, now: number) => w.base.query(internal.crm.formsConsultation.timeState, { existingId: id, now });
    return { ...w, send, state };
  }
  const BEFORE = Date.UTC(2026, 0, 1);

  it("says where the booking stands", async () => {
    const w = await sales();
    const id = (await w.send("2026-06-04"))!;
    expect(await w.state(id, BEFORE)).toBe("free");
    expect(await w.state(id, Date.UTC(2026, 5, 10))).toBe("passed");
    await complete(w, id);
    expect(await w.state(id, BEFORE)).toBe("done");
    expect(await w.state("app-123", BEFORE)).toBe("free");
  });

  it("refuses to move it until told it did not happen, and leaves the older app working", async () => {
    const w = await sales();
    // 2020: its time has passed whenever the test runs.
    const id = (await w.send("2020-06-04"))!;
    await expect(w.send("2030-06-10", { existingId: id, missed: false })).rejects.toThrow(/time has passed/);
    await w.send("2030-06-10", { existingId: id, missed: true });
    const old = (await w.send("2020-06-04", { existingId: id, missed: true }))!;
    // A form that does not send the answer yet (the one live today) is not stopped.
    await w.send("2030-06-12", { existingId: old });
  });

  it("marks it complete when told it happened, which locks it and is written in Activity", async () => {
    const w = await sales();
    const id = (await w.send("2020-06-04"))!;
    await w.base.mutation(internal.crm.formsConsultation.complete, { existingId: id, email: "sales-1@example.com" });
    expect((await get(w, id))!.status).toBe("completed");
    await expect(w.send("2030-06-10", { existingId: id, missed: false })).rejects.toThrow(/done/);
    expect((await w.sales.query(api.crm.opportunityPage.activity, { id: w.project })).some((a) => a.title === "Visit completed")).toBe(true);
  });
});

