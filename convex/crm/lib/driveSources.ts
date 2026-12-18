import type { Doc, Id, TableNames } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import type { Subfolder } from "./zohoDrive";

/* Every table that holds a project's uploads in Convex `_storage`, for the copy job (crm/driveCopy.ts, design 2026-12-18 section 7):
   where each file sits in the row (`storageFields`, a path such as "areas[].sections[].photoIds[]"), which project it belongs to
   (`projectOf`), which of the project folder's SUBFOLDERS it goes into, and the name it gets in WorkDrive. Read only: nothing here writes.
   Tables with storage but no project are in DRIVE_EXCLUDED; the schema test in CRM/tests/driveCopy.test.ts fails when a storage field is
   in neither, so a new upload field cannot be forgotten. Order matters a little: a file used in two places (a visit photo shown on a
   quote line) is queued once, by the first source that finds it, so the visit tables come first. */

type Opp = Id<"opportunities"> | null;

type Source<T extends TableNames> = {
  table: T;
  storageFields: string[];
  subfolder: Subfolder;
  /** A different subfolder for some fields (a quote's signature goes to Signatures, not Quotes). */
  fieldSubfolders?: Partial<Record<string, Subfolder>>;
  projectOf: (ctx: QueryCtx, doc: Doc<T>) => Promise<Opp>;
  /** The file's name in WorkDrive: its original name where the row keeps one, otherwise `<table>-<id tail>.<ext>`. */
  nameOf: (doc: Doc<T>, field: string, storageId: Id<"_storage">, contentType: string) => string;
};

export type DriveSource = {
  table: TableNames;
  storageFields: string[];
  subfolder: Subfolder;
  fieldSubfolders?: Partial<Record<string, Subfolder>>;
  projectOf: (ctx: QueryCtx, doc: Doc<TableNames>) => Promise<Opp>;
  nameOf: (doc: Doc<TableNames>, field: string, storageId: Id<"_storage">, contentType: string) => string;
};

const source = <T extends TableNames>(s: Source<T>): DriveSource => s as unknown as DriveSource;

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic", "image/heif": "heif",
  "image/svg+xml": "svg", "application/pdf": "pdf", "text/plain": "txt", "text/csv": "csv", "audio/webm": "webm", "audio/mpeg": "mp3", "audio/mp4": "m4a",
  "audio/ogg": "ogg", "audio/wav": "wav", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/zip": "zip",
};

/** An extension for a content type: the known ones, else a clean subtype ("x-foo" stays), else "bin". */
export function extOf(contentType: string): string {
  const type = contentType.split(";")[0].trim().toLowerCase();
  if (EXT[type]) return EXT[type];
  const sub = (type.split("/")[1] ?? "").replace(/[^a-z0-9-]/g, "");
  return sub && sub.length <= 10 ? sub : "bin";
}

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200).trim();

/** The original name (cleaned for WorkDrive, with an extension added when it has none), or `<table>-<last 8 of the storage id>.<ext>`. */
export function fileNameOf(original: string | undefined, table: string, storageId: Id<"_storage">, contentType: string): string {
  const name = original ? clean(original) : "";
  if (name) return /\.[a-z0-9]{1,8}$/i.test(name) ? name : `${name}.${extOf(contentType)}`;
  return `${table}-${storageId.slice(-8)}.${extOf(contentType)}`;
}

/** The storage ids at a path such as "attachments[].storageId" or "areas[].sections[].photoIds[]"; missing parts give none. */
export function storageAt(doc: unknown, path: string): Id<"_storage">[] {
  let here: unknown[] = [doc];
  for (const part of path.split(".")) {
    const many = part.endsWith("[]");
    const key = many ? part.slice(0, -2) : part;
    const next: unknown[] = [];
    for (const x of here) {
      if (!x || typeof x !== "object") continue;
      const v = (x as Record<string, unknown>)[key];
      if (many) { if (Array.isArray(v)) next.push(...v); } else if (v !== undefined && v !== null) next.push(v);
    }
    here = next;
  }
  return here.filter((x): x is Id<"_storage"> => typeof x === "string" && x.length > 0);
}

