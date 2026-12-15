/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { DEFAULT_DAILY_LIMIT, DEFAULT_MODEL, ERRORS, MODELS, PAINTED_SUFFIX, PROMPT_TEMPLATE, STARTER_GRASSES, promptFor } from "../../convex/crm/lib/aiPictureRules";
import { productPhotoPath } from "../../convex/shared/productPhotos";
import { NOW, seeded } from "./pipelineSeed";

/* AI grass pictures, settings side: the grass list (Settings > AI pictures), the model and daily limit, and the prompt text. */

async function world() {
  const w = await seeded();
  const list = (who = w.sales) => who.query(api.crm.aiPrompts.list, { businessId: w.qft });
  const ensure = (who = w.sales) => who.mutation(api.crm.aiPrompts.ensureStarter, { businessId: w.qft, now: NOW });
  const save = (over: Record<string, unknown> = {}, who = w.admin) => who.mutation(api.crm.aiPrompts.save, { businessId: w.qft, name: "Test grass", look: "bright green", active: true, ...over } as never);
  return { ...w, list, ensure, save };
}

describe("ai picture rules", () => {
  it("promptFor fills the grass and look, and appends the painted suffix", () => {
    const plain = promptFor("Pasadena", "olive and lime green", false);
    expect(plain).toContain("(Pasadena, olive and lime green)");
    expect(plain).not.toContain("{grass}");
    expect(plain).not.toContain("{look}");
    expect(plain).not.toContain("magenta");
    expect(promptFor("Pasadena", "olive and lime green", true)).toBe(`${plain} ${PAINTED_SUFFIX}`);
    expect(PAINTED_SUFFIX).toBe("The third image is the same photo with the part to change tinted magenta: change only that part.");
    expect(PROMPT_TEMPLATE.startsWith("Edit the first photo.")).toBe(true);
  });

  it("keeps the photo's own shadows and light on the new turf (D-228)", () => {
    expect(PROMPT_TEMPLATE).toContain("every shadow that falls across the lawn now");
    expect(PROMPT_TEMPLATE).toContain("Do not add, remove, move or soften any shadow.");
    expect(PROMPT_TEMPLATE).toContain("not its lighting or angle");
    expect(PROMPT_TEMPLATE).not.toContain("natural daylight");
  });

  it("an empty look leaves no stray comma", () => {
    expect(promptFor("Pasadena", "", false)).toContain("(Pasadena)");
  });

  it("models, defaults and error texts", () => {
    expect(DEFAULT_MODEL).toBe("gemini-3.1-flash-image");
    expect([...MODELS]).toEqual(["gemini-3.1-flash-image", "gemini-3-pro-image"]);
    expect(DEFAULT_DAILY_LIMIT).toBe(50);
    expect(ERRORS).toEqual({
      notOn: "AI pictures aren't switched on yet.",
      limit: "Today's AI pictures are used up. Ask the office.",
      failed: "The picture could not be made. Try again.",
    });
  });

  it("there is one starter grass per product, with a look", () => {
    expect(STARTER_GRASSES).toHaveLength(25);
    for (const g of STARTER_GRASSES) {
      expect(productPhotoPath(g.name)).not.toBeNull();
      expect(g.look.length).toBeGreaterThan(0);
      expect(g.look.length).toBeLessThanOrEqual(200);
    }
    expect(new Set(STARTER_GRASSES.map((g) => g.name)).size).toBe(25);
  });
});

