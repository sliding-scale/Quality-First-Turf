/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { seeded } from "./pipelineSeed";

/* Who completes a consultation or follow-up visit, and who approves it into a quote (D-164). */

const NOW = 1_900_000_000_000;
type W = Awaited<ReturnType<typeof seeded>>;

async function world(over: { assigned?: boolean; type?: "consultation" | "visit" } = {}) {
  const w = await seeded();
  const sam = (await w.base.run((ctx) => ctx.db.query("users").collect())).find((u) => u.name === "Sam Sales")!._id;
  const event = await w.sales.mutation(api.crm.schedule.book, {
    businessId: w.qft, type: over.type ?? "consultation", title: "c", start: NOW, end: NOW + 3_600_000,
    assigneeIds: over.assigned ? [sam] : [], opportunityId: w.project, now: 1,
  });
  return { ...w, sam, event };
}
type Who = "sales" | "office" | "admin";
const tick = (w: W, who: Who, id: Id<"calendarEvents">) => w[who].mutation(api.crm.schedule.setStatus, { id, status: "completed" });
const save = (w: W, who: Who, eventId: Id<"calendarEvents">, approve?: boolean) =>
  w[who].mutation(api.crm.opportunityVisit.saveSheet, { id: w.project, eventId, areas: [], approve, now: NOW });
const tab = async (w: W, who: Who) => (await w[who].query(api.crm.opportunityVisit.tab, { id: w.project }))!;
const statusOf = async (w: W, id: Id<"calendarEvents">) => (await w.base.run((ctx) => ctx.db.get(id)))!.status;

describe("completing a visit", () => {
  it("cannot be ticked off by anyone, whoever they are: the worksheet completes it (D-166)", async () => {
    const w = await world({ assigned: true });
    for (const who of ["sales", "office", "admin"] as const) await expect(tick(w, who, w.event)).rejects.toThrow(/consultation worksheet/);
    expect(await statusOf(w, w.event)).toBe("upcoming");
    expect((await tab(w, "sales")).visits[0].byWorksheet).toBe(true);
  });

  it("is refused on the worksheet to everyone not assigned, Admin included", async () => {
    const w = await world();
    for (const who of ["sales", "office", "admin"] as const) await expect(save(w, who, w.event)).rejects.toThrow(/assigned/);
    expect(await statusOf(w, w.event)).toBe("upcoming");
  });

  it("happens when the person assigned to the visit saves it", async () => {
    const w = await world({ assigned: true });
    await save(w, "sales", w.event);
    expect(await statusOf(w, w.event)).toBe("completed");
  });

  it("happens when the project's salesperson saves it", async () => {
    const w = await world({ type: "visit" });
    await w.base.run((ctx) => ctx.db.patch(w.project, { salespersonId: w.sam }));
    await save(w, "sales", w.event);
    expect(await statusOf(w, w.event)).toBe("completed");
  });

  it("leaves a won project's job visits as they were", async () => {
    const w = await world({ type: "visit" });
    await w.base.run((ctx) => ctx.db.patch(w.project, { outcome: "won" }));
    await tick(w, "office", w.event);
    expect(await statusOf(w, w.event)).toBe("completed");
  });

  it("tells the Schedule and the request page that the worksheet completes it", async () => {
    const w = await world({ assigned: true });
    const onSchedule = await w.sales.query(api.crm.schedule.range, { businessId: w.qft, from: NOW - 1, to: NOW + 86_400_000, types: [], assigneeIds: [], statuses: [], now: NOW });
    expect(onSchedule.items[0].byWorksheet).toBe(true);
    expect((await w.office.query(api.crm.requests.get, { id: w.project, today: NOW }))!.assessment!.byWorksheet).toBe(true);
  });
});

describe("approving a visit and drafting its quote", () => {
  it("is for the office and an Admin, not a salesperson", async () => {
    const w = await world({ assigned: true });
    await save(w, "sales", w.event);
    expect((await tab(w, "sales")).visits[0].canApprove).toBe(false);
    expect((await tab(w, "office")).visits[0].canApprove).toBe(true);
    expect((await tab(w, "admin")).visits[0].canApprove).toBe(true);
    await expect(save(w, "sales", w.event, true)).rejects.toThrow(/office or an Admin/);
    await save(w, "office", w.event, true);
    expect((await tab(w, "office")).visits[0].approvedByName).toBe("Olga Office");
  });
});
