"use client";

/* Copying the project uploads kept in Launchpad into WorkDrive (spec 2026-12-18-zoho-mail-workdrive, section 7). Admin only (the backend
   checks again): Start once, then a job every 10 minutes copies each project's visit photos, files, quotes, signatures and receipts into
   that project's WorkDrive folder. The files stay in Launchpad as well. Shows the counts, why it is waiting (not set up, the setup Admin
   must reconnect), and the files that failed three times with their errors and a Retry. */

import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { failure } from "@/lib/pipeline";
import { DriveCopyPanelSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

/** A count, or "Over 5,000" when the server stopped counting there. */
const fmt = (n: number, more: boolean) => (more ? `Over ${n.toLocaleString("en-US")}` : n.toLocaleString("en-US"));

export function DriveCopyPanel() {
  const data = useQuery(api.crm.driveCopy.progress, {});
  const start = useMutation(api.crm.driveCopy.start);
  const retryAll = useMutation(api.crm.driveCopy.retryAll);
  const setUp = useAction(api.crm.driveSetup.setUp);
  const { toast } = useUI();
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <DriveCopyPanelSkeleton />;

  const { counts, more } = data;
  const total = counts.copied + counts.queued + counts.failed;
  // No bar once a count the bar needs is past the cap: its share would be a guess.
  const exact = !more.copied && !more.queued && !more.failed;
  const share = total > 0 ? counts.copied / total : 0;
  const failedTotal = fmt(counts.failed, more.failed);
  const run = async (what: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(true);
    try {
      await what();
      toast(done);
    } catch (e) {
      toast(failure(e, failed));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dc-panel" aria-labelledby="dc-title">
      <div className="dc-head">
        <div>
          <h3 id="dc-title">Copy Launchpad files to WorkDrive</h3>
          <p>
            Copies every project&apos;s visit photos, files, quote pictures, signatures and receipts into its folder in Launchpad Projects, for all
            businesses. The files stay in Launchpad as well. New uploads are copied every 10 minutes. The numbers below count files, not projects.
          </p>
        </div>
        {!data.ready && (
          // Not set up yet: the Admin sets Launchpad Projects up right here (user, 2026-12-21), the same action as on a project's Files tab.
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => run(() => setUp({}), "Launchpad Projects is set up in WorkDrive.", "Launchpad Projects could not be set up.")}
          >
            {busy ? "Setting up…" : "Set up Launchpad Projects"}
          </button>
        )}
        {data.ready && !data.started && (
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => run(() => start({}), "Copying has started. Files go over every 10 minutes.", "Copying could not be started.")}
          >
            {busy ? "Starting…" : "Start copying"}
          </button>
        )}
      </div>

      {data.blocked && (
        <p className="dr-warn" role="status">
          {data.started ? `Copying is waiting: ${data.blocked}` : data.blocked}
          {data.blockedAt !== null && <> <span className="dc-when">(last run {new Date(data.blockedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })})</span></>}
        </p>
      )}
      {data.scanErrors.map((e) => (
        <p key={e.table} className="dr-warn" role="status">Finding files in {e.table} failed and is tried again every 10 minutes: {e.error}</p>
      ))}

      {data.started && (
        <>
          <div className="dc-counts">
            <div className="dc-count"><span className="n">{fmt(counts.copied, more.copied)}</span><span className="k">Files copied</span></div>
            <div className="dc-count"><span className="n">{fmt(counts.queued, more.queued)}</span><span className="k">Files waiting</span></div>
            <div className={`dc-count${counts.failed > 0 ? " bad" : ""}`}><span className="n">{fmt(counts.failed, more.failed)}</span><span className="k">Files failed</span></div>
            <div className="dc-count"><span className="n">{fmt(counts.skipped, more.skipped)}</span><span className="k">Files skipped</span></div>
          </div>
          {exact && (
            <div className="dc-bar" role="progressbar" aria-label="Files copied" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
              <span style={{ transform: `scaleX(${share})` }} />
            </div>
          )}
          <p className="dc-note muted">
            {data.sources.scanned < data.sources.total
              ? `Still finding older files: ${data.sources.scanned} of ${data.sources.total} kinds of upload read through.`
              : counts.queued > 0 ? "Every older file has been found; the rest are being copied." : "Everything found so far is copied. New uploads follow every 10 minutes."}
            {counts.skipped > 0 && " Skipped files (over 250 MB, or their project was deleted) stay in Launchpad only."}
          </p>
        </>
      )}

      {data.failed.length > 0 && (
        <>
          <div className="dc-failed-head">
            <h4>
              Failed after 3 tries
              {counts.failed > data.failed.length && <small className="muted"> (the newest {data.failed.length} of {failedTotal})</small>}
            </h4>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => run(() => retryAll({}), "Every failed file will be tried again.", "The files could not be queued again.")}
            >
              {counts.failed === 1 ? "Retry it" : `Retry all ${failedTotal.toLowerCase()}`}
            </button>
          </div>
          <div className="table-wrap">
            <table className="table single dc-table">
              <colgroup><col style={{ width: "30%" }} /><col style={{ width: "26%" }} /><col style={{ width: "44%" }} /></colgroup>
              <thead><tr><th>File</th><th>Project</th><th>Error</th></tr></thead>
              <tbody>
                {data.failed.map((f) => (
                  <tr key={f.id}>
                    <td data-label="File"><span className="dc-file">{f.fileName}</span><small className="muted">{f.subfolder}</small></td>
                    <td data-label="Project">{f.opportunityId ? <Link className="linkbtn" href={`/opportunities/${f.opportunityId}?tab=files`}>{f.project}</Link> : "Deleted project"}</td>
                    <td data-label="Error" className="dc-error">{f.error || "Unknown error"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
