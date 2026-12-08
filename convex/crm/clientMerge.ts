/* Merging clients (D-198): two or more client records that are the same person become one. Nothing is lost: the oldest record stays,
   every detail of the others is added to it (extra phones, emails, addresses, tags, contacts, notes), every record that pointed at them
   (projects, quotes, invoices, payments, schedule, notes, messages, activity...) is moved onto it, and the others are deleted.
   Saved emails can be many, so they move in batches after the merge (moveMail). */

import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireModule } from "./lib/access";
import { logActivity } from "./lib/activity";
import { clientSearchText, opportunitySearchText } from "./lib/clientInput";

const MAX_MERGE = 10;
/** Most records of one kind moved in the merge itself; above this the merge is refused rather than left half done. */
const MAX_MOVED = 1000;
const MAIL_BATCH = 100;

type Client = Doc<"clients">;

const digits = (s: string) => s.replace(/\D/g, "");
const firstFilled = (values: (string | undefined)[]) => values.find((x) => x && x.trim()) ?? "";

/** The kept client's fields with every other record's details added. The kept record's own values win; empty ones are filled in. */
export function mergedFields(keep: Client, others: Client[]) {
  const all = [keep, ...others];

  // The address is one block: taken whole from the first record that has one, so a street never pairs with another record's city.
  const hasAddress = (c: Client) => !!(c.street1.trim() || c.city.trim() || c.zip.trim());
  const addressFrom = all.find(hasAddress) ?? keep;

  const phones: { number: string; description: string }[] = [];
  const seenPhone = new Set<string>();
  const addPhone = (number: string, description: string) => {
    const key = digits(number);
    if (!key || seenPhone.has(key)) return;
    seenPhone.add(key);
    phones.push({ number, description: description || "Other" });
  };
  const emails: { address: string; description: string }[] = [];
  const seenEmail = new Set<string>();
  const addEmail = (address: string, description: string) => {
    const key = address.trim().toLowerCase();
    if (!key || seenEmail.has(key)) return;
    seenEmail.add(key);
    emails.push({ address: key, description: description || "Other" });
  };
  const phone = firstFilled(all.map((c) => c.phone));
  const email = firstFilled(all.map((c) => c.email)).toLowerCase();
  // The first entry of each list is the main one (the same as `phone` and `email`), as the client page expects.
  addPhone(phone, "Main");
  addEmail(email, "Main");
  for (const c of all) {
    addPhone(c.phone, "Other");
    for (const p of c.phones ?? []) addPhone(p.number, p.description);
    addEmail(c.email, "Other");
    for (const e of c.emails ?? []) addEmail(e.address, e.description);
  }

  type Property = NonNullable<Client["properties"]>[number];
  const propertyKey = (p: { street1: string; city: string; zip: string }) => `${p.street1}|${p.city}|${p.zip}`.trim().toLowerCase();
  const ownAddress = (c: Client): Property => ({ street1: c.street1, street2: c.street2, city: c.city, state: c.state, zip: c.zip, country: "", lawnSize: "", lockedGate: false });
  // Every property any record had, then each record's own address if it was not listed; a saved property (with its lawn size and
  // gate) wins over the bare address. The main address is moved to the front, as the client page expects.
  const byKey = new Map<string, Property>();
  for (const c of all) for (const p of c.properties ?? []) if (!byKey.has(propertyKey(p))) byKey.set(propertyKey(p), p);
  for (const c of all) if (hasAddress(c) && !byKey.has(propertyKey(c))) byKey.set(propertyKey(c), ownAddress(c));
  byKey.delete("||");
  const mainKey = propertyKey(addressFrom);
  const properties = [...byKey.entries()].sort(([a], [b]) => Number(b === mainKey) - Number(a === mainKey)).map(([, p]) => p);

  const contacts: NonNullable<Client["contacts"]> = [];
  const seenContact = new Set<string>();
  for (const c of all) {
    for (const p of c.contacts ?? []) {
      const key = `${p.name}|${p.email}|${digits(p.phone)}`.toLowerCase();
      if (seenContact.has(key)) continue;
      seenContact.add(key);
      contacts.push(p);
    }
  }

  const status: Client["status"] = all.some((c) => c.status === "active") ? "active" : all.some((c) => c.status === "lead") ? "lead" : "archived";
  const lastCommunication = all.map((c) => c.lastCommunication).filter((x) => x !== undefined).sort((a, b) => b.at - a.at)[0];
  const sumOf = (pick: (c: Client) => number | undefined) => (all.some((c) => pick(c) !== undefined) ? all.reduce((n, c) => n + (pick(c) ?? 0), 0) : undefined);
  const notes = [...new Set(all.map((c) => c.notes.trim()).filter(Boolean))].join("\n\n");

  const fields = {
    type: keep.type,
    name: keep.name,
    nameKey: keep.name.toLowerCase(),
    contactName: keep.contactName,
    company: firstFilled(all.map((c) => c.company)),
    phone,
    email,
    street1: addressFrom.street1,
    street2: addressFrom.street2,
    city: addressFrom.city,
    state: addressFrom.state,
    zip: addressFrom.zip,
    notes,
  };
  const extras = [...phones.slice(1).map((p) => p.number), ...emails.slice(1).map((e) => e.address)];
  return {
    ...fields,
    status,
    createdAt: Math.min(...all.map((c) => c.createdAt)),
    lastActivityAt: Date.now(),
    ...(firstFilled(all.map((c) => c.firstName)) ? { firstName: firstFilled(all.map((c) => c.firstName)) } : {}),
    ...(firstFilled(all.map((c) => c.lastName)) ? { lastName: firstFilled(all.map((c) => c.lastName)) } : {}),
    ...(all.some((c) => c.isCompany !== undefined) ? { isCompany: keep.isCompany ?? others.find((c) => c.isCompany !== undefined)?.isCompany } : {}),
    phones,
    emails,
    properties,
    contacts,
    billing: all.flatMap((c) => c.billing ?? []).sort((a, b) => b.at - a.at),
    scheduleItems: all.flatMap((c) => c.scheduleItems ?? []).sort((a, b) => a.at - b.at),
    ...(lastCommunication ? { lastCommunication } : {}),
    ...(sumOf((c) => c.lifetimeValueCents) !== undefined ? { lifetimeValueCents: sumOf((c) => c.lifetimeValueCents) } : {}),
    ...(sumOf((c) => c.balanceCents) !== undefined ? { balanceCents: sumOf((c) => c.balanceCents) } : {}),
    tags: [...new Set(all.flatMap((c) => c.tags ?? []))],
    // Search finds the client by any of its phones and emails, not just the main ones.
    searchText: [clientSearchText(fields), ...extras].filter(Boolean).join(" "),
  };
}

