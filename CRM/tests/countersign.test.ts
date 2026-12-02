/// <reference types="vite/client" />
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { NOW, seeded } from "./pipelineSeed";
import { quoteWorld, signedQuote } from "./quoteSeed";

/* The company signs the contract too (D-170): Office or Admin, before or after the client; complete only when both have signed. */

async function refusal(p: Promise<unknown>): Promise<{ code: string; message: string; quoteId?: string }> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ConvexError && typeof e.data === "object") return e.data as { code: string; message: string; quoteId?: string };
    throw e;
  }
  throw new Error("The move was not refused.");
}

async function sent() {
  const w = await quoteWorld();
  const { token } = await w.sales.mutation(api.crm.quoteFlow.send, { id: w.quoteId, now: 1000 });
  const sig = () => w.store(500, "image/png");
  const clientSigns = async () => w.base.mutation(api.crm.clientQuote.approve, { token, signedBy: "Pat Client", signatureStorageId: await sig(), selectedLineIds: [] });
  const officeSigns = async (who = w.office) => who.mutation(api.crm.quoteFlow.countersign, { id: w.quoteId, signedBy: "Olga Office", signatureStorageId: await sig(), now: 2000 });
  const quote = () => w.base.run((ctx) => ctx.db.get(w.quoteId));
  return { ...w, token, sig, clientSigns, officeSigns, quote };
}

describe("who may sign for the company", () => {
  it("lets Office and Admin, and refuses Sales, Project Manager and Installer", async () => {
    const w = await sent();
    for (const who of [w.sales, w.pm, w.installer]) await expect(w.officeSigns(who)).rejects.toThrow();
    expect((await w.quote())?.countersignedAt).toBeUndefined();
    await w.officeSigns(w.admin);
    expect(await w.quote()).toMatchObject({ countersignedBy: "Olga Office", countersignedAt: 2000 });
  });

  it("refuses a draft, a second signature and a missing name", async () => {
    const draft = await quoteWorld();
    await expect(draft.office.mutation(api.crm.quoteFlow.countersign, { id: draft.quoteId, signedBy: "Olga", signatureStorageId: await draft.store(500, "image/png"), now: 1 })).rejects.toThrow(/send the quote/i);
    const w = await sent();
    await expect(w.office.mutation(api.crm.quoteFlow.countersign, { id: w.quoteId, signedBy: "  ", signatureStorageId: await w.sig(), now: 1 })).rejects.toThrow(/name/i);
    await w.officeSigns();
    await expect(w.officeSigns()).rejects.toThrow(/already signed/i);
  });
});

describe("either side may sign first", () => {
  it("company first: the quote stays awaiting, the project does not move, and the client's signature then completes it", async () => {
    const w = await sent();
    await w.officeSigns();
    expect(await w.quote()).toMatchObject({ status: "Awaiting response" });
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))?.stage).toBe("Proposal Delivered — Awaiting Response");
    expect((await w.office.query(api.crm.opportunityPage.overview, { id: w.project }))?.contract.state).toBe("awaiting_client");
    await w.clientSigns();
    expect(await w.quote()).toMatchObject({ status: "Approved", countersignedBy: "Olga Office", signedBy: "Pat Client" });
    expect((await w.office.query(api.crm.opportunityPage.overview, { id: w.project }))?.contract.state).toBe("signed");
  });

  it("client first: the contract waits for the company, and the Office and Admin are told", async () => {
    const w = await sent();
    await w.clientSigns();
    expect((await w.office.query(api.crm.opportunityPage.overview, { id: w.project }))?.contract.state).toBe("awaiting_company");
    const told = await w.base.run((ctx) => ctx.db.query("noteMentions").collect());
    expect(told.filter((n) => /needs the company's signature/.test(n.excerpt)).length).toBeGreaterThanOrEqual(2);
    await w.officeSigns();
    expect((await w.office.query(api.crm.opportunityPage.overview, { id: w.project }))?.contract.state).toBe("signed");
  });
});

describe("Closed Won needs both signatures", () => {
  it("refuses a quote only the client has signed, and names the quote to countersign", async () => {
    const w = await seeded();
    const quoteId = await signedQuote(w, {}, { companySigned: false });
    const r = await refusal(w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW }));
    expect(r).toMatchObject({ code: "needs_countersign", quoteId });
    const req = await w.admin.query(api.crm.pipeline.wonRequirements, { id: w.project });
    expect(req.contract.ok).toBe(false);
  });

  it("allows it once the company has signed, and hands the project to Preplanning", async () => {
    const w = await sent();
    await w.clientSigns();
    await w.officeSigns();
    await w.office.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW });
    expect(await w.base.run((ctx) => ctx.db.get(w.project))).toMatchObject({ outcome: "won", pipeline: "Preplanning" });
  });

  it("does not count a quote only the company has signed", async () => {
    const w = await sent();
    await w.officeSigns();
    const r = await refusal(w.admin.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW }));
    expect(r.code).not.toBe("needs_countersign");
    expect(r.code).toBe("needs_signature");
  });

  it("still accepts an uploaded signed contract, with no countersignature", async () => {
    const w = await seeded();
    await signedQuote(w, {}, { companySigned: false });
    const file = await w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(100)], { type: "application/pdf" })));
    await w.sales.mutation(api.crm.pipeline.attachContract, { id: w.project, storageId: file, name: "Signed.pdf", now: NOW });
    await w.sales.mutation(api.crm.pipeline.moveStage, { id: w.project, to: "Closed Won", now: NOW });
    expect((await w.base.run((ctx) => ctx.db.get(w.project)))?.outcome).toBe("won");
  });
});

describe("a change takes the company's signature off", () => {
  it("editing a sent quote removes it, and says so in the history", async () => {
    const w = await sent();
    await w.officeSigns();
    await w.sales.mutation(api.crm.quoteDraft.save, {
      id: w.quoteId, title: "Back yard turf", salesperson: "Sam Sales", introHeading: "", introText: "", clientMessage: "", contract: "Changed.", applyContractToFuture: false,
      lines: [{ kind: "item", name: "Turf", description: "", quantity: 3, unitPriceCents: 50000, optional: false, selected: true }], clientView: { quantities: true, unitPrices: true, lineTotals: true, totals: true },
    });
    expect((await w.quote())?.countersignedAt).toBeUndefined();
    expect((await w.sales.query(api.crm.quoteFlow.events, { id: w.quoteId })).map((e) => e.kind)).toContain("countersign-reset");
  });

  it("reopening an approved quote removes both signatures", async () => {
    const w = await sent();
    await w.clientSigns();
    await w.officeSigns();
    await w.sales.mutation(api.crm.quoteFlow.reopenForEdit, { id: w.quoteId, now: 3000 });
    const q = await w.quote();
    expect(q?.status).toBe("Draft");
    expect([q?.signedAt, q?.signatureImageId, q?.countersignedAt, q?.countersignatureImageId, q?.countersignedBy]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});
