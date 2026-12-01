/// <reference types="vite/client" />
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { buildDiscovery, emptyDiscovery } from "../../convex/shared/discovery";
import { adminOf } from "./helpers";

/* The customer is told their answers arrived (D-160), following the business's sending mode. */

const modules = import.meta.glob(["../../convex/**/*.ts", "../../convex/**/*.js", "!../../convex/**/*.d.ts", "!../../convex/node_modules/**"]);

function answers(over: { firstName?: string; email?: string } = {}) {
  const built = buildDiscovery({
    ...emptyDiscovery(), customerType: "Homeowner", firstName: "Maya", lastName: "Patel", phone: "9515550199", email: "maya@example.com",
    street1: "12 Orchard Ln", street2: "", city: "Temecula", state: "California", zip: "92592", services: ["SOD"],
  });
  if (built.payload === null) throw new Error(built.error ?? "The test form did not build.");
  return { ...built.payload, ...over };
}

async function world() {
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  await t.run(async (ctx) => { await ctx.db.insert("businesses", { name: "Quality First Turf Landscape", slug: "quality-first-turf" }); });
  const staff = await adminOf(t);
  const business = (await staff.query(api.crm.businesses.list, {}))[0];
  const done = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const request = (id: Id<"opportunities">) => t.run((ctx) => ctx.db.get(id));
  const submit = async (over: { firstName?: string; email?: string } = {}) => {
    const projectId = await t.mutation(api.projects.mutations.create, answers(over));
    await done();
    const found = await t.run((ctx) => ctx.db.query("opportunities").withIndex("by_sourceProjectId", (q) => q.eq("sourceProjectId", projectId)).first());
    return { projectId, opportunityId: found!._id };
  };
  const setMode = (mode: "log" | "test" | "live", testAddress = "") =>
    staff.mutation(api.crm.automations.setSettings, { businessId: business._id, mode, testAddress, companyPhone: "+19515550100", now: 1 });
  /** Forgets the result so the message can be prepared again. */
  const forget = (id: Id<"opportunities">) => t.run((ctx) => ctx.db.patch(id, { receiptEmail: undefined }));
  return { t, staff, business, done, request, submit, setMode, forget };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the email that confirms a customer's answers arrived (D-160)", () => {
  it("is logged for a customer-form submission while the business is on Log only", async () => {
    const w = await world();
    const { opportunityId } = await w.submit();
    const r = await w.request(opportunityId);
    expect(r?.receiptEmail).toMatchObject({ status: "logged" });
    expect(r?.receiptEmail?.detail).toContain("maya@example.com");
  });

  it("says it was received, with the reference and a readable phone number, and no personal details", async () => {
    const w = await world();
    await w.setMode("log");
    const { opportunityId } = await w.submit();
    await w.forget(opportunityId);
    const prep = await w.t.query(internal.crm.receiptEmail.prepare, { opportunityId });
    if (!prep.go) throw new Error("expected a message");
    const code = (await w.request(opportunityId))!.code;
    expect(prep.subject).toBe("We have received your request");
    expect(prep.text).toContain("Hi Maya,");
    expect(prep.text).toContain("We have received your answers");
    expect(prep.text).toContain(code);
    expect(prep.text).toContain("(951) 555-0100");
    expect(prep.text).not.toContain("Orchard");
  });

  it("never puts a link typed as a name into the email", async () => {
    const w = await world();
    const { opportunityId } = await w.submit({ firstName: "www.spam.example" });
    await w.forget(opportunityId);
    const prep = await w.t.query(internal.crm.receiptEmail.prepare, { opportunityId });
    if (!prep.go) throw new Error("expected a message");
    expect(prep.text).not.toContain("spam.example");
    expect(prep.text).toContain("Hi there,");
  });

  it("is sent once, even if the submission is recorded again", async () => {
    const w = await world();
    const { projectId, opportunityId } = await w.submit();
    const first = (await w.request(opportunityId))?.receiptEmail;
    vi.advanceTimersByTime(60_000);
    await w.t.mutation(internal.crm.intake.recordSubmission, { projectId });
    await w.done();
    expect((await w.request(opportunityId))?.receiptEmail).toEqual(first);
  });

  it("is not sent by the catch-up for old submissions", async () => {
    const w = await world();
    const { opportunityId } = await w.submit();
    await w.t.run((ctx) => ctx.db.delete(opportunityId));
    await w.t.mutation(internal.crm.intake.backfill, {});
    await w.done();
    const all = await w.t.run((ctx) => ctx.db.query("opportunities").collect());
    expect(all).toHaveLength(1);
    expect(all[0].receiptEmail).toBeUndefined();
  });

  it("is sent for a New Request that staff fill in", async () => {
    const w = await world();
    const saved = await w.staff.mutation(api.crm.requestForm.create, { businessId: w.business._id, ...answers() });
    await w.done();
    expect((await w.request(saved.opportunityId))?.receiptEmail).toMatchObject({ status: "logged" });
  });

  it("goes to the test address, never the customer, on Test", async () => {
    const w = await world();
    await w.setMode("log");
    const { opportunityId } = await w.submit();
    await w.forget(opportunityId);
    await w.setMode("test", "me@example.com");
    const prep = await w.t.query(internal.crm.receiptEmail.prepare, { opportunityId });
    expect(prep).toMatchObject({ go: true, mode: "test", to: "me@example.com" });
  });
});