/** Loads the clients to merge, checks they can be, and orders them oldest first (the oldest is kept). */
async function loadForMerge(ctx: MutationCtx, ids: Id<"clients">[]) {
  const unique = [...new Set(ids)];
  if (unique.length < 2) throw new ConvexError("Choose at least two clients to merge.");
  if (unique.length > MAX_MERGE) throw new ConvexError(`Merge up to ${MAX_MERGE} clients at a time.`);
  const clients: Client[] = [];
  for (const id of unique) {
    const c = await ctx.db.get(id);
    if (c === null) throw new ConvexError("One of those clients no longer exists.");
    clients.push(c);
  }
  const businessId = clients[0].businessId;
  if (clients.some((c) => c.businessId !== businessId)) throw new ConvexError("Clients in different businesses cannot be merged.");
  // Merging deletes the other records, so it needs the Clients level that may delete.
  const staff = await requireModule(ctx, businessId, "clients", "full");
  clients.sort((a, b) => a.createdAt - b.createdAt || a._creationTime - b._creationTime);
  return { staff, businessId, keep: clients[0], others: clients.slice(1) };
}

/** Moves every row of `table` found by `index` from one client to another. Refuses when there are too many for one go. */
async function moveRows(
  ctx: MutationCtx,
  rows: { _id: Id<any> }[], // eslint-disable-line @typescript-eslint/no-explicit-any -- one helper for every table that holds a clientId
  to: Id<"clients">,
  what: string,
) {
  if (rows.length > MAX_MOVED) throw new ConvexError(`One of these clients has more than ${MAX_MOVED} ${what}, too many to merge in one go.`);
  for (const r of rows) await ctx.db.patch(r._id, { clientId: to });
}

