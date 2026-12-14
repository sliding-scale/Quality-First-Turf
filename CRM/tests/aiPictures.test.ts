/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ERRORS, PAINTED_SUFFIX, promptFor } from "../../convex/crm/lib/aiPictureRules";
import { buildRequest, classify, readImage } from "../../convex/crm/lib/gemini";
import { TOO_LARGE } from "../../convex/crm/aiPictures";
import { NOW, seeded } from "./pipelineSeed";

/* AI grass pictures, making side (D-221): the request sent to Gemini (always stubbed here), the daily count, the photo checks, deleting. */

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const GRASS = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
const PAINT = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7, 7]);
const OUT = "fake-png-bytes";
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

type Call = { url: string; body: { contents: { parts: Record<string, unknown>[] }[] }; key: string | undefined };
const imageAnswer = () =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Here it is" }, { inlineData: { mimeType: "image/png", data: btoa(OUT) } }] } }] }));
const textAnswer = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "I can't help with that." }] }, finishReason: "SAFETY" }] }));

/** Stubs the network: the public product photos, and Gemini answering with `answer`. Returns the Gemini calls made. */
function network(answer: () => Response | Promise<Response> = imageAnswer, grassPhoto: Uint8Array = GRASS, product?: () => Response) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith("https://launchpad.qualityfirstturf.com/")) return product ? product() : new Response(grassPhoto, { headers: { "content-type": "image/jpeg" } });
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, body: JSON.parse(String(init?.body)), key: headers["x-goog-api-key"] });
    return answer();
  });
  return calls;
}
afterEach(() => {
  vi.unstubAllGlobals();
  process.env.GEMINI_API_KEY = "test-key";
});

const area = (photoIds: Id<"_storage">[], sectionPhotos: Id<"_storage">[]) => ({
  id: "loc1", label: "Front yard", service: "Artificial turf", installType: "", length: null, width: null, quantity: null, notes: "", photoIds,
  sections: [{ id: "s1", name: "", length: null, width: null, size: null, photoIds: sectionPhotos }],
});

async function world() {
  process.env.GEMINI_API_KEY = "test-key";
  const w = await seeded();
  const ids = await w.base.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!._id;
    const store = (bytes: Uint8Array, type = "image/jpeg") => ctx.storage.store(new Blob([bytes], { type }));
    /** A project with one booked visit whose location has a photo of its own and one in area A, saved once (as the visit screen saves). */
    const project = async (opportunityId: Id<"opportunities">) => {
      const o = (await ctx.db.get(opportunityId))!;
      const photo = await store(JPEG);
      const sectionPhoto = await store(JPEG);
      const eventId = await ctx.db.insert("calendarEvents", {
        businessId: o.businessId, type: "consultation", title: "Consultation", opportunityId, clientId: o.clientId, start: NOW, end: NOW + 3_600_000, anytime: false,
        assigneeIds: [], status: "upcoming", notes: "", repeat: "none", createdBy: user, createdAt: NOW, updatedAt: NOW,
      } as never);
      const areas = [area([photo], [sectionPhoto])];
      await ctx.db.insert("visitSheets", { businessId: o.businessId, opportunityId, eventId, areas, updatedAt: NOW, updatedByName: "x" });
      await ctx.db.insert("visitSheetSaves", { businessId: o.businessId, opportunityId, eventId, what: "completed", areas, savedAt: NOW, savedByName: "x" });
      return { eventId, photo, sectionPhoto };
    };
    const own = await project(w.project);
    const otherId = await ctx.db.insert("opportunities", {
      businessId: w.qft, clientId: w.clientId, code: "TST-002", title: "Other turf", pipeline: "Sales", stage: "Onsite Consultation",
      requestedAt: NOW, owner: "Unassigned", searchText: "Other turf TST-002",
    });
    const otherVisit = await project(otherId);
    const grass = await ctx.db.insert("grassPrompts", {
      businessId: w.qft, name: "Pasadena", look: "olive and lime green", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x",
    });
    const painted = await store(PAINT, "image/png");
    return { ...own, otherVisit, otherId, grass, painted };
  });
  const make = (over: Record<string, unknown> = {}, who = w.sales) =>
    who.action(api.crm.aiPicturesNode.make, { opportunityId: w.project, eventId: ids.eventId, areaId: "loc1", sourcePhotoId: ids.photo, promptId: ids.grass, ...over } as never);
  const pictures = () => w.base.run((ctx) => ctx.db.query("aiPictures").collect());
  const used = async () => (await w.sales.query(api.crm.aiPrompts.settings, { businessId: w.qft, now: Date.now() })).usedToday;
  const store = (bytes: Uint8Array | number, type = "image/jpeg") =>
    w.base.run((ctx) => ctx.storage.store(new Blob([typeof bytes === "number" ? new Uint8Array(bytes) : bytes], { type })));
  /** Registers an uploaded painted copy, as the paint screen does right after uploading it. */
  const register = (storageId: Id<"_storage">, who = w.sales, opportunityId: Id<"opportunities"> = w.project) =>
    who.mutation(api.crm.aiPictures.registerPainted, { opportunityId, storageId });
  return { ...w, ...ids, make, pictures, used, store, register };
}

