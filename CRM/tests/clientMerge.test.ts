/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { NOW, seeded } from "./pipelineSeed";

const input = (over: Record<string, string> = {}) => ({
  type: "homeowner" as const, first: "Ada", last: "Lovelace", company: "", phone: "", email: "", street1: "", street2: "", city: "", state: "", zip: "", notes: "", ...over,
});

/** Two records of the same person, the second with its own project, quote, note and saved email. */
async function twoRecords() {
  const w = await seeded();
  const older = await w.admin.mutation(api.crm.clients.create, { businessId: w.qft, ...input({ phone: "5551112222", email: "ada@home.com", street1: "1 Main St", city: "Reno", state: "NV", zip: "89501" }) });
  const newer = await w.admin.mutation(api.crm.clients.create, { businessId: w.qft, ...input({ phone: "5553334444", email: "ada@work.com", notes: "Prefers texts" }) });
  await w.admin.mutation(api.crm.clients.setTags, { id: newer, tags: ["Company"] });
  await w.admin.mutation(api.crm.clients.addNote, { clientId: newer, text: "Gate code 1234" });
  const ids = await w.base.run(async (ctx) => {
    await ctx.db.patch(older, { createdAt: NOW - 1000 });
    await ctx.db.patch(newer, { createdAt: NOW });
    // The seeded project moves to the newer record, so it has a project of its own.
    const project = w.project;
    await ctx.db.patch(project, { clientId: newer });
    const quote = await ctx.db.insert("quotes", {
      businessId: w.qft, clientId: newer, opportunityId: project, number: 9100, title: "Q", status: "Draft", salesperson: "Sal", createdAt: NOW,
      introHeading: "", introText: "", clientMessage: "", contract: "", depositPercent: 0, totalCents: 0, searchText: "Q",
    });
    const mail = await ctx.db.insert("clientMailMessages", {
      businessId: w.qft, clientId: newer, zohoAccountId: "a", zohoMessageId: "m1", folderId: "f", threadId: "t1", subject: "Hi", fromName: "Ada", fromAddress: "ada@work.com",
      toAddresses: [], ccAddresses: [], direction: "incoming", receivedAt: NOW, preview: "Hi", hasAttachment: false, contentStatus: "pending", imagesHidden: false,
    });
    await ctx.db.insert("clientMailThreads", {
      businessId: w.qft, clientId: newer, threadId: "t1", subject: "Hi", latestAt: NOW, preview: "Hi", fromName: "Ada", fromAddress: "ada@work.com", toAddresses: [], direction: "incoming", count: 1, hasAttachment: false,
    });
    return { project, quote, mail };
  });
  return { w, older, newer, ...ids };
}

describe("merging clients", () => {
  it("keeps the oldest record, adds every detail of the other, moves its records and deletes it", async () => {
    const { w, older, newer, project, quote, mail } = await twoRecords();
    const result = await w.admin.mutation(api.crm.clientMerge.merge, { ids: [newer, older] });
    expect(result.keptId).toBe(older);
    await w.base.finishAllScheduledFunctions(() => {});

    const kept = await w.base.run((ctx) => ctx.db.get(older));
    expect(await w.base.run((ctx) => ctx.db.get(newer))).toBeNull();
    // The kept record's own main details win; the other's are added, not lost.
    expect(kept!.email).toBe("ada@home.com");
    expect(kept!.phone).toBe("(555) 111-2222");
    expect(kept!.emails!.map((e) => e.address)).toEqual(["ada@home.com", "ada@work.com"]);
    expect(kept!.phones!.map((p) => p.number)).toEqual(["(555) 111-2222", "(555) 333-4444"]);
    expect(kept!.city).toBe("Reno");
    expect(kept!.notes).toBe("Prefers texts");
    expect(kept!.tags).toEqual(expect.arrayContaining(["Homeowner", "Company"]));
    expect(kept!.searchText).toContain("ada@work.com");

    const moved = await w.base.run(async (ctx) => ({
      project: await ctx.db.get(project),
      quote: await ctx.db.get(quote),
      mail: await ctx.db.get(mail),
      threads: await ctx.db.query("clientMailThreads").collect(),
      notes: await ctx.db.query("clientNotes").collect(),
    }));
    expect(moved.project!.clientId).toBe(older);
    expect(moved.quote!.clientId).toBe(older);
    expect(moved.mail!.clientId).toBe(older);
    expect(moved.threads.map((t) => t.clientId)).toEqual([older]);
    expect(moved.notes.filter((n) => n.clientId === older).map((n) => n.text)).toContain("Gate code 1234");

    const history = await w.admin.query(api.crm.clientActivity.list, { clientId: older });
    expect(history.some((e) => e.title === "Clients merged")).toBe(true);
    // The other record's own history came with it.
    expect(history.filter((e) => e.title === "Client created")).toHaveLength(2);
  });

  it("keeps a saved email once when both records had it", async () => {
    const { w, older, newer } = await twoRecords();
    await w.base.run((ctx) => ctx.db.insert("clientMailMessages", {
      businessId: w.qft, clientId: older, zohoAccountId: "a", zohoMessageId: "m1", folderId: "f", threadId: "t1", subject: "Hi", fromName: "Ada", fromAddress: "ada@work.com",
      toAddresses: [], ccAddresses: [], direction: "incoming", receivedAt: NOW, preview: "Hi", hasAttachment: false, contentStatus: "pending", imagesHidden: false,
    }));
    await w.base.run((ctx) => ctx.db.insert("clientMailThreads", {
      businessId: w.qft, clientId: older, threadId: "t1", subject: "Hi", latestAt: NOW, preview: "Hi", fromName: "Ada", fromAddress: "ada@work.com", toAddresses: [], direction: "incoming", count: 1, hasAttachment: false,
    }));
    await w.admin.mutation(api.crm.clientMerge.merge, { ids: [older, newer] });
    await w.base.finishAllScheduledFunctions(() => {});
    const left = await w.base.run(async (ctx) => ({ messages: await ctx.db.query("clientMailMessages").collect(), threads: await ctx.db.query("clientMailThreads").collect() }));
    expect(left.messages).toHaveLength(1);
    expect(left.threads).toHaveLength(1);
    expect(left.threads[0].count).toBe(1);
  });

  it("refuses one client, clients of different businesses, and someone who may not delete clients", async () => {
    const { w, older, newer } = await twoRecords();
    await expect(w.admin.mutation(api.crm.clientMerge.merge, { ids: [older] })).rejects.toThrow(/at least two/);
    await expect(w.sales.mutation(api.crm.clientMerge.merge, { ids: [older, newer] })).rejects.toThrow();
    const elsewhere = await w.base.run(async (ctx) => {
      const other = (await ctx.db.query("clients").collect()).find((c) => c.businessId !== w.qft);
      return other?._id as Id<"clients"> | undefined;
    });
    if (elsewhere) await expect(w.admin.mutation(api.crm.clientMerge.merge, { ids: [older, elsewhere] })).rejects.toThrow(/different businesses/);
  });
});
