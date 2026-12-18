"use client";

/* Settings → My Zoho: one Zoho connection per person for Calendar, Mail and WorkDrive. Connect once; each service has its own switch.
   Nothing technical is shown: no tokens, no links. */

import { ConvexError } from "convex/values";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { useWorkspace } from "@/lib/clients";
import { useZohoActions, useZohoMine, type ZohoService } from "@/lib/zoho";
import { CalendarSyncTypes, RESULT, ago, readNow } from "./calendar-settings-page";
import { ConfirmDelete } from "./confirm-delete";
import { Icon } from "./icon";
import { ZohoSettingsSkeleton } from "./skeletons";
import { useUI } from "./ui-provider";

function Switch({ id, label, checked, disabled, onChange }: { id: string; label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="sc-switch">
      <input type="checkbox" role="switch" aria-label={label} id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden="true" />
    </label>
  );
}

export function ZohoSettingsPage() {
  const ws = useWorkspace();
  const data = useZohoMine();
  const { setService, setCalendarBusiness, syncNow, disconnect, start } = useZohoActions();
  const { toast } = useUI();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const shown = useRef(false);

  // The result Zoho's round trip leaves in the address ("?zoho=connected") is said once.
  useEffect(() => {
    const r = params.get("zoho");
    if (!r || shown.current) return;
    shown.current = true;
    toast(RESULT[r] ?? RESULT.failed);
    window.history.replaceState(null, "", "/settings/calendar");
  }, [params, toast]);

  if (data === undefined || ws.state === "loading") return <ZohoSettingsSkeleton />;
  const problem = (e: unknown, fallback: string) => toast(e instanceof ConvexError && typeof e.data === "string" ? e.data : fallback);
  const businessId = ws.state === "ready" ? ws.business._id : undefined;

  async function connect() {
    if (!businessId) return;
    setBusy(true);
    try {
      const { url } = await start({ businessId, now: readNow() });
      window.location.href = url;
    } catch (e) {
      problem(e, "Could not start the connection.");
      setBusy(false);
    }
  }

  const toggle = (service: ZohoService, on: boolean) => void setService({ service, on }).catch((e) => problem(e, "Could not save that."));
  const { account, calendar } = data;
  const connected = account !== null || calendar !== null;
  const needsReconnect = account?.status === "needsReconnect" || calendar?.status === "needsReconnect";
  // Calendar-only people connected before Mail and WorkDrive existed: they connect again to add them.
  const calendarOnly = calendar !== null && account === null;
  const businesses = ws.state === "ready" ? ws.businesses : [];

  return (
    <div className="fade-in mc">
      <div className="page-head"><h1>My Zoho</h1></div>
      <p className="mc-lead">Connect your Zoho once and the CRM can match your calendar, show your email and open your WorkDrive. Each one has its own switch.</p>

      {!connected && (
        <section className="card mc-card">
          <h2><Icon name="calendar" size={22} /> Connect Zoho</h2>
          <p>You will be taken to Zoho to click <b>Allow</b>, then brought back here. It takes about ten seconds and you only do it once.</p>
          <button type="button" className="btn primary" disabled={busy || !businessId} onClick={() => void connect()}>{busy ? "Opening Zoho…" : "Connect Zoho"}</button>
        </section>
      )}

      {connected && (
        <>
          {(needsReconnect || calendarOnly) && (
            <section className="card mc-card">
              {needsReconnect ? (
                <p className="mc-warn" role="alert">Zoho no longer lets the CRM in. Nothing was lost. Connect again to carry on.</p>
              ) : (
                <p>Your Zoho was connected for Calendar only. Connect again to add Mail and WorkDrive.</p>
              )}
              <button type="button" className="btn primary" disabled={busy || !businessId} onClick={() => void connect()}>
                {busy ? "Opening Zoho…" : needsReconnect ? "Reconnect Zoho" : "Connect again to add Mail and WorkDrive"}
              </button>
            </section>
          )}

          <section className="card mc-card">
            <div className="cat-switch">
              <h2 id="zoho-cal-l"><Icon name="calendar" size={22} /> Calendar</h2>
              <Switch id="zoho-cal" label="Calendar" checked={calendar?.on ?? false} disabled={!calendar} onChange={(on) => toggle("calendar", on)} />
            </div>
            {calendar ? (
              <>
                <p className="mc-note">
                  {calendar.status !== "connected"
                    ? "Needs reconnecting."
                    : !calendar.on
                      ? "Off. Your Zoho Calendar and the CRM are not matching."
                      : `${calendar.calendarName}. Last checked ${ago(calendar.lastSyncAt, readNow())}.`}
                </p>
                {calendar.lastError && calendar.status === "connected" && <p className="mc-warn" role="status">The last check had a problem: {calendar.lastError}</p>}
                {businesses.length > 1 && (
                  <label className="field">
                    <span>Show my Zoho events in</span>
                    <select
                      value={calendar.businessId}
                      onChange={(e) => void setCalendarBusiness({ businessId: e.target.value as Id<"businesses"> }).catch((err) => problem(err, "Could not save that."))}
                    >
                      {businesses.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
                    </select>
                  </label>
                )}
                {calendar.on && (
                  <>
                    <p className="mc-note">Everything in your Zoho Calendar always comes into the CRM. These choose which of the CRM&apos;s items go into Zoho.</p>
                    <CalendarSyncTypes />
                  </>
                )}
              </>
            ) : (
              <p className="mc-note">Not connected yet.</p>
            )}
          </section>

          <section className="card mc-card">
            <div className="cat-switch">
              <h2><Icon name="mail" size={22} /> Mail</h2>
              <Switch id="zoho-mail" label="Mail" checked={account?.mailEnabled ?? false} disabled={!account} onChange={(on) => toggle("mail", on)} />
            </div>
            <p className="mc-note">
              {!account
                ? "Not connected yet."
                : account.status !== "connected"
                  ? "Needs reconnecting."
                  : !account.mailEnabled
                    ? "Off."
                    : account.mailAddresses.length > 0
                      ? `Reading ${account.mailAddresses.map((m) => m.address).join(", ")}.`
                      : "No mailbox was found on this Zoho account."}
            </p>
          </section>

          <section className="card mc-card">
            <div className="cat-switch">
              <h2><Icon name="folder" size={22} /> WorkDrive</h2>
              <Switch id="zoho-drive" label="WorkDrive" checked={account?.driveEnabled ?? false} disabled={!account} onChange={(on) => toggle("drive", on)} />
            </div>
            <p className="mc-note">
              {!account
                ? "Not connected yet."
                : account.status !== "connected"
                  ? "Needs reconnecting."
                  : !account.driveEnabled
                    ? "Off."
                    : account.driveReady
                      ? "Your WorkDrive is ready."
                      : "No WorkDrive space was found on this Zoho account."}
            </p>
            {account?.lastError && account.status === "connected" && <p className="mc-warn" role="status">{account.lastError}</p>}
          </section>

          <div className="mc-actions">
            <button type="button" className="btn" onClick={() => void syncNow({}).then(() => toast("Checking Zoho now.")).catch((e) => problem(e, "Could not check now."))}>Sync now</button>
            <button type="button" className="btn plain" onClick={() => setConfirming(true)}>Disconnect</button>
          </div>
        </>
      )}

      {confirming && (
        <ConfirmDelete
          title="Disconnect Zoho?"
          note="The CRM stops matching your Zoho Calendar and stops reading your mail and WorkDrive. Nothing is deleted from Zoho, and mail already copied to clients stays."
          confirmLabel="Disconnect"
          doneMessage="Zoho disconnected."
          failMessage="Could not disconnect."
          action={() => disconnect({})}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