export const merge = mutation({
  args: { ids: v.array(v.id("clients")) },
  handler: async (ctx, args) => {
    const { staff, businessId, keep, others } = await loadForMerge(ctx, args.ids);
    const merged = mergedFields(keep, others);
    const take = MAX_MOVED + 1;

    for (const o of others) {
      const from = o._id;
      const to = keep._id;
      await moveRows(ctx, await ctx.db.query("opportunities").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "projects");
      await moveRows(ctx, await ctx.db.query("quotes").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "quotes");
      await moveRows(ctx, await ctx.db.query("invoices").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "invoices");
      await moveRows(ctx, await ctx.db.query("payments").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "payments");
      await moveRows(ctx, await ctx.db.query("clientNotes").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "notes");
      await moveRows(ctx, await ctx.db.query("activities").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "activity entries");
      await moveRows(ctx, await ctx.db.query("messages").withIndex("by_client_and_at", (q) => q.eq("clientId", from)).take(take), to, "texts");
      await moveRows(ctx, await ctx.db.query("calls").withIndex("by_client_and_at", (q) => q.eq("clientId", from)).take(take), to, "calls");
      await moveRows(ctx, await ctx.db.query("calendarEvents").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "schedule items");
      await moveRows(ctx, await ctx.db.query("contacts").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "contacts");
      await moveRows(ctx, await ctx.db.query("noteMentions").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "mentions");
      await moveRows(ctx, await ctx.db.query("automationRuns").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "automation runs");
      await moveRows(ctx, await ctx.db.query("customAutomationRuns").withIndex("by_clientId", (q) => q.eq("clientId", from)).take(take), to, "automation runs");
      await ctx.db.delete(from);
      // Saved emails move afterwards, in batches; until then they wait under the old id, which no page shows.
      await ctx.scheduler.runAfter(0, internal.crm.clientMerge.moveMail, { from, to });
    }

    await ctx.db.patch(keep._id, merged);
    // Every project's search copy of its client's details is rebuilt from the merged record.
    for (const p of await ctx.db.query("opportunities").withIndex("by_clientId", (q) => q.eq("clientId", keep._id)).take(MAX_MOVED * MAX_MERGE)) {
      await ctx.db.patch(p._id, { searchText: opportunitySearchText(merged, p) });
    }
    await logActivity(ctx, {
      businessId,
      clientId: keep._id,
      title: "Clients merged",
      detail: `Merged into this client: ${others.map((o) => [o.name, o.email, o.phone].filter(Boolean).join(", ")).join("; ")}`,
      staff,
    });
    return { keptId: keep._id, keptName: keep.name, merged: others.length };
  },
});

/** Moves a merged client's saved emails onto the kept client. A message saved under both is kept once; a conversation both had is
 *  rebuilt from its messages. One batch per run, then it schedules itself again. */
