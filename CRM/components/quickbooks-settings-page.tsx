"use client";

/* Settings → QuickBooks (D-120, D-242), Admin only: each business connects to a QuickBooks Online company with one click on Intuit's own
   Allow page. Only the connection for now: nothing is sent to or read from QuickBooks yet. No tokens or ids are shown. */

import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { quoteDate } from "@/lib/format";
import { PipelineModal } from "./pipeline-dialogs";
import { QuickBooksSettingsSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

const RESULT: Record<string, string> = {
  connected: "QuickBooks is connected.",
  cancelled: "QuickBooks was not connected.",
  expired: "That took too long. Please try Connect again.",
  not_set_up: "QuickBooks is not set up on this system yet.",
  intuit: "QuickBooks would not connect. Please try again.",
  failed: "Something went wrong. Please try again.",
};

const readNow = () => Date.now();
const goTo = (url: string) => window.location.assign(url);

export function QuickBooksSettingsPage() {
  const { isAdmin } = useStaff();
  const data = useQuery(api.crm.quickbooks.overview, isAdmin ? {} : "skip");
  const start = useMutation(api.crm.quickbooks.start);
  const disconnect = useMutation(api.crm.quickbooks.disconnect);
  const { toast } = useUI();
  const params = useSearchParams();
  const [busy, setBusy] = useState<Id<"businesses"> | null>(null);
  const [confirming, setConfirming] = useState<{ businessId: Id<"businesses">; name: string } | null>(null);
  const shown = useRef(false);

  // The result Intuit's round trip leaves in the address ("?qbo=connected") is said once.
  useEffect(() => {
    const r = params.get("qbo");
    if (!r || shown.current) return;
    shown.current = true;
    toast(RESULT[r] ?? RESULT.failed);
    window.history.replaceState(null, "", "/settings/quickbooks");
  }, [params, toast]);

  if (!isAdmin) {
    return (
      <div className="fade-in mc">
        <div className="page-head"><h1>QuickBooks</h1></div>
        <p className="mc-lead">Only an Admin can connect QuickBooks.</p>
      </div>
    );
  }
  if (data === undefined) return <QuickBooksSettingsSkeleton />;
  const problem = (e: unknown, fallback: string) => toast(e instanceof ConvexError && typeof e.data === "string" ? e.data : fallback);

  async function connect(businessId: Id<"businesses">) {
    setBusy(businessId);
    try {
      const { url } = await start({ businessId, now: readNow(), returnTo: window.location.origin });
      goTo(url);
    } catch (e) {
      problem(e, "Could not start the connection.");
      setBusy(null);
    }
  }

  return (
    <div className="fade-in mc">
      <div className="page-head"><h1>QuickBooks</h1></div>
      <p className="mc-lead">
        Connect each business to its QuickBooks Online company. You will be taken to QuickBooks to sign in and click <b>Connect</b>, then brought back here.
        Nothing is sent to QuickBooks yet: this only sets up the connection.
      </p>

      {!data.available && (
        <section className="card mc-card">
          <h2>QuickBooks is not set up yet</h2>
          <p>The CRM&apos;s QuickBooks app keys have not been added to this system. Nothing is needed from you; the Connect buttons will work once they are.</p>
        </section>
      )}

      {data.businesses.map((b) => {
        const c = b.connection;
        return (
          <section key={b.businessId} className="card mc-card">
            <h2>{b.name}</h2>
            {c === null ? (
              <div className="mc-status"><span className="pill draft"><span className="dot" />Not connected</span></div>
            ) : (
              <>
                <div className="mc-status">
                  <span className={`pill ${c.status === "connected" ? "active" : "overdue"}`}><span className="dot" />{c.status === "connected" ? "Connected" : "Needs reconnecting"}</span>
                  <span>{c.companyName}</span>
                  {c.environment === "sandbox" && <span className="pill tag">Test company</span>}
                </div>
                {c.status === "connected" ? (
                  <p className="mc-note">Connected on {quoteDate(c.connectedAt)}.</p>
                ) : (
                  <p className="mc-warn" role="alert">QuickBooks no longer lets the CRM in. Nothing was lost. Connect again to carry on.</p>
                )}
              </>
            )}
            <div className="mc-actions">
              {(c === null || c.status !== "connected") && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={!data.available || busy !== null}
                  data-tip={data.available ? undefined : "QuickBooks is not set up yet"}
                  onClick={() => void connect(b.businessId)}
                >
                  {busy === b.businessId ? "Opening QuickBooks…" : c === null ? "Connect to QuickBooks" : "Reconnect QuickBooks"}
                </button>
              )}
              {c !== null && <button type="button" className="btn plain" onClick={() => setConfirming({ businessId: b.businessId, name: b.name })}>Disconnect</button>}
            </div>
          </section>
        );
      })}

      {confirming && (
        <PipelineModal title="Disconnect QuickBooks?" onClose={() => setConfirming(null)}>
          {(close) => (
            <div>
              <p className="modal-lead">{confirming.name} stops being connected to QuickBooks. Nothing is deleted in QuickBooks or in the CRM.</p>
              <div className="modal-foot">
                <button type="button" className="btn plain" onClick={close}>Keep it connected</button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => void disconnect({ businessId: confirming.businessId }).then(() => { toast("QuickBooks disconnected."); close(); }).catch((e) => problem(e, "Could not disconnect."))}
                >
                  Disconnect
                </button>
              </div>
            </div>
          )}
        </PipelineModal>
      )}
    </div>
  );
}
