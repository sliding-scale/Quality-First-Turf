/* The Google Gemini image request for AI grass pictures (D-221): the body sent, the image read back, and what a refusal means. Pure
   TypeScript, no database access and no network; crm/aiPictures.ts makes the call. */

export type InlineImage = { mime: string; b64: string };

export const geminiUrl = (model: string) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

const part = (i: InlineImage) => ({ inline_data: { mime_type: i.mime, data: i.b64 } });

/** The request body: the photo, the grass, the painted copy when there is one, then the words. */
export function buildRequest(a: { photo: InlineImage; grass: InlineImage; painted?: InlineImage; prompt: string }): object {
  return { contents: [{ parts: [part(a.photo), part(a.grass), ...(a.painted ? [part(a.painted)] : []), { text: a.prompt }] }] };
}

/** The first image in Gemini's answer, or null (a text-only answer, a safety block, anything unexpected). */
export function readImage(json: unknown): InlineImage | null {
  const candidates = (json as { candidates?: unknown } | null)?.candidates;
  if (!Array.isArray(candidates)) return null;
  for (const c of candidates) {
    const parts = (c as { content?: { parts?: unknown } } | null)?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const p of parts) {
      const d = (p as { inlineData?: { mimeType?: unknown; data?: unknown }; inline_data?: { mime_type?: unknown; data?: unknown } } | null) ?? {};
      const mime = d.inlineData?.mimeType ?? d.inline_data?.mime_type;
      const data = d.inlineData?.data ?? d.inline_data?.data;
      if (typeof mime === "string" && mime.startsWith("image/") && typeof data === "string" && data.length > 0) return { mime, b64: data };
    }
  }
  return null;
}

/** Pictures are not switched on when the key's project cannot pay or the key is wrong: 402 and 403 (billing, credit), a 429
 *  RESOURCE_EXHAUSTED about quota, billing, plan or prepayment (what Google answers with billing off), and a 400 INVALID_ARGUMENT about
 *  the API key. A plain rate limit (429 without those words) and anything else failed. */
export function classify(status: number, json: unknown): "not_enabled" | "failed" {
  if (status === 402 || status === 403) return "not_enabled";
  const err = (json as { error?: { status?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.status === "string" ? err.status : "";
  const message = typeof err?.message === "string" ? err.message.toLowerCase() : "";
  if (status === 429 && code === "RESOURCE_EXHAUSTED" && /quota|billing|plan|prepay/.test(message)) return "not_enabled";
  if (status === 400 && code === "INVALID_ARGUMENT" && message.includes("api key")) return "not_enabled";
  return "failed";
}
