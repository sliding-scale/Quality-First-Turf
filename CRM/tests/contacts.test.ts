/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { NOW, seeded } from "./pipelineSeed";

/* Clients > Contacts (D-158): the people the business deals with who are not clients, starting with Zoho Bigin's contacts. */

type World = Awaited<ReturnType<typeof seeded>>;

const blank = { firstName: "", lastName: "", company: "", title: "", contactType: "", email: "", phone: "", otherPhone: "", street: "", city: "", state: "", zip: "", country: "", leadSource: "", notes: "" };
const add = (w: World, over: Partial<typeof blank>) => w.office.mutation(api.crm.contacts.save, { businessId: w.qft, ...blank, ...over, now: NOW });
const list = (w: World, over: { search?: string; type?: string } = {}, as = w.office) => as.query(api.crm.contacts.list, { businessId: w.qft, search: "", type: "", page: 1, ...over });

describe("Contacts (D-158)", () => {
  it("adds, searches and filters contacts, for people who can see clients", async () => {
    const w = await seeded();
    await add(w, { firstName: "Leo", lastName: "Martinez", company: "Boss Construction", contactType: "Partner Contractor", phone: "9517043405" });
    await add(w, { company: "Pool Icons", contactType: "Customer" });
    const all = await list(w);
    expect(all.rows.map((r) => [r.name, r.phone])).toEqual([["Leo Martinez", "(951) 704-3405"], ["Pool Icons", ""]]);
    expect((await list(w, { type: "Customer" })).rows.map((r) => r.name)).toEqual(["Pool Icons"]);
    expect((await list(w, { search: "boss" })).rows.map((r) => r.name)).toEqual(["Leo Martinez"]);
    expect(all.types).toContain("Realtor");
    await expect(add(w, {})).rejects.toThrow(/name or a company/);
    await expect(add(w, { firstName: "A", email: "nope" })).rejects.toThrow(/email/);
    await expect(w.outsider.query(api.crm.contacts.list, { businessId: w.qft, search: "", type: "", page: 1 })).rejects.toThrow();
  });

  it("imports Bigin's contacts once: a second run updates instead of duplicating, and a number from abroad is kept as written", async () => {
    const w = await seeded();
    const rec = { ...blank, biginId: "b1", createdAt: 5, lastName: "+5216161155153", leadSource: "WhatsApp" };
    const slug = (await w.base.run((ctx) => ctx.db.get(w.qft)))!.slug;
    expect(await w.base.mutation(internal.crm.contacts.importBigin, { businessSlug: slug, records: [rec, { ...rec, biginId: "b2", lastName: "Jose", phone: "+1 909-219-9059" }] })).toEqual({ added: 2, updated: 0 });
    expect(await w.base.mutation(internal.crm.contacts.importBigin, { businessSlug: slug, records: [{ ...rec, title: "Owner" }] })).toEqual({ added: 0, updated: 1 });
    const rows = (await list(w)).rows;
    expect(rows.map((r) => [r.name, r.phone, r.title, r.fromBigin])).toEqual([["+5216161155153", "", "Owner", true], ["Jose", "(909) 219-9059", "", true]]);
  });

  it("makes a client from a contact once, and shows a contact that matches a client", async () => {
    const w = await seeded();
    const id = await add(w, { firstName: "Leo", lastName: "Martinez", company: "Boss Construction", title: "Owner", contactType: "Partner Contractor", email: "leo@boss.co", phone: "+52 616 115 5153", state: "California", zip: "92596" });
    const clientId = await w.office.mutation(api.crm.contacts.makeClient, { id, now: NOW });
    const client = (await w.base.run((ctx) => ctx.db.get(clientId)))!;
    expect(client).toMatchObject({ type: "contractor", name: "Boss Construction", email: "leo@boss.co", phone: "", state: "CA", zip: "92596" });
    expect(client.notes).toContain("Phone: +52 616 115 5153");
    expect(await w.office.mutation(api.crm.contacts.makeClient, { id, now: NOW })).toBe(clientId);
    expect((await list(w)).rows[0].client).toEqual({ id: clientId, name: "Boss Construction" });
    const other = await add(w, { firstName: "Same", email: "leo@boss.co" });
    expect((await list(w, { search: "same" })).rows[0].client?.id).toBe(clientId);
    await expect(w.sales.mutation(api.crm.contacts.remove, { id: other })).rejects.toThrow();
  });
});
