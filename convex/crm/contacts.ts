import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireModule } from "./lib/access";
import { logActivity } from "./lib/activity";
import { clientSearchText, normalizeClientInput } from "./lib/clientInput";
import { cleanEmail, formatPhone, isValidEmail, phoneDigits } from "./lib/fields";
import { US_STATES } from "../shared/usStates";

/* Contacts (D-158): the people and companies the business deals with who are not clients, under Clients > Contacts. The first ones are Zoho
   Bigin's contacts, all but the suppliers (which are in Settings > Suppliers). One list per business, read whole (it is small) and searched,
   filtered and paged here. A contact can be made into a client; it then links to that client. */

const CAP = 2000;
const PAGE_SIZE = 25;

/** The contact types the form suggests, as in Bigin; any other can be typed. */
export const CONTACT_TYPES = ["Homeowner", "Customer", "Partner Contractor", "General Contractor", "Sub-Contractor", "Realtor", "Vendor"];

const fieldsV = {
  firstName: v.string(), lastName: v.string(), company: v.string(), title: v.string(), contactType: v.string(), email: v.string(), phone: v.string(),
  otherPhone: v.string(), street: v.string(), city: v.string(), state: v.string(), zip: v.string(), country: v.string(), leadSource: v.string(), notes: v.string(),
};
type Fields = { [K in keyof typeof fieldsV]: string };

/** A US number is kept as (951) 555-0178; anything else (a number from abroad) as it was written. */
const phoneOf = (raw: string) => {
  const d = raw.replace(/\D/g, "");
  return d.length === 10 || (d.length === 11 && d[0] === "1") ? formatPhone(raw) : raw.trim().slice(0, 40);
};

function clean(f: Fields) {
  const firstName = f.firstName.trim().slice(0, 100);
  const lastName = f.lastName.trim().slice(0, 100);
  const company = f.company.trim().slice(0, 150);
  const name = [firstName, lastName].filter(Boolean).join(" ") || company;
  if (!name) throw new ConvexError("Enter a name or a company.");
  const email = cleanEmail(f.email).trim().toLowerCase().slice(0, 200);
  if (email && !isValidEmail(email)) throw new ConvexError("Check the email address.");
  return {
    firstName, lastName, company, name, nameKey: name.toLowerCase(), title: f.title.trim().slice(0, 100), contactType: f.contactType.trim().slice(0, 60), email,
    phone: phoneOf(f.phone), otherPhone: phoneOf(f.otherPhone), street: f.street.trim().slice(0, 200), city: f.city.trim().slice(0, 100), state: f.state.trim().slice(0, 60),
    zip: f.zip.trim().slice(0, 12), country: f.country.trim().slice(0, 60), leadSource: f.leadSource.trim().slice(0, 100), notes: f.notes.trim().slice(0, 5000),
  };
}

/** The business's client with this contact's email or phone, if there is one. */
async function sameClient(ctx: QueryCtx, c: Doc<"contacts">) {
  if (c.clientId) {
    const linked = await ctx.db.get(c.clientId);
    if (linked) return linked;
  }
  if (c.email) {
    const byEmail = await ctx.db.query("clients").withIndex("by_business_and_email", (q) => q.eq("businessId", c.businessId).eq("email", c.email)).first();
    if (byEmail) return byEmail;
  }
  if (phoneDigits(c.phone) === 10) {
    return await ctx.db.query("clients").withIndex("by_business_and_phone", (q) => q.eq("businessId", c.businessId).eq("phone", c.phone)).first();
  }
  return null;
}

async function own(ctx: QueryCtx, id: Id<"contacts">) {
  const c = await ctx.db.get(id);
  if (c === null) throw new ConvexError("That contact no longer exists.");
  return c;
}

export const list = query({
  args: { businessId: v.id("businesses"), search: v.string(), type: v.string(), page: v.number() },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "clients", "view");
    const all = await ctx.db.query("contacts").withIndex("by_business_and_nameKey", (q) => q.eq("businessId", args.businessId)).take(CAP);
    const term = args.search.trim().toLowerCase();
    const found = all.filter(
      (c) =>
        (!args.type || c.contactType === args.type) &&
        (!term || `${c.name} ${c.company} ${c.title} ${c.email} ${c.phone} ${c.otherPhone} ${c.city} ${c.contactType}`.toLowerCase().includes(term)),
    );
    const page = Math.max(1, Math.floor(args.page));
    const rows = [];
    for (const c of found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)) {
      const client = await sameClient(ctx, c);
      rows.push({
        id: c._id, name: c.name, firstName: c.firstName, lastName: c.lastName, company: c.company, title: c.title, contactType: c.contactType, email: c.email,
        phone: c.phone, otherPhone: c.otherPhone, street: c.street, city: c.city, state: c.state, zip: c.zip, country: c.country, leadSource: c.leadSource, notes: c.notes,
        fromBigin: c.biginId !== undefined, client: client ? { id: client._id, name: client.name } : null,
      });
    }
    const used = [...new Set(all.map((c) => c.contactType).filter(Boolean))];
    const types = [...CONTACT_TYPES, ...used.filter((t) => !CONTACT_TYPES.includes(t)).sort()];
    return { rows, total: found.length, pageSize: PAGE_SIZE, anyAtAll: all.length > 0, types, usedTypes: used.sort() };
  },
});