describe("grass prompts", () => {
  it("the starter list is added once with the product photo paths", async () => {
    const w = await world();
    await w.ensure();
    const rows = await w.list();
    expect(rows.map((r) => r.name)).toEqual(STARTER_GRASSES.map((g) => g.name));
    for (const r of rows) {
      expect(r.active).toBe(true);
      expect(r.photoPath).toBe(productPhotoPath(r.name));
      expect(r.photoUrl).toBe(productPhotoPath(r.name));
    }
    await w.ensure();
    expect((await w.list()).length).toBe(25);
    for (const r of rows) await w.admin.mutation(api.crm.aiPrompts.remove, { id: r._id });
    await w.ensure();
    expect(await w.list()).toEqual([]);
  });

  it("list is open to staff of the business, closed to another business", async () => {
    const w = await world();
    await w.ensure();
    expect((await w.list(w.installer)).length).toBe(25);
    await expect(w.list(w.outsider)).rejects.toThrow();
    await expect(w.outsider.mutation(api.crm.aiPrompts.ensureStarter, { businessId: w.qft, now: NOW })).rejects.toThrow();
  });

  it("only settings edit saves or removes", async () => {
    const w = await world();
    await expect(w.save({}, w.sales)).rejects.toThrow();
    await expect(w.save({}, w.outsider)).rejects.toThrow();
    const id = await w.save();
    expect((await w.list()).map((r) => r.name)).toEqual(["Test grass"]);
    await expect(w.sales.mutation(api.crm.aiPrompts.remove, { id })).rejects.toThrow();
    await expect(w.outsider.mutation(api.crm.aiPrompts.remove, { id })).rejects.toThrow();
    await w.admin.mutation(api.crm.aiPrompts.remove, { id });
    expect(await w.list()).toEqual([]);
  });

  it("save checks the name and look lengths", async () => {
    const w = await world();
    await expect(w.save({ name: "  " })).rejects.toThrow();
    await expect(w.save({ name: "x".repeat(61) })).rejects.toThrow();
    await expect(w.save({ look: "x".repeat(201) })).rejects.toThrow();
    await w.save({ name: "x".repeat(60), look: "x".repeat(200) });
  });

  it("save edits a row and keeps its position", async () => {
    const w = await world();
    const a = await w.save({ name: "A" });
    const b = await w.save({ name: "B" });
    await w.save({ id: a, name: "A2", active: false });
    const rows = await w.list();
    expect(rows.map((r) => r.name)).toEqual(["A2", "B"]);
    expect(rows[0]._id).toBe(a);
    expect(rows[1]._id).toBe(b);
    expect(rows[0].active).toBe(false);
  });

  describe("photo", () => {
    const raw = (w: Awaited<ReturnType<typeof world>>, type = "image/png", bytes = 100) => w.base.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)], { type })));
    const register = (w: Awaited<ReturnType<typeof world>>, storageId: unknown, who = w.admin, businessId: unknown = w.qft) =>
      who.mutation(api.crm.aiPrompts.registerGrassPhoto, { businessId, storageId } as never);
    /** Uploads a grass photo and registers it, as the Settings page does. */
    const store = async (w: Awaited<ReturnType<typeof world>>, type = "image/png", bytes = 100) => {
      const id = await raw(w, type, bytes);
      await register(w, id);
      return id;
    };
    const exists = (w: Awaited<ReturnType<typeof world>>, id: never) => w.base.run(async (ctx) => (await ctx.db.system.get(id)) !== null);

    it("an uploaded photo is listed by its storage URL and replaces the product path", async () => {
      const w = await world();
      await w.ensure();
      const pasadena = (await w.list()).find((r) => r.name === "Pasadena")!;
      const photo = await store(w);
      await w.save({ id: pasadena._id, name: "Pasadena", look: "x", photoId: photo });
      const after = (await w.list()).find((r) => r.name === "Pasadena")!;
      expect(after.photoId).toBe(photo);
      expect(after.photoUrl).not.toBeNull();
      expect(after.photoUrl).not.toBe(productPhotoPath("Pasadena"));
    });

    it("an edit without photoId keeps the photo; removePhoto deletes the file", async () => {
      const w = await world();
      const photo = await store(w);
      const id = await w.save({ photoId: photo });
      await w.save({ id, name: "Renamed" });
      expect((await w.list())[0].photoId).toBe(photo);
      await w.save({ id, removePhoto: true });
      expect((await w.list())[0].photoId).toBeUndefined();
      expect(await exists(w, photo as never)).toBe(false);
    });

    it("refuses a non-image, a big file and a file another row uses", async () => {
      const w = await world();
      await expect(register(w, await raw(w, "application/pdf"))).rejects.toThrow(/image/i);
      await expect(register(w, await raw(w, "image/png", 10 * 1024 * 1024 + 1))).rejects.toThrow(/10 MB/);
      const photo = await store(w);
      await w.save({ name: "A", photoId: photo });
      await expect(w.save({ name: "B", photoId: photo })).rejects.toThrow(/already/i);
    });

    it("only a photo registered by this person for this business is taken, so a visit photo can never be deleted through a grass", async () => {
      const w = await world();
      // Someone's visit photo (any file never registered as a grass photo).
      const visitPhoto = await raw(w, "image/jpeg");
      await expect(w.save({ photoId: visitPhoto })).rejects.toThrow(/upload/i);
      const id = await w.save({ name: "A" });
      await expect(w.save({ id, name: "A", photoId: visitPhoto })).rejects.toThrow(/upload/i);
      // Registered by another person, or for another business.
      const byOther = await raw(w);
      await w.base.run(async (ctx) => {
        const other = (await ctx.db.query("users").collect()).find((u) => u.name === "Sam Sales")!;
        await ctx.db.insert("grassPhotoUploads", { storageId: byOther, userId: other._id, businessId: w.qft, createdAt: NOW });
      });
      await expect(w.save({ photoId: byOther })).rejects.toThrow(/upload/i);
      const forOther = await raw(w);
      await w.base.run(async (ctx) => {
        const admin = (await ctx.db.query("users").collect()).find((u) => u.email === "admin-test@example.com")!;
        await ctx.db.insert("grassPhotoUploads", { storageId: forOther, userId: admin._id, businessId: w.other, createdAt: NOW });
      });
      await expect(w.save({ photoId: forOther })).rejects.toThrow(/upload/i);
      // Removing the grass leaves those files alone.
      await w.admin.mutation(api.crm.aiPrompts.remove, { id });
      expect(await exists(w, visitPhoto as never)).toBe(true);
    });

    it("registering needs settings edit, an image of at most 10 MB, and a file not registered or used before", async () => {
      const w = await world();
      const photo = await raw(w);
      await expect(register(w, photo, w.sales)).rejects.toThrow();
      await expect(register(w, photo, w.outsider)).rejects.toThrow();
      await register(w, photo);
      await expect(register(w, photo)).rejects.toThrow(/already/i);
      // A file already in use elsewhere (an AI picture or a painted copy) cannot be registered.
      const painted = await raw(w);
      await w.base.run(async (ctx) => {
        const user = (await ctx.db.query("users").first())!._id;
        await ctx.db.insert("aiPaintedUploads", { storageId: painted, userId: user, opportunityId: w.project, createdAt: NOW });
      });
      await expect(register(w, painted)).rejects.toThrow(/already/i);
    });

    it("replacing or removing a photo drops its registration too", async () => {
      const w = await world();
      const photo = await store(w);
      const id = await w.save({ photoId: photo });
      await w.save({ id, photoId: await store(w) });
      const left = await w.base.run((ctx) => ctx.db.query("grassPhotoUploads").collect());
      expect(left.map((r) => r.storageId)).not.toContain(photo);
      expect(await exists(w, photo as never)).toBe(false);
      // A grass whose photo was set without a registration (before it existed) keeps that file when removed.
      const legacy = await raw(w);
      const old = await w.save({ name: "Legacy" });
      await w.base.run((ctx) => ctx.db.patch(old, { photoId: legacy }));
      await w.admin.mutation(api.crm.aiPrompts.remove, { id: old });
      expect(await exists(w, legacy as never)).toBe(true);
    });
  });
});