export const moveMail = internalMutation({
  args: { from: v.id("clients"), to: v.id("clients") },
  handler: async (ctx, { from, to }) => {
    const keep = await ctx.db.get(to);
    const rows = await ctx.db.query("clientMailMessages").withIndex("by_client_and_receivedAt", (q) => q.eq("clientId", from)).take(MAIL_BATCH);
    for (const row of rows) {
      const twin = keep
        ? await ctx.db.query("clientMailMessages").withIndex("by_zohoMessage_and_client", (q) => q.eq("zohoMessageId", row.zohoMessageId).eq("clientId", to)).first()
        : null;
      if (twin || !keep) {
        const body = await ctx.db.query("clientMailBodies").withIndex("by_message", (q) => q.eq("messageId", row._id)).unique();
        if (body) await ctx.db.delete(body._id);
        await ctx.db.delete(row._id);
      } else {
        await ctx.db.patch(row._id, { clientId: to, businessId: keep.businessId });
      }
    }
    if (rows.length === MAIL_BATCH) {
      await ctx.scheduler.runAfter(0, internal.crm.clientMerge.moveMail, { from, to });
      return null;
    }

    const threads = await ctx.db.query("clientMailThreads").withIndex("by_client_and_latestAt", (q) => q.eq("clientId", from)).take(MAIL_BATCH);
    for (const thread of threads) {
      const twin = keep
        ? await ctx.db.query("clientMailThreads").withIndex("by_client_and_thread", (q) => q.eq("clientId", to).eq("threadId", thread.threadId)).unique()
        : null;
      if (!keep) {
        await ctx.db.delete(thread._id);
        continue;
      }
      if (!twin) {
        await ctx.db.patch(thread._id, { clientId: to, businessId: keep.businessId });
        continue;
      }
      // Both had this conversation: one summary stays, counted again from the messages now under the kept client.
      await ctx.db.delete(thread._id);
      const messages = await ctx.db.query("clientMailMessages").withIndex("by_client_and_thread", (q) => q.eq("clientId", to).eq("threadId", thread.threadId)).take(1000);
      const latest = messages.reduce<Doc<"clientMailMessages"> | null>((best, m) => (!best || m.receivedAt > best.receivedAt ? m : best), null);
      await ctx.db.patch(twin._id, {
        count: Math.max(messages.length, 1),
        hasAttachment: messages.some((m) => m.hasAttachment) || twin.hasAttachment || thread.hasAttachment,
        ...(latest
          ? { subject: latest.subject, latestAt: latest.receivedAt, preview: latest.preview, fromName: latest.fromName, fromAddress: latest.fromAddress, toAddresses: latest.toAddresses, direction: latest.direction }
          : {}),
      });
    }
    if (threads.length === MAIL_BATCH) await ctx.scheduler.runAfter(0, internal.crm.clientMerge.moveMail, { from, to });
    return null;
  },
});

/** What the merge dialog shows: each client with what it has, and which one is kept (the oldest). Nothing is changed. */
export const preview = query({
  args: { ids: v.array(v.id("clients")) },
  handler: async (ctx, args) => {
    const unique = [...new Set(args.ids)];
    if (unique.length > MAX_MERGE) throw new ConvexError(`Merge up to ${MAX_MERGE} clients at a time.`);
    const rows: {
      id: Id<"clients">; name: string; email: string; phone: string; address: string; businessId: Id<"businesses">;
      createdAt: number; creation: number; projects: number; quotes: number;
    }[] = [];
    for (const id of unique) {
      const c = await ctx.db.get(id);
      if (c === null) continue;
      await requireModule(ctx, c.businessId, "clients", "full");
      const projects = await ctx.db.query("opportunities").withIndex("by_clientId", (q) => q.eq("clientId", id)).take(101);
      const quotes = await ctx.db.query("quotes").withIndex("by_clientId", (q) => q.eq("clientId", id)).take(101);
      rows.push({
        id: c._id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        address: [c.street1, c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "),
        businessId: c.businessId,
        createdAt: c.createdAt,
        creation: c._creationTime,
        projects: projects.length,
        quotes: quotes.length,
      });
    }
    rows.sort((a, b) => a.createdAt - b.createdAt || a.creation - b.creation);
    return { clients: rows, sameBusiness: rows.every((r) => r.businessId === rows[0]?.businessId) };
  },
});
