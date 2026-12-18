"use client";

/* Project folders in WorkDrive (spec 2026-12-18-zoho-mail-workdrive, sections 5 and 6): the WorkDrive section on a project's Files tab and the
   Projects tab of the WorkDrive page. `projectDrive.ensure` (checked against the project's own access rules) finds or makes the project's folder
   with the person's own Zoho login, and the folder is then browsed with drive-browser.tsx. Not connected, not set up, or not let in by
   WorkDrive: a calm note, never an error toast (Review Focus 5). */

import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useKept, type BusinessDoc } from "@/lib/clients";
import { quoteDate } from "@/lib/format";
import { failure } from "@/lib/pipeline";
import { pipelineLabel } from "@/convex/crm/lib/stages";
import { DriveBrowser } from "./drive-browser";
import { Icon } from "./icon";
import { DriveProjectsSkeleton, DriveRowsSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

type Ensured = FunctionReturnType<typeof api.crm.projectDrive.ensure>;

/** The project's folder, found or made once per opening. `retry` asks again (after an error or a setup). */
function useProjectFolder(opportunityId: Id<"opportunities">) {
  const ensure = useAction(api.crm.projectDrive.ensure);
  const ensureRef = useRef(ensure);
  useEffect(() => {
    ensureRef.current = ensure;
  });
  const [state, setState] = useState<{ key: string; result?: Ensured; error?: string } | null>(null);
  const [nonce, setNonce] = useState(0);
  const key = `${opportunityId}:${nonce}`;
  useEffect(() => {
    let live = true;
    ensureRef.current({ opportunityId }).then(
      (result) => { if (live) setState({ key, result }); },
      (e: unknown) => { if (live) setState({ key, error: failure(e, "WorkDrive could not be reached. Try again.") }); },
    );
    return () => {
      live = false;
    };
  }, [opportunityId, key]);
  const mine = state?.key === key ? state : null;
  return { result: mine?.result, error: mine?.error, retry: () => setNonce((n) => n + 1) };
}

/** The project's folder in WorkDrive, or why it cannot show. `title` is the first crumb. */
export function ProjectFolder({ opportunityId, title }: { opportunityId: Id<"opportunities">; title: string }) {
  const { toast } = useUI();
  const { result, error, retry } = useProjectFolder(opportunityId);
  const setUp = useAction(api.crm.driveSetup.setUp);
  const [busy, setBusy] = useState(false);

  if (error) {
    return (
      <p className="dr-warn" role="alert">
        {error} <button type="button" className="linkbtn" onClick={retry}>Try again</button>
      </p>
    );
  }
  if (!result) return <DriveRowsSkeleton withBar />;
  if ("folderId" in result) return <DriveBrowser key={result.folderId} root={{ kind: "folder", folderId: result.folderId }} title={title} />;
  if ("notConnected" in result) {
    return (
      <div className="pd-note">
        <h3>Connect Zoho to see this project&apos;s files</h3>
        <p>{result.why}</p>
        <Link className="btn" href="/settings/calendar">Open My Zoho</Link>
      </div>
    );
  }
  if ("notSetUp" in result) {
    return (
      <div className="pd-note">
        <h3>Launchpad Projects is not set up yet</h3>
        <p>{result.canSetUp ? "Set it up once with your Zoho login: Launchpad makes the Launchpad Projects team folder in WorkDrive, a folder for each business, and adds everyone who has connected Zoho." : "An Admin needs to set up Launchpad Projects in WorkDrive first."}</p>
        {result.canSetUp && (
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await setUp({});
                toast("Launchpad Projects is set up in WorkDrive.");
                retry();
              } catch (e) {
                toast(failure(e, "Launchpad Projects could not be set up."));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Setting up…" : "Set up Launchpad Projects"}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="pd-note">
      <h3>This project&apos;s WorkDrive folder is not available</h3>
      <p>{result.why}</p>
      <button type="button" className="btn" onClick={retry}>Try again</button>
    </div>
  );
}

/** The WorkDrive section under a project's Files tab. The Convex files above it show whatever happens here. */
export function ProjectDriveSection({ opportunityId }: { opportunityId: Id<"opportunities"> }) {
  return (
    <section className="card op-card op-wide pd-section" aria-label="WorkDrive">
      <div className="op-sechead"><h2>WorkDrive</h2></div>
      <ProjectFolder opportunityId={opportunityId} title="Project folder" />
    </section>
  );
}

/* ---------- The Projects tab of the WorkDrive page ---------- */

/** Project 40%, client 26%, stage 22%, folder 12%: the same in the skeleton. */
export function DriveProjectCols() {
  return <colgroup><col style={{ width: "40%" }} /><col style={{ width: "26%" }} /><col style={{ width: "22%" }} /><col style={{ width: "12%" }} /></colgroup>;
}

type Opened = { id: Id<"opportunities">; name: string };

export function DriveProjects({ business }: { business: BusinessDoc }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Opened | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const live = useQuery(api.crm.projectDrive.list, open ? "skip" : { businessId: business._id, search, page });
  const data = useKept(live);

  if (open) {
    return (
      <div className="pd-open fade-in">
        <div className="pd-back">
          <button type="button" className="linkbtn" onClick={() => setOpen(null)}><Icon name="chevleft" size={18} /> All projects</button>
          <Link className="linkbtn" href={`/opportunities/${open.id}?tab=files`}>Open the project</Link>
        </div>
        <ProjectFolder key={open.id} opportunityId={open.id} title={open.name} />
      </div>
    );
  }

  return (
    <div className="pd-projects">
      <div className="toolbar">
        <span className="muted">Every project you can see in {business.name}. Its folder is made in WorkDrive the first time it is opened.</span>
        <div className="searchbox">
          <span><Icon name="search" size={20} /></span>
          <input type="search" placeholder="Search client or project..." aria-label="Search projects" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </div>
      {data === undefined ? (
        <DriveProjectsSkeleton bare />
      ) : (
        <div className="table-wrap">
          <table className="table single">
            <DriveProjectCols />
            <thead><tr><th>Project</th><th>Client</th><th>Stage</th><th>Folder</th></tr></thead>
            <tbody>
              {data.rows.length ? data.rows.map((r) => {
                const name = [r.clientName, r.title].filter(Boolean).join(" - ");
                return (
                  <tr key={r.id} className="click" onClick={() => setOpen({ id: r.id, name })}>
                    <td title={`${r.title} (${r.code})`}>
                      <div className="dr-name">
                        <span className="dr-icon folder"><Icon name="inbox" size={20} /></span>
                        <button type="button" className="dr-name-btn">{r.title}</button>
                        <small className="muted">{r.code}</small>
                      </div>
                    </td>
                    <td data-label="Client" title={r.clientName}>{r.clientName}</td>
                    <td data-label="Stage" title={`${pipelineLabel(r.pipeline)}: ${r.stage}`}>{pipelineLabel(r.pipeline)}: {r.stage}</td>
                    <td data-label="Folder" title={r.folder ? `Made ${quoteDate(r.folder.createdAt)}` : "Made when first opened"}>{r.folder ? "Made" : "Not yet"}</td>
                  </tr>
                );
              }) : (
                <tr><td colSpan={4}><div className="empty-note">{search ? "No projects match that search." : "No projects you can see in this business yet."}</div></td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {data && (page > 1 || data.hasMore) && (
        <div className="pager dr-pager">
          <span className="left">Page {page}</span>
          <span className="pages">
            <button type="button" className="pg" disabled={page === 1 || live === undefined} onClick={() => setPage(page - 1)}><Icon name="chevleft" size={18} /> Previous</button>
            <button type="button" className="pg" disabled={!data.hasMore || live === undefined} onClick={() => setPage(page + 1)}>Next <Icon name="chevright" size={18} /></button>
          </span>
        </div>
      )}
    </div>
  );
}