describe("ai picture settings", () => {
  const settings = (w: Awaited<ReturnType<typeof world>>, who = w.sales) => who.query(api.crm.aiPrompts.settings, { businessId: w.qft });
  const saveSettings = (w: Awaited<ReturnType<typeof world>>, over: Record<string, unknown> = {}, who = w.admin) =>
    who.mutation(api.crm.aiPrompts.saveSettings, { businessId: w.qft, model: "gemini-3-pro-image", dailyLimit: 20, ...over } as never);

  it("defaults when nothing is saved", async () => {
    const w = await world();
    expect(await settings(w)).toEqual({ model: DEFAULT_MODEL, dailyLimit: DEFAULT_DAILY_LIMIT, usedToday: 0 });
    await expect(settings(w, w.outsider)).rejects.toThrow();
  });

  it("saves the model and limit; only settings edit may", async () => {
    const w = await world();
    await expect(saveSettings(w, {}, w.sales)).rejects.toThrow();
    await expect(saveSettings(w, {}, w.outsider)).rejects.toThrow();
    await saveSettings(w);
    expect(await settings(w)).toEqual({ model: "gemini-3-pro-image", dailyLimit: 20, usedToday: 0 });
    await saveSettings(w, { dailyLimit: 0 });
    expect((await settings(w)).dailyLimit).toBe(0);
    await saveSettings(w, { dailyLimit: 500 });
  });

  it("rejects an unknown model and a limit out of range", async () => {
    const w = await world();
    await expect(saveSettings(w, { model: "gemini-9" })).rejects.toThrow();
    await expect(saveSettings(w, { dailyLimit: 501 })).rejects.toThrow();
    await expect(saveSettings(w, { dailyLimit: -1 })).rejects.toThrow();
    await expect(saveSettings(w, { dailyLimit: 1.5 })).rejects.toThrow();
    await expect(saveSettings(w, { dailyLimit: Number.NaN })).rejects.toThrow();
  });
});
