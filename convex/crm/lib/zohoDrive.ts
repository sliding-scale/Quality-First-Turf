import { ZohoAuthError, ZohoError, ZohoRateLimitError, parseZohoJson } from "./zohoMail";

/* Live Zoho WorkDrive calls for one person. Pure fetch wrappers: the caller gives the API root (driveBase), the download root (driveDownloadBase)
   and the person's own access token. Nothing here reads the database, and no error message carries the token.
   WorkDrive speaks JSON:API: { data: {...} | [...] }, errors as { errors: [{ id, title }] }. */

/** Zoho's single-request upload takes files up to 250 MB (Upload File page; larger needs its chunked upload). Over this, the CRM offers "Upload in WorkDrive". */
export const DRIVE_MAX_BYTES = 250 * 1024 * 1024;
/** WorkDrive lists at most 50 a page with offset paging. */
export const DRIVE_PAGE = 50;

export type D = { base: string; download: string; token: string };
export type DriveItem = { id: string; name: string; kind: "folder" | "file"; size: number; modifiedAt: number; modifiedBy: string; mime: string; webUrl: string };

/** WorkDrive refused this person (R008, 403): the folder or file is not theirs to reach. */
export class DriveAccessError extends ZohoError {}
/** A file or folder with that name is already there (409, R002). */
export class DriveExistsError extends ZohoError {}
/** The person is already a member of that team folder (R215, "Resource owned by user or already shared to user"). */
export class DriveAlreadySharedError extends ZohoError {}

const enc = encodeURIComponent;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function fail(status: number, body: unknown): never {
  const first = isRecord(body) && Array.isArray(body.errors) && isRecord(body.errors[0]) ? body.errors[0] : null;
  const code = first && typeof first.id === "string" ? first.id : "";
  const title = first && typeof first.title === "string" && first.title ? first.title : `WorkDrive request failed (${status}).`;
  if (status === 429) throw new ZohoRateLimitError("WorkDrive is limiting requests. Try again in a minute.");
  if (status === 401) throw new ZohoAuthError("Zoho refused the token.", 401);
  if (code === "R215") throw new DriveAlreadySharedError(title, 409);
  if (status === 403 || code === "R008") throw new DriveAccessError(title, 403);
  if (status === 409 || code === "R002") throw new DriveExistsError(title, 409);
  throw new ZohoError(title, status >= 400 ? status : 502);
}

async function read(res: Response): Promise<unknown> {
  const text = await res.text();
  let body: unknown = {};
  if (text) {
    try {
      body = parseZohoJson(text);
    } catch {
      body = {};
    }
  }
  if (!res.ok || (isRecord(body) && Array.isArray(body.errors) && body.errors.length > 0)) fail(res.status, body);
  return body;
}