/** The `name` of the list entry holding this storage id (note attachments keep one). */
const nameInList = (list: { storageId: Id<"_storage">; name: string }[] | undefined, id: Id<"_storage">) => list?.find((a) => a.storageId === id)?.name;

const own = async (_ctx: QueryCtx, d: { opportunityId: Id<"opportunities"> }) => d.opportunityId;
const viaQuote = async (ctx: QueryCtx, quoteId: Id<"quotes">) => (await ctx.db.get(quoteId))?.opportunityId ?? null;
/** A forms project reaches the CRM project made from it by `opportunities.sourceProjectId` (D-040), as the CRM's visit pages read it. */
const viaFormsProject = async (ctx: QueryCtx, projectId: Id<"projects">) =>
  (await ctx.db.query("opportunities").withIndex("by_sourceProjectId", (q) => q.eq("sourceProjectId", projectId)).first())?._id ?? null;

const AREA_PHOTOS = ["areas[].photoIds[]", "areas[].sections[].photoIds[]"];

export const DRIVE_SOURCES: DriveSource[] = [
  // Visit photos first, so a photo also shown on a quote line or used for an AI picture lands in Visit photos.
  source({ table: "workAreas", storageFields: ["photoIds[]"], subfolder: "Visit photos", projectOf: (ctx, d) => viaFormsProject(ctx, d.projectId), nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "workAreas", id, ct) }),
  source({ table: "visitSnapshots", storageFields: ["workAreas[].photoIds[]"], subfolder: "Visit photos", projectOf: (ctx, d) => viaFormsProject(ctx, d.projectId), nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "visitSnapshots", id, ct) }),
  source({ table: "opportunityVisits", storageFields: AREA_PHOTOS, subfolder: "Visit photos", projectOf: own, nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "opportunityVisits", id, ct) }),
  source({ table: "visitSheets", storageFields: AREA_PHOTOS, subfolder: "Visit photos", projectOf: own, nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "visitSheets", id, ct) }),
  source({ table: "visitSheetSaves", storageFields: AREA_PHOTOS, subfolder: "Visit photos", projectOf: own, nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "visitSheetSaves", id, ct) }),

  source({ table: "opportunityFiles", storageFields: ["storageId"], subfolder: "Files", projectOf: own, nameOf: (d, _f, id, ct) => fileNameOf(d.name, "opportunityFiles", id, ct) }),
  source({
    table: "opportunities", storageFields: ["signedContractId", "invoiceId"], subfolder: "Files", projectOf: async (_ctx, d) => d._id,
    nameOf: (d, f, id, ct) => fileNameOf(f === "signedContractId" ? d.signedContractName : d.invoiceName, "opportunities", id, ct),
  }),
  source({ table: "opportunityNotes", storageFields: ["attachments[].storageId"], subfolder: "Files", projectOf: own, nameOf: (d, _f, id, ct) => fileNameOf(nameInList(d.attachments, id), "opportunityNotes", id, ct) }),
  source({ table: "progressUpdates", storageFields: ["attachments[].storageId"], subfolder: "Files", projectOf: own, nameOf: (d, _f, id, ct) => fileNameOf(nameInList(d.attachments, id), "progressUpdates", id, ct) }),
  source({
    table: "punchItems", storageFields: ["attachments[].storageId", "fixAttachments[].storageId"], subfolder: "Files", projectOf: own,
    nameOf: (d, f, id, ct) => fileNameOf(nameInList(f.startsWith("fix") ? d.fixAttachments : d.attachments, id), "punchItems", id, ct),
  }),

  source({
    table: "quotes", storageFields: ["introImageId", "signatureImageId", "countersignatureImageId", "depositProofId"], subfolder: "Quotes",
    fieldSubfolders: { signatureImageId: "Signatures", countersignatureImageId: "Signatures", depositProofId: "Receipts" },
    projectOf: async (_ctx, d) => d.opportunityId ?? null, nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "quotes", id, ct),
  }),
  source({
    table: "quoteLineItems", storageFields: ["imageId", "visitPhotoIds[]"], subfolder: "Quotes", fieldSubfolders: { "visitPhotoIds[]": "Visit photos" },
    projectOf: (ctx, d) => viaQuote(ctx, d.quoteId), nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "quoteLineItems", id, ct),
  }),
  source({ table: "quoteAttachments", storageFields: ["storageId"], subfolder: "Quotes", projectOf: (ctx, d) => viaQuote(ctx, d.quoteId), nameOf: (d, _f, id, ct) => fileNameOf(d.name, "quoteAttachments", id, ct) }),
  source({
    table: "quoteNotes", storageFields: ["attachmentId", "attachments[].storageId"], subfolder: "Quotes", projectOf: (ctx, d) => viaQuote(ctx, d.quoteId),
    nameOf: (d, f, id, ct) => fileNameOf(f === "attachmentId" ? d.attachmentName : nameInList(d.attachments, id), "quoteNotes", id, ct),
  }),

  source({
    table: "aiPictures", storageFields: ["storageId", "sourcePhotoId"], subfolder: "AI pictures", fieldSubfolders: { sourcePhotoId: "Visit photos" }, projectOf: own,
    nameOf: (d, f, id, ct) => (f === "storageId" ? fileNameOf(`AI ${d.grassName} ${id.slice(-8)}`, "aiPictures", id, ct) : fileNameOf(undefined, "aiPictures", id, ct)),
  }),
  source({ table: "aiPaintedUploads", storageFields: ["storageId"], subfolder: "AI pictures", projectOf: own, nameOf: (_d, _f, id, ct) => fileNameOf(undefined, "aiPaintedUploads", id, ct) }),

  source({ table: "signoffs", storageFields: ["signatureImageId"], subfolder: "Signatures", projectOf: own, nameOf: (d, _f, id, ct) => fileNameOf(d.signedBy ? `Sign-off ${d.signedBy}` : undefined, "signoffs", id, ct) }),
  source({ table: "jobSignatures", storageFields: ["imageId"], subfolder: "Signatures", projectOf: own, nameOf: (d, _f, id, ct) => fileNameOf(`Signature ${d.signedBy} ${id.slice(-8)}`, "jobSignatures", id, ct) }),
  source({ table: "jobExpenses", storageFields: ["receiptId"], subfolder: "Receipts", projectOf: own, nameOf: (d, _f, id, ct) => fileNameOf(d.name ? `Receipt ${d.name}` : undefined, "jobExpenses", id, ct) }),
];

/** Tables with storage ids that are not a project's uploads, so the copy job leaves them alone:
 *  - catalogueItems, grassPrompts, grassPhotoUploads, sitePlanAssets: a business's own price list, grass list and site plan item library.
 *  - quoteImageUploads: a business-wide register of quote pictures; the same files reach the project through quotes.introImageId and quoteLineItems.imageId.
 *  - clientNotes: a client's notes, with no project.
 *  - mailUploads: email compose attachments, deleted once sent or after 24 hours.
 *  - driveCopies: the copy queue itself. */
export const DRIVE_EXCLUDED: TableNames[] = ["catalogueItems", "grassPrompts", "grassPhotoUploads", "sitePlanAssets", "quoteImageUploads", "clientNotes", "mailUploads", "driveCopies"];

export const SOURCE_BY_TABLE: Partial<Record<string, DriveSource>> = Object.fromEntries(DRIVE_SOURCES.map((s) => [s.table, s]));

/** The subfolder for a field of a source. */
export const subfolderOf = (s: DriveSource, field: string): Subfolder => s.fieldSubfolders?.[field] ?? s.subfolder;
