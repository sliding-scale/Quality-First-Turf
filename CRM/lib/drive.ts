"use client";

/* The WorkDrive page's door to api.crm.drive.* (spec 2026-12-18-zoho-mail-workdrive, section 5): the signed-in person's own WorkDrive, read
   live. Reads are actions, so the listing hook keeps its own loading and error state; nothing here is stored. File links from `fileLink` are
   one-use and last 60 seconds: open them at once, never keep them. */

import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { DRIVE_MAX_BYTES } from "@/convex/crm/lib/zohoDrive";
import { failure } from "./pipeline";

export { DRIVE_MAX_BYTES };
export type DriveItem = FunctionReturnType<typeof api.crm.drive.folder>["items"][number];
export type DriveCrumb = { id: string; name: string };
/** What the browser shows for one place: its items, the path to it and its WorkDrive link. `folderId` is unset where nothing can be added
 *  (the Shared list of team folders). */
export type DriveListing = { folderId?: string; items: DriveItem[]; breadcrumbs: DriveCrumb[]; hasMore: boolean; webUrl: string };

/** Where a browser starts: the person's My files, the team folders they belong to, or one folder (a project's, in Task 9). */
export type DriveRoot = { kind: "my" } | { kind: "shared" } | { kind: "folder"; folderId: string };

const FAILED = "WorkDrive could not be reached. Try again.";

/** "250 MB", for the over-cap prompt. */
export const DRIVE_MAX_LABEL = `${Math.round(DRIVE_MAX_BYTES / 1024 / 1024)} MB`;

type Loaded = { key: string; data?: DriveListing; error?: string };

/** One page of `root`, or of `folderId` inside it. While a new place loads, `data` is undefined (a skeleton shows); a reload of the same place
 *  keeps the old rows on screen. */
export function useDriveListing(root: DriveRoot, folderId: string | null, page: number) {
  const myRoot = useAction(api.crm.drive.myRoot);
  const shared = useAction(api.crm.drive.shared);
  const folder = useAction(api.crm.drive.folder);
  const at = folderId ?? (root.kind === "folder" ? root.folderId : null);
  const key = JSON.stringify([root.kind, at, page]);
  const [state, setState] = useState<Loaded | null>(null);
  const [nonce, setNonce] = useState(0);
  const run = async (): Promise<DriveListing> => {
    if (at) return await folder({ folderId: at, page });
    if (root.kind === "shared") {
      const r = await shared({});
      return { items: r.items, breadcrumbs: [], hasMore: false, webUrl: r.webUrl };
    }
    return await myRoot({ page });
  };
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    let live = true;
    runRef.current().then(
      (data) => { if (live) setState({ key, data }); },
      (e: unknown) => { if (live) setState((s) => ({ key, data: s?.key === key ? s.data : undefined, error: failure(e, FAILED) })); },
    );
    return () => {
      live = false;
    };
  }, [key, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const mine = state && state.key === key ? state : null;
  return { data: mine?.data, error: mine?.error, loading: !mine || (mine.data === undefined && !mine.error), reload };
}

export function useDriveActions() {
  return {
    newFolder: useAction(api.crm.drive.newFolder),
    rename: useAction(api.crm.drive.rename),
    trash: useAction(api.crm.drive.trash),
    upload: useAction(api.crm.drive.upload),
    fileLink: useAction(api.crm.drive.fileLink),
    uploadUrl: useMutation(api.crm.drive.uploadUrl),
    registerUpload: useMutation(api.crm.drive.registerUpload),
  };
}

/** Images and PDFs preview in Launchpad; everything else opens in WorkDrive. */
export function previewKind(item: DriveItem): "image" | "pdf" | null {
  if (item.kind !== "file") return null;
  const mime = item.mime.toLowerCase();
  const ext = item.name.toLowerCase().split(".").pop() ?? "";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].includes(ext)) return "image";
  return null;
}

/** The icon for a row. There is no folder icon in the set, so folders use the tray. */
export function itemIcon(item: DriveItem): string {
  if (item.kind === "folder") return "inbox";
  const kind = previewKind(item);
  return kind === "pdf" ? "pdf" : kind === "image" ? "image" : "file";
}