async function call(d: D, method: string, url: string, body?: unknown): Promise<unknown> {
  if (!url.startsWith("https://")) throw new ZohoError("Refusing a WorkDrive request that is not https.", 400);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Zoho-oauthtoken ${d.token}`, Accept: "application/vnd.api+json", ...(body === undefined ? {} : { "Content-Type": "application/vnd.api+json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return await read(res);
}

const withQuery = (url: string, q: Record<string, string>) => {
  const u = new URL(url);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return u.toString();
};

const dataOf = (body: unknown): unknown => (isRecord(body) && "data" in body ? body.data : body);
const rows = (body: unknown): unknown[] => { const d = dataOf(body); return Array.isArray(d) ? d : d ? [d] : []; };
const hasNext = (body: unknown): boolean | null => {
  const c = isRecord(body) && isRecord(body.links) && isRecord(body.links.cursor) ? body.links.cursor : null;
  return c && typeof c.has_next === "boolean" ? c.has_next : null;
};

/** No MIME type comes back from WorkDrive, only the extension; this is enough for icons and the inline viewer's allow-list. */
const MIME: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", heic: "image/heic", svg: "image/svg+xml",
  txt: "text/plain", csv: "text/csv", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", zip: "application/zip", mp4: "video/mp4", mov: "video/quicktime", dwg: "image/vnd.dwg",
};
export const mimeOf = (name: string) => MIME[(name.split(".").pop() ?? "").toLowerCase()] ?? "application/octet-stream";

export function readItem(x: unknown): DriveItem | null {
  if (!isRecord(x) || (typeof x.id !== "string" && typeof x.id !== "number")) return null;
  const a = isRecord(x.attributes) ? x.attributes : {};
  const name = typeof a.name === "string" ? a.name : typeof a.display_html_name === "string" ? a.display_html_name : "Untitled";
  const folder = a.is_folder === true || a.type === "folder" || x.type === "teamfolders" || x.type === "workspaces";
  const storage = isRecord(a.storage_info) ? a.storage_info : {};
  return {
    id: String(x.id), name, kind: folder ? "folder" : "file",
    size: folder ? 0 : Number(storage.size_in_bytes) || 0,
    modifiedAt: Number(a.modified_time_in_millisecond) || Number(a.created_time_in_millisecond) || 0,
    modifiedBy: typeof a.modified_by === "string" ? a.modified_by : typeof a.created_by === "string" ? a.created_by : "",
    mime: folder ? "" : mimeOf(name),
    webUrl: typeof a.permalink === "string" && a.permalink.startsWith("https://") ? a.permalink : "",
  };
}

const items = (body: unknown) => rows(body).map(readItem).filter((x): x is DriveItem => x !== null);
const page = (body: unknown, offset: number) => { const list = items(body); return { items: list, hasMore: hasNext(body) ?? list.length >= DRIVE_PAGE, offset }; };

/** One page (1-based) of a folder or team folder. */
export async function listFolder(d: D, folderId: string, pageNo: number) {
  const offset = (Math.max(1, Math.floor(pageNo)) - 1) * DRIVE_PAGE;
  return page(await call(d, "GET", withQuery(`${d.base}/files/${enc(folderId)}/files`, { "page[limit]": String(DRIVE_PAGE), "page[offset]": String(offset), sort: "name" })), offset);
}

/** One page of the person's My Folders (Zoho: GET /privatespace/{id}/files). */
export async function listPrivate(d: D, privateSpaceId: string, pageNo: number) {
  const offset = (Math.max(1, Math.floor(pageNo)) - 1) * DRIVE_PAGE;
  return page(await call(d, "GET", withQuery(`${d.base}/privatespace/${enc(privateSpaceId)}/files`, { "page[limit]": String(DRIVE_PAGE), "page[offset]": String(offset), sort: "name" })), offset);
}

/** The id of this person's My Folders (private space) in the team (ruling R19). WorkDrive's documented route is GET /teams/{team}/currentuser
 *  for the person's team member id, then GET /users/{member}/privatespace. If that route is refused as unknown (404 or 400), or gives no
 *  id, the older GET /teams/{team}/privatespace is tried. Other errors (401, 403, 429, 5xx) are thrown as they are. "" when neither gives an id.
 *  Unconfirmed against real Zoho: first item on the user's Zoho check. */
/** One GET to WorkDrive, the way every WorkDrive call is made (it answers 415 to a request that does not ask for JSON:API). Returns the body's rows. */
export async function driveRows(d: D, url: string): Promise<unknown[]> {
  return rows(await call(d, "GET", url));
}

export async function privateSpaceIdOf(d: D, teamId: string): Promise<string> {
  const idOf = (x: unknown) => (isRecord(x) && (typeof x.id === "string" || typeof x.id === "number") ? String(x.id) : "");
  try {
    const member = idOf(rows(await call(d, "GET", `${d.base}/teams/${enc(teamId)}/currentuser`))[0]);
    if (member) {
      const id = idOf(rows(await call(d, "GET", `${d.base}/users/${enc(member)}/privatespace`))[0]);
      if (id) return id;
    }
  } catch (e) {
    if (!(e instanceof ZohoError) || e instanceof ZohoAuthError || e instanceof ZohoRateLimitError || e instanceof DriveAccessError) throw e;
    if (e.status !== 404 && e.status !== 400) throw e;
  }
  return idOf(rows(await call(d, "GET", `${d.base}/teams/${enc(teamId)}/privatespace`))[0]);
}

/** The team folders this person can open. */
export async function teamFoldersOf(d: D, teamId: string) {
  return items(await call(d, "GET", withQuery(`${d.base}/teams/${enc(teamId)}/teamfolders`, { "page[limit]": String(DRIVE_PAGE), "page[offset]": "0" })));
}

/** Every name in a folder, for the name-clash check before an upload (cursor paging, up to 5,000 entries). */
export async function namesIn(d: D, folderId: string): Promise<Set<string>> {
  const out = new Set<string>();
  let next = "0";
  for (let i = 0; i < 5 && next; i++) {
    const body = await call(d, "GET", withQuery(`${d.base}/files/${enc(folderId)}/files`, { "page[next]": next, "fields[files]": "name" }));
    for (const r of rows(body)) {
      const a = isRecord(r) && isRecord(r.attributes) ? r.attributes : {};
      if (typeof a.name === "string") out.add(a.name.toLowerCase());
    }
    const link = isRecord(body) && isRecord(body.links) && isRecord(body.links.cursor) && typeof body.links.cursor.next === "string" ? body.links.cursor.next : "";
    next = hasNext(body) ? (link ? (new URL(link).searchParams.get("page[next]") ?? "") : "") : "";
  }
  return out;
}

/** One file's or folder's details: name, parent, permalink. */
export async function fileInfo(d: D, id: string): Promise<DriveItem & { parentId: string }> {
  const body = await call(d, "GET", `${d.base}/files/${enc(id)}`);
  const raw = rows(body)[0];
  const item = readItem(raw);
  if (!item) throw new ZohoError("WorkDrive did not describe that item.", 502);
  const a = isRecord(raw) && isRecord(raw.attributes) ? raw.attributes : {};
  return { ...item, parentId: typeof a.parent_id === "string" ? a.parent_id : "" };
}

export async function createFolder(d: D, parentId: string, name: string) {
  const item = items(await call(d, "POST", `${d.base}/files`, { data: { type: "files", attributes: { name, parent_id: parentId } } }))[0];
  if (!item) throw new ZohoError("WorkDrive did not return the new folder.", 502);
  return item;
}

export async function rename(d: D, id: string, name: string) {
  await call(d, "PATCH", `${d.base}/files/${enc(id)}`, { data: { type: "files", attributes: { name } } });
}

/** Moves to WorkDrive's Trash (status 51); nothing is deleted for good. */
export async function trash(d: D, ids: string[]) {
  await call(d, "PATCH", `${d.base}/files`, { data: ids.map((id) => ({ type: "files", id, attributes: { status: "51" } })) });
}

/** Uploads one file (POST /upload, multipart: parent_id, filename, override-name-exist, content). `overrideName` false never replaces an existing file.
 *  The Blob is handed to fetch as it is (no copy into an ArrayBuffer here), so the runtime can stream it. */
export async function uploadFile(d: D, folderId: string, name: string, blob: Blob, opts: { overrideName: boolean }): Promise<string> {
  const form = new FormData();
  form.append("parent_id", folderId);
  form.append("filename", enc(name));
  form.append("override-name-exist", opts.overrideName ? "true" : "false");
  form.append("content", blob, name);
  const res = await fetch(`${d.base}/upload`, { method: "POST", headers: { Authorization: `Zoho-oauthtoken ${d.token}`, Accept: "application/json" }, body: form });
  const r = rows(await read(res))[0];
  const a = isRecord(r) && isRecord(r.attributes) ? r.attributes : {};
  const id = typeof a.resource_id === "string" ? a.resource_id : isRecord(r) && typeof r.id === "string" ? r.id : "";
  if (!id) throw new ZohoError("WorkDrive did not confirm the upload.", 502);
  return id;
}

/** The raw download response, for streaming. Never parsed. */
export async function downloadStream(d: D, fileId: string): Promise<Response> {
  const res = await fetch(`${d.download}/${enc(fileId)}`, { headers: { Authorization: `Zoho-oauthtoken ${d.token}` } });
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 401) throw new ZohoAuthError("Zoho refused the token.", 401);
    if (res.status === 403) throw new DriveAccessError("WorkDrive refused the file.", 403);
    throw new ZohoError(`WorkDrive could not give the file (${res.status}).`, res.status);
  }
  return res;
}

/** "plan.pdf" taken: "plan (2).pdf", then (3)... The first free name, case ignored as WorkDrive does. */
export function keepBothName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} (${Date.now()})${ext}`;
}

