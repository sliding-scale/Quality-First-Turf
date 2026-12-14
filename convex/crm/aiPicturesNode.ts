"use node";

import { Buffer } from "node:buffer";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { action, env } from "../_generated/server";
import { MAX_SENT, TOO_LARGE, makeArgs, type Prepared, type Refusal } from "./aiPictures";
import { ERRORS } from "./lib/aiPictureRules";
import { buildRequest, classify, geminiUrl, readImage, type InlineImage } from "./lib/gemini";

/* The call to Google Gemini for an AI picture (D-221), in the Node runtime: its memory (512 MiB, against 64 MiB in the default runtime)
   holds a 12 MB photo set as bytes, base64 and the JSON body at once, and Buffer encodes without a binary string. The checks, the
   day's count and the rows are in aiPictures.ts. The key (GEMINI_API_KEY) is read only here and never sent anywhere but Gemini. */

const TIMEOUT_MS = 60_000;
const PRODUCT_SITE = "https://launchpad.qualityfirstturf.com";

type Read = InlineImage & { bytes: number };

async function readStored(ctx: { storage: { get: (id: Id<"_storage">) => Promise<Blob | null> } }, id: Id<"_storage">): Promise<Read> {
  const blob = await ctx.storage.get(id);
  if (blob === null) throw new Error("file missing");
  return { mime: blob.type || "image/jpeg", bytes: blob.size, b64: Buffer.from(await blob.arrayBuffer()).toString("base64") };
}

async function readProductPhoto(path: string, signal: AbortSignal): Promise<Read> {
  const res = await fetch(`${PRODUCT_SITE}${path}`, { signal });
  if (!res.ok) throw new Error(`product photo ${res.status}`);
  // Only an image is sent: a login page or an error page from the site is refused before any call.
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!mime.startsWith("image/")) throw new Error("product photo is not an image");
  const buf = await res.arrayBuffer();
  return { mime, bytes: buf.byteLength, b64: Buffer.from(buf).toString("base64") };
}

/** Makes an AI picture of a visit photo with a grass, and keeps it. Answers with the exact text staff see when it cannot. */
export const make = action({
  args: makeArgs,
  handler: async (ctx, a): Promise<{ ok: true; id: Id<"aiPictures">; url: string } | Refusal> => {
    const p: Prepared | Refusal = await ctx.runQuery(internal.crm.aiPictures.prepare, a);
    if (!p.ok) return p;
    const key = env.GEMINI_API_KEY?.trim();
    if (!key) return { ok: false, error: ERRORS.notOn };
    const held: { ok: true; day: string } | { ok: false } = await ctx.runMutation(internal.crm.aiPictures.reserve, { businessId: p.businessId });
    if (!held.ok) return { ok: false, error: ERRORS.limit };

    // The count is given back only when the failure clearly cost nothing: before the request was sent, or a 4xx refusal. Once sent,
    // a timeout, a dropped connection, a 5xx or a failure after the answer keeps it, since Google may have billed the picture.
    const giveBack = async (error: string): Promise<Refusal> => {
      await ctx.runMutation(internal.crm.aiPictures.release, { businessId: p.businessId, day: held.day });
      return { ok: false, error };
    };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    let storageId: Id<"_storage"> | null = null;
    let id: Id<"aiPictures">;
    let sent = false;
    try {
      // Built in a block so the base64 copies of the files are dropped once the body string holds them.
      let body: string;
      {
        const grass = "storageId" in p.grass ? await readStored(ctx, p.grass.storageId) : await readProductPhoto(p.grass.path, abort.signal);
        // A product photo is counted once fetched (an uploaded one already was).
        if (!("storageId" in p.grass) && p.sentBytes + grass.bytes > MAX_SENT) return await giveBack(TOO_LARGE);
        const photo = await readStored(ctx, a.sourcePhotoId);
        const painted = a.paintedPhotoId ? await readStored(ctx, a.paintedPhotoId) : undefined;
        body = JSON.stringify(buildRequest({ photo, grass, painted, prompt: p.prompt }));
      }
      sent = true;
      const res = await fetch(geminiUrl(p.model), {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body,
        signal: abort.signal,
      });
      body = "";
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        console.warn(`Gemini answered ${res.status} for an AI picture`);
        if (res.status >= 500) return { ok: false, error: ERRORS.failed };
        return await giveBack(classify(res.status, json) === "not_enabled" ? ERRORS.notOn : ERRORS.failed);
      }
      const image = readImage(json);
      if (image === null) {
        console.warn("Gemini answered without an image for an AI picture");
        return await giveBack(ERRORS.failed);
      }
      storageId = await ctx.storage.store(new Blob([Buffer.from(image.b64, "base64")], { type: image.mime }));
      id = await ctx.runMutation(internal.crm.aiPictures.save, {
        businessId: p.businessId, opportunityId: a.opportunityId, eventId: a.eventId, areaId: a.areaId, ...(a.sectionId !== undefined ? { sectionId: a.sectionId } : {}),
        sourcePhotoId: a.sourcePhotoId, storageId, promptId: a.promptId, grassName: p.grassName, model: p.model, painted: a.paintedPhotoId !== undefined,
        createdByName: p.createdByName,
      });
    } catch (e) {
      console.warn(`An AI picture could not be made: ${e instanceof Error ? e.name : "error"}`);
      if (storageId) await ctx.storage.delete(storageId);
      return sent ? { ok: false, error: ERRORS.failed } : await giveBack(ERRORS.failed);
    } finally {
      clearTimeout(timer);
    }
    // Saved: from here nothing deletes the picture or gives back the count.
    return { ok: true, id, url: (await ctx.storage.getUrl(storageId).catch(() => null)) ?? "" };
  },
});
