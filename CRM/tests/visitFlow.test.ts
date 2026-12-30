/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seeded } from "./pipelineSeed";

/* A visit's life (D-165): the assigned salesperson saves and completes it, saves again while it waits, the office approves it, and then it is
   locked for everyone. Every save is kept. */

const NOW = 1_900_000_000_000;
type W = Awaited<ReturnType<typeof seeded>>;
type Who = "sales" | "office" | "admin";
const area = (label: string) => ({ id: "a1", label, service: "", installType: "", length: 10, width: 10, quantity: null, notes: "", photoIds: [] as Id<"_storage">[] });

async function world() {
  const w = await seeded();
  const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
  const book = (type: "consultation" | "visit" = "consultation", start = NOW) =>
    w.sales.mutation(api.crm.schedule.book, { businessId: w.qft, type, title: type, start, end: start + 3_600_000, assigneeIds: [sam], opportunityId: w.project, now: 1 });
  const event = await book();
  return { ...w, sam, event, book };
}
const save = (w: W, who: Who, eventId: Id<"calendarEvents">, label: string, approve = false, now = NOW) =>
  w[who].mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId, areas: [area(label)], approve, now });
const visits = async (w: W, who: Who) => (await w[who].query(api.crm.opportunityVisit.tab, { id: w.project }))!.visits;
const move = (w: W, who: Who, to = "Quote Draft & Site Plan / Design") => w[who].mutation(api.crm.pipeline.moveStage, { id: w.project, to, now: NOW });

describe("before the visit is completed", () => {
  it("is filled in by the assigned salesperson only, and their first save completes it", async () => {
    const w = await world();
    expect((await visits(w, "sales"))[0]).toMatchObject({ canSave: true, canApprove: false, completedAt: null });
    for (const who of ["office", "admin"] as const) {
      expect((await visits(w, who))[0]).toMatchObject({ canSave: false, canApprove: false });
      await expect(save(w, who, w.event, "Back yard")).rejects.toThrow(/assigned salesperson/);
      await expect(save(w, who, w.event, "Back yard", true)).rejects.toThrow(/complete this visit/);
    }
    await save(w, "sales", w.event, "Back yard");
    const [v] = await visits(w, "office");
    expect(v).toMatchObject({ completedAt: NOW, completedByName: "Sam Sales", status: "completed", canSave: true, canApprove: true, saveCount: 1 });
  });

  it("tells the office, once, that it is waiting for approval", async () => {
    const w = await world();
    await save(w, "sales", w.event, "Back yard");
    await save(w, "sales", w.event, "Back yard again", false, NOW + 1);
    const mine = await w.office.query(api.crm.mentions.mine, {});
    const ready = mine.items.filter((m) => m.kind === "visit");
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({ byName: "Sam Sales", href: `/opportunities/${w.project}?tab=visit` });
    expect(ready[0].excerpt).toMatch(/waiting for approval/);
    expect((await w.sales.query(api.crm.mentions.mine, {})).items.filter((m) => m.kind === "visit")).toHaveLength(0);
  });

  it("keeps every save, newest first, as it was then", async () => {
    const w = await world();
    await save(w, "sales", w.event, "First");
    await save(w, "office", w.event, "Second", false, NOW + 1);
    const saves = await w.sales.query(api.crm.opportunityVisit.saves, { id: w.project, eventId: w.event });
    expect(saves.map((s) => [s.what, s.savedByName, s.areas[0].label])).toEqual([["saved", "Olga Office", "Second"], ["completed", "Sam Sales", "First"]]);
  });
});

describe("after the office approves", () => {
  async function approved() {
    const w = await world();
    await save(w, "sales", w.event, "Back yard");
    await save(w, "office", w.event, "Back yard", true, NOW + 1);
    return w;
  }

  it("locks the visit for everyone: worksheet, name, time, status and deleting", async () => {
    const w = await approved();
    for (const who of ["sales", "office", "admin"] as const) {
      expect((await visits(w, who))[0]).toMatchObject({ canSave: false, canApprove: false, approvedByName: "Olga Office" });
      await expect(save(w, who, w.event, "Changed")).rejects.toThrow(/locked/);
      await expect(w[who].mutation(api.crm.opportunityVisit.rename, { id: w.project, eventId: w.event, name: "Other" })).rejects.toThrow(/locked/);
    }
    await expect(w.admin.mutation(api.crm.schedule.update, { id: w.event, notes: "x", now: NOW })).rejects.toThrow(/locked/);
    await expect(w.admin.mutation(api.crm.schedule.setStatus, { id: w.event, status: "upcoming", reopen: true })).rejects.toThrow(/locked/);
    await expect(w.admin.mutation(api.crm.schedule.remove, { id: w.event })).rejects.toThrow(/locked/);
    await expect(save(w, "office", w.event, "Changed", true)).rejects.toThrow(/locked/);
  });

  it("starts a follow-up the same way", async () => {
    const w = await approved();
    const next = await w.book("visit", NOW + 86_400_000);
    expect((await visits(w, "sales"))[1]).toMatchObject({ id: next, canSave: true, completedAt: null, approvedAt: null, saveCount: 0 });
    await save(w, "sales", next, "Side yard");
    expect((await visits(w, "office"))[1]).toMatchObject({ canApprove: true });
  });

  it("lets each completed visit be approved into its own quote, in either order", async () => {
    const w = await world();
    await save(w, "sales", w.event, "Back yard");
    const next = await w.book("visit", NOW + 86_400_000);
    await save(w, "sales", next, "Side yard");
    expect((await visits(w, "office")).map((v) => v.canApprove)).toEqual([true, true]);
    await save(w, "office", next, "Side yard", true);
    await save(w, "office", w.event, "Back yard", true);
    const [a, b] = await visits(w, "office");
    expect(a.quote!.id).not.toBe(b.quote!.id);
  });

  it("shows the salesperson what the office changed, with no need to send it back", async () => {
    const w = await world();
    await save(w, "sales", w.event, "Back yard");
    await save(w, "office", w.event, "Corrected by the office", false, NOW + 1);
    expect((await visits(w, "sales"))[0].areas[0].label).toBe("Corrected by the office");
    await save(w, "office", w.event, "Approved wording", true, NOW + 2);
    expect((await visits(w, "sales"))[0].areas[0].label).toBe("Approved wording");
  });
});

describe("moving a project to the quote stages", () => {
  const refusal = async (p: Promise<unknown>) => {
    try { await p; } catch (e) {
      const data = (e as { data: unknown }).data;
      return (typeof data === "string" ? JSON.parse(data) : data) as { code: string; message: string; opportunityId: string };
    }
    throw new Error("The move was allowed.");
  };

  it("says why not, and which project to quote, until the project has a quote; a visit need not be approved (D-259)", async () => {
    const w = await world();
    expect(await refusal(move(w, "sales"))).toMatchObject({ code: "needs_quote", opportunityId: w.project, message: expect.stringMatching(/Make a quote/) });
    await save(w, "sales", w.event, "Back yard");
    expect((await refusal(move(w, "admin"))).message).toMatch(/Make a quote/);
    await save(w, "office", w.event, "Back yard", true);
    // Approving drafts the quote, which moves the project there.
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))!.stage).toBe("Quote Draft & Site Plan / Design");
    await move(w, "sales", "Changes Requested");
  });

  it("asks for a quote, not a consultation, when none is booked", async () => {
    const w = await seeded();
    expect(await refusal(move(w, "sales"))).toMatchObject({ code: "needs_quote", clientId: w.clientId });
  });
});