export const save = mutation({
  args: { id: v.optional(v.id("contacts")), businessId: v.id("businesses"), ...fieldsV, now: v.number() },
  handler: async (ctx, args) => {
    await requireModule(ctx, args.businessId, "clients", "edit");
    const { id, businessId, now, ...f } = args;
    const row = { ...clean(f), updatedAt: now };
    if (id) {
      const existing = await own(ctx, id);
      if (existing.businessId !== businessId) throw new ConvexError("That contact belongs to another business.");
      await ctx.db.patch(id, row);
      return id;
    }
    return await ctx.db.insert("contacts", { businessId, ...row, createdAt: now });
  },
});

export const remove = mutation({
  args: { id: v.id("contacts") },
  handler: async (ctx, args) => {
    const c = await ctx.db.get(args.id);
    if (c === null) return;
    await requireModule(ctx, c.businessId, "clients", "full");
    await ctx.db.delete(c._id);
  },
});

/** A full US state name or abbreviation as the client form keeps it (CA); anything else is left out. */
const stateAbbr = (s: string) => US_STATES.find((x) => x.abbr === s.trim().toUpperCase() || x.name.toLowerCase() === s.trim().toLowerCase())?.abbr ?? "";

/** Makes a client from the contact (a contractor when there is a company, otherwise a homeowner), and links the two. What does not fit the
 *  client's rules (a number from abroad, a state outside the US) goes in the client's note instead of being lost. */
export const makeClient = mutation({
  args: { id: v.id("contacts"), now: v.number() },
  handler: async (ctx, args) => {
    const c = await own(ctx, args.id);
    const staff = await requireModule(ctx, c.businessId, "clients", "edit");
    const already = await sameClient(ctx, c);
    if (already) {
      if (!c.clientId) await ctx.db.patch(c._id, { clientId: already._id });
      return already._id;
    }
    const digits = c.phone.replace(/\D/g, "");
    const usPhone = digits.length === 10 || (digits.length === 11 && digits[0] === "1");
    const state = stateAbbr(c.state);
    const zip = c.zip.replace(/\D/g, "").slice(0, 5);
    const extra = [
      c.title && `Title: ${c.title}`, c.contactType && `Contact type: ${c.contactType}`, !usPhone && c.phone && `Phone: ${c.phone}`, c.otherPhone && `Other phone: ${c.otherPhone}`,
      c.state && !state && `State: ${c.state}`, c.country && !/^(us|usa|united states)$/i.test(c.country) && `Country: ${c.country}`, c.notes,
    ].filter(Boolean).join("\n");
    const fields = normalizeClientInput({
      type: c.company ? "contractor" : "homeowner", first: c.firstName, last: c.lastName, company: c.company, phone: usPhone ? c.phone : "", email: c.email,
      street1: c.street, street2: "", city: c.city, state, zip: zip.length === 5 ? zip : "", notes: extra,
    });
    const clientId = await ctx.db.insert("clients", {
      businessId: c.businessId, ...fields, status: "lead", tags: fields.type === "homeowner" ? ["Homeowner"] : fields.company ? ["Company"] : [],
      createdAt: args.now, lastActivityAt: args.now, searchText: clientSearchText(fields),
    });
    await logActivity(ctx, { businessId: c.businessId, clientId, title: "Client created from a contact", staff });
    await ctx.db.patch(c._id, { clientId, updatedAt: args.now });
    return clientId;
  },
});

/** Bigin's contacts, as read from Bigin (D-158). Run once per deployment from the CLI with the records; a record already imported (same Bigin
 *  id) is updated, so running it again does not make duplicates. */
export const importBigin = internalMutation({
  args: {
    businessSlug: v.string(),
    records: v.array(v.object({ biginId: v.string(), createdAt: v.number(), ...fieldsV })),
  },
  handler: async (ctx, args) => {
    const business = await ctx.db.query("businesses").withIndex("by_slug", (q) => q.eq("slug", args.businessSlug)).unique();
    if (!business) throw new ConvexError(`No business ${args.businessSlug}.`);
    return await importInto(ctx, business._id, args.records);
  },
});

async function importInto(ctx: MutationCtx, businessId: Id<"businesses">, records: ({ biginId: string; createdAt: number } & Fields)[]) {
  const now = Date.now();
  let added = 0;
  let updated = 0;
  for (const { biginId, createdAt, ...f } of records) {
    const row = { ...clean(f), biginId, updatedAt: now };
    const existing = await ctx.db.query("contacts").withIndex("by_business_and_biginId", (q) => q.eq("businessId", businessId).eq("biginId", biginId)).unique();
    if (existing) {
      await ctx.db.patch(existing._id, row);
      updated += 1;
    } else {
      await ctx.db.insert("contacts", { businessId, ...row, createdAt });
      added += 1;
    }
  }
  return { added, updated };
}