describe("the Gemini request", () => {
  const photo = { mime: "image/jpeg", b64: "AAA" };
  const grass = { mime: "image/png", b64: "BBB" };
  it("sends the photo, the grass, the painted copy when there is one, then the words", () => {
    expect(buildRequest({ photo, grass, prompt: "Do it" })).toEqual({
      contents: [{ parts: [{ inline_data: { mime_type: "image/jpeg", data: "AAA" } }, { inline_data: { mime_type: "image/png", data: "BBB" } }, { text: "Do it" }] }],
    });
    const three = buildRequest({ photo, grass, painted: { mime: "image/png", b64: "CCC" }, prompt: "Do it" }) as Call["body"];
    expect(three.contents[0].parts.map((p) => Object.keys(p)[0])).toEqual(["inline_data", "inline_data", "inline_data", "text"]);
    expect(three.contents[0].parts[2]).toEqual({ inline_data: { mime_type: "image/png", data: "CCC" } });
  });
  it("reads the first image in the answer, or nothing", () => {
    const json = { candidates: [{ content: { parts: [{ text: "hi" }, { inlineData: { mimeType: "image/png", data: "X1" } }, { inlineData: { mimeType: "image/jpeg", data: "X2" } }] } }] };
    expect(readImage(json)).toEqual({ mime: "image/png", b64: "X1" });
    expect(readImage({ candidates: [{ content: { parts: [{ text: "no" }] } }] })).toBeNull();
    expect(readImage({ promptFeedback: { blockReason: "SAFETY" } })).toBeNull();
    expect(readImage(null)).toBeNull();
  });
  it("402 and 403 mean not switched on; the rest failed", () => {
    expect(classify(402, {})).toBe("not_enabled");
    expect(classify(403, { error: { status: "PERMISSION_DENIED" } })).toBe("not_enabled");
    expect(classify(500, {})).toBe("failed");
    expect(classify(429, { error: { message: "Too many requests" } })).toBe("failed");
  });
  it("a 429 about quota or billing, and a bad key, mean not switched on; a plain rate limit failed", () => {
    // As seen on dev with billing off, and with the prepayment empty.
    const quota = { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits." } };
    expect(classify(429, quota)).toBe("not_enabled");
    expect(classify(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Your prepayment credits are depleted." } })).toBe("not_enabled");
    expect(classify(402, { error: { code: 402, message: "Your prepayment credits are depleted." } })).toBe("not_enabled");
    expect(classify(400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } })).toBe("not_enabled");
    // A rate limit with no quota or billing words, or another status, is a plain failure.
    expect(classify(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Resource has been exhausted (e.g. check rate)." } })).toBe("failed");
    expect(classify(429, { error: { code: 429, message: "You exceeded your current quota" } })).toBe("failed");
    expect(classify(429, null)).toBe("failed");
    expect(classify(400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "Request contains an invalid argument." } })).toBe("failed");
    expect(classify(500, quota)).toBe("failed");
  });
});

describe("making an AI picture", () => {
  it("success stores one picture and counts one", async () => {
    const w = await world();
    const calls = network();
    const r = await w.make();
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) throw new Error("not ok");
    expect(typeof r.url).toBe("string");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent");
    expect(calls[0].key).toBe("test-key");
    const parts = calls[0].body.contents[0].parts;
    expect(parts).toEqual([
      { inline_data: { mime_type: "image/jpeg", data: b64(JPEG) } },
      { inline_data: { mime_type: "image/jpeg", data: b64(GRASS) } },
      { text: promptFor("Pasadena", "olive and lime green", false) },
    ]);
    const rows = await w.pictures();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      _id: r.id, businessId: w.qft, opportunityId: w.project, eventId: w.eventId, areaId: "loc1", sourcePhotoId: w.photo, promptId: w.grass,
      grassName: "Pasadena", model: "gemini-3.1-flash-image", painted: false, createdByName: "Sam Sales",
    });
    expect(rows[0].sectionId).toBeUndefined();
    const blob = await w.base.run(async (ctx) => {
      const b = await ctx.storage.get(rows[0].storageId);
      return b ? { type: b.type, text: await b.text() } : null;
    });
    expect(blob?.text).toBe(OUT);
    expect(await w.used()).toBe(1);
  });

  it("takes a photo of one area (A, B...) of the location", async () => {
    const w = await world();
    network();
    const r = await w.make({ sectionId: "s1", sourcePhotoId: w.sectionPhoto });
    expect(r.ok).toBe(true);
    expect((await w.pictures())[0]).toMatchObject({ sectionId: "s1", sourcePhotoId: w.sectionPhoto });
  });

  it("no image in the answer: failed, nothing stored, count released", async () => {
    const w = await world();
    network(textAnswer);
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    expect(await w.pictures()).toHaveLength(0);
    expect(await w.used()).toBe(0);
  });

  it("a dropped connection, a timeout or a server error after sending: failed, count kept (Google may have billed)", async () => {
    const w = await world();
    network(() => {
      throw new TypeError("fetch failed");
    });
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    expect(await w.used()).toBe(1);
    network(() => {
      throw new DOMException("This operation was aborted", "AbortError");
    });
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    expect(await w.used()).toBe(2);
    network(() => new Response("{}", { status: 500 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    network(() => new Response("{}", { status: 503 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    expect(await w.used()).toBe(4);
    expect(await w.pictures()).toHaveLength(0);
  });

  it("a refusal that cost nothing gives the count back: a plain 429, a 400, a bad key", async () => {
    const w = await world();
    network(() => new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Resource has been exhausted (e.g. check rate)." } }), { status: 429 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    network(() => new Response(JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: "Request contains an invalid argument." } }), { status: 400 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    network(() => new Response(JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } }), { status: 400 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.notOn });
    expect(await w.used()).toBe(0);
  });

  it("Gemini 429 with billing off (quota exceeded): not switched on, count released", async () => {
    const w = await world();
    network(() => new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota, please check your plan and billing details." } }), { status: 429 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.notOn });
    expect(await w.used()).toBe(0);
  });

  it("a product photo that cannot be fetched, or is not an image: failed, count released, Gemini never called", async () => {
    const w = await world();
    const calls = network(imageAnswer, GRASS, () => new Response("missing", { status: 404 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    network(imageAnswer, GRASS, () => new Response("<html>login</html>", { headers: { "content-type": "text/html; charset=utf-8" } }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    network(imageAnswer, GRASS, () => new Response(GRASS));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.failed });
    expect(calls).toHaveLength(0);
    expect(await w.used()).toBe(0);
  });

  it("Gemini 402: not switched on, count released", async () => {
    const w = await world();
    network(() => new Response(JSON.stringify({ error: { code: 402, message: "billing" } }), { status: 402 }));
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.notOn });
    expect(await w.pictures()).toHaveLength(0);
    expect(await w.used()).toBe(0);
  });

  it("no key: not switched on, and no call is made", async () => {
    const w = await world();
    delete process.env.GEMINI_API_KEY;
    const calls = network();
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.notOn });
    expect(calls).toHaveLength(0);
    expect(await w.used()).toBe(0);
  });

  it("limit reserved before the call: with one left, two at once make one picture", async () => {
    const w = await world();
    await w.base.run((ctx) => ctx.db.patch(w.qft, { aiPictures: { model: "gemini-3.1-flash-image", dailyLimit: 1 } }));
    const calls = network(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return imageAnswer();
    });
    const results = await Promise.all([w.make(), w.make()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, error: ERRORS.limit }]);
    expect(calls).toHaveLength(1);
    expect(await w.used()).toBe(1);
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.limit });
  });

  it("a limit of 0 switches pictures off for the business", async () => {
    const w = await world();
    await w.base.run((ctx) => ctx.db.patch(w.qft, { aiPictures: { model: "gemini-3-pro-image", dailyLimit: 0 } }));
    const calls = network();
    expect(await w.make()).toEqual({ ok: false, error: ERRORS.limit });
    expect(calls).toHaveLength(0);
  });

  it("uses the business's model", async () => {
    const w = await world();
    await w.base.run((ctx) => ctx.db.patch(w.qft, { aiPictures: { model: "gemini-3-pro-image", dailyLimit: 5 } }));
    const calls = network();
    await w.make();
    expect(calls[0].url).toContain("/models/gemini-3-pro-image:generateContent");
    expect((await w.pictures())[0].model).toBe("gemini-3-pro-image");
  });

  it("foreign photo refused: another project's photo, a photo of another area, a stray file; no call made", async () => {
    const w = await world();
    const calls = network();
    const refused = { ok: false, error: expect.any(String) };
    expect(await w.make({ sourcePhotoId: w.otherVisit.photo })).toEqual(refused);
    expect(await w.make({ sectionId: "s1", sourcePhotoId: w.photo })).toEqual(refused);
    expect(await w.make({ areaId: "nope" })).toEqual(refused);
    expect(await w.make({ sourcePhotoId: w.painted })).toEqual(refused);
    // A painted copy that is someone's visit photo, this visit's own photo, or an AI picture is refused too.
    expect(await w.make({ paintedPhotoId: w.otherVisit.photo })).toEqual(refused);
    expect(await w.make({ paintedPhotoId: w.sectionPhoto })).toEqual(refused);
    expect(await w.make({ paintedPhotoId: w.photo })).toEqual(refused);
    const aiFile = await w.store(PAINT, "image/png");
    await w.base.run((ctx) => ctx.db.insert("aiPictures", {
      businessId: w.qft, opportunityId: w.otherId, eventId: w.otherVisit.eventId, areaId: "loc1", sourcePhotoId: w.otherVisit.photo, storageId: aiFile, promptId: w.grass,
      grassName: "Pasadena", model: "gemini-3.1-flash-image", painted: false, createdAt: NOW, createdByName: "x",
    }));
    expect(await w.make({ paintedPhotoId: aiFile })).toEqual(refused);
    // A grass from another business.
    const foreignGrass = await w.base.run((ctx) => ctx.db.insert("grassPrompts", {
      businessId: w.other, name: "X", look: "", photoPath: "/images/products/Pasadena.jpg", active: true, position: 0, updatedAt: NOW, updatedByName: "x",
    }));
    expect(await w.make({ promptId: foreignGrass })).toEqual(refused);
    const text = await w.store(new TextEncoder().encode("hello"), "text/plain");
    expect(await w.make({ paintedPhotoId: text })).toEqual(refused);
    expect(calls).toHaveLength(0);
    expect(await w.used()).toBe(0);
  });

  it("a painted copy adds the third image and the words", async () => {
    const w = await world();
    const calls = network();
    await w.register(w.painted);
    const r = await w.make({ paintedPhotoId: w.painted });
    expect(r.ok).toBe(true);
    const parts = calls[0].body.contents[0].parts;
    expect(parts).toHaveLength(4);
    expect(parts[2]).toEqual({ inline_data: { mime_type: "image/png", data: b64(PAINT) } });
    expect(parts[3]).toEqual({ text: promptFor("Pasadena", "olive and lime green", true) });
    expect(String(parts[3].text).endsWith(PAINTED_SUFFIX)).toBe(true);
    expect((await w.pictures())[0].painted).toBe(true);
  });

  it("an uploaded grass photo is read from storage, not the site", async () => {
    const w = await world();
    const own = await w.store(new Uint8Array([1, 2, 3]), "image/webp");
    await w.base.run((ctx) => ctx.db.patch(w.grass, { photoId: own, photoPath: undefined }));
    const calls = network();
    expect((await w.make()).ok).toBe(true);
    expect(calls[0].body.contents[0].parts[1]).toEqual({ inline_data: { mime_type: "image/webp", data: b64(new Uint8Array([1, 2, 3])) } });
  });

  it("16 MB source refused before any call; so is a source and painted copy over 12 MB together", async () => {
    const w = await world();
    const big = await w.store(16 * 1024 * 1024);
    const mid = await w.store(8 * 1024 * 1024);
    const paint = await w.store(5 * 1024 * 1024, "image/png");
    await w.base.run(async (ctx) => {
      const sheet = (await ctx.db.query("visitSheets").withIndex("by_opportunity", (q) => q.eq("opportunityId", w.project)).first())!;
      await ctx.db.patch(sheet._id, { areas: [area([w.photo, big, mid], [w.sectionPhoto])] });
    });
    await w.register(paint);
    const calls = network();
    expect(await w.make({ sourcePhotoId: big })).toEqual({ ok: false, error: TOO_LARGE });
    expect(await w.make({ sourcePhotoId: mid, paintedPhotoId: paint })).toEqual({ ok: false, error: TOO_LARGE });
    expect(TOO_LARGE).toBe("This photo is too large for an AI picture.");
    // The grass photo counts too: an uploaded one before any call, a product photo once it is fetched (and the count is given back).
    network(imageAnswer, new Uint8Array(5 * 1024 * 1024));
    expect(await w.make({ sourcePhotoId: mid })).toEqual({ ok: false, error: TOO_LARGE });
    const bigGrass = await w.store(5 * 1024 * 1024, "image/png");
    await w.base.run((ctx) => ctx.db.patch(w.grass, { photoId: bigGrass, photoPath: undefined }));
    expect(await w.make({ sourcePhotoId: mid })).toEqual({ ok: false, error: TOO_LARGE });
    expect(calls).toHaveLength(0);
    expect(await w.used()).toBe(0);
  });

  it("access: installer without the project and an outsider are refused", async () => {
    const w = await world();
    const calls = network();
    await expect(w.make({}, w.installer)).rejects.toThrow();
    await expect(w.make({}, w.outsider)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("painted copies", () => {
  it("only a painted copy registered by this person for this project is used", async () => {
    const w = await world();
    const calls = network();
    const refused = { ok: false, error: expect.any(String) };
    // Not registered.
    expect(await w.make({ paintedPhotoId: w.painted })).toEqual(refused);
    // Registered by someone else (an Admin, who can edit the project too).
    const byPm = await w.store(PAINT, "image/png");
    await w.register(byPm, w.admin);
    expect(await w.make({ paintedPhotoId: byPm })).toEqual(refused);
    // Registered for another project.
    const forOther = await w.store(PAINT, "image/png");
    await w.register(forOther, w.sales, w.otherId);
    expect(await w.make({ paintedPhotoId: forOther })).toEqual(refused);
    expect(calls).toHaveLength(0);
    // Registered by this person for this project.
    await w.register(w.painted);
    expect((await w.make({ paintedPhotoId: w.painted })).ok).toBe(true);
  });

  it("registering needs edit on the project, an image of at most 10 MB, and a file not registered before", async () => {
    const w = await world();
    await expect(w.register(w.painted, w.outsider)).rejects.toThrow();
    await expect(w.register(w.painted, w.installer)).rejects.toThrow();
    await expect(w.register(await w.store(new TextEncoder().encode("hi"), "text/plain"))).rejects.toThrow(/image/i);
    await expect(w.register(await w.store(11 * 1024 * 1024, "image/png"))).rejects.toThrow(/10 MB/);
    await w.register(w.painted);
    await expect(w.register(w.painted)).rejects.toThrow();
    await expect(w.register(w.painted, w.admin)).rejects.toThrow(/already/);
  });
});

describe("deleting an AI picture", () => {
  it("remove deletes the stored image and the row", async () => {
    const w = await world();
    network();
    const r = await w.make();
    if (!r.ok) throw new Error("not ok");
    const storageId = (await w.pictures())[0].storageId;
    await expect(w.installer.mutation(api.crm.aiPictures.remove, { id: r.id })).rejects.toThrow();
    await expect(w.outsider.mutation(api.crm.aiPictures.remove, { id: r.id })).rejects.toThrow();
    await w.sales.mutation(api.crm.aiPictures.remove, { id: r.id });
    expect(await w.pictures()).toHaveLength(0);
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(storageId)) !== null)).toBe(false);
    // The source photo stays.
    expect(await w.base.run(async (ctx) => (await ctx.storage.get(w.photo)) !== null)).toBe(true);
    // Deleting it again does nothing.
    await w.sales.mutation(api.crm.aiPictures.remove, { id: r.id });
  });
});