/** WorkDrive's role ids for team folder members (Team Folder Members page): 1 Admin, 2 Organizer, 5 Editor, 6 Commenter, 34 Viewer. */
export const DRIVE_EDITOR_ROLE = "5";

/** Creates a private team folder in the team (Create Team Folder: POST /teamfolders, parent_id is the team id). Returns its id. */
export async function createTeamFolder(d: D, teamId: string, name: string): Promise<string> {
  const body = await call(d, "POST", `${d.base}/teamfolders`, { data: { type: "teamfolders", attributes: { name, parent_id: teamId, is_public_within_team: false, description: "Project folders made by Launchpad." } } });
  const r = rows(body)[0];
  const id = isRecord(r) && (typeof r.id === "string" || typeof r.id === "number") ? String(r.id) : "";
  if (!id) throw new ZohoError("WorkDrive did not return the new team folder.", 502);
  return id;
}

/** Adds a person (by their Zoho email) to a team folder (Team Folder Members: POST /members, shared_type "workspace").
 *  Someone who is already a member (R215, or a 409) counts as added. */
export async function addTeamFolderMember(d: D, teamFolderId: string, email: string, roleId: string): Promise<"added" | "already"> {
  try {
    await call(d, "POST", `${d.base}/members`, { data: { type: "members", attributes: { resource_id: teamFolderId, email_id: email, shared_type: "workspace", role_id: roleId } } });
    return "added";
  } catch (e) {
    if (e instanceof DriveAlreadySharedError || e instanceof DriveExistsError) return "already";
    throw e;
  }
}

/** The folders made inside every project folder (design 2026-12-18 section 6), in this order. The copy job (Task 10) files uploads into them. */
export const SUBFOLDERS = ["Files", "Quotes", "Visit photos", "Site plan", "AI pictures", "Signatures", "Receipts"] as const;
export type Subfolder = (typeof SUBFOLDERS)[number];
