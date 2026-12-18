"use client";

/* The WorkDrive page (spec 2026-12-18-zoho-mail-workdrive, section 5): tabs My files | Shared | Projects. My files is the person's own WorkDrive
   private space and Shared the team folders they belong to, both read with their own Zoho login so WorkDrive's permissions apply. Projects
   (the project folders) arrives with the project folder work, so its tab is greyed out for now. Not connected, or WorkDrive off: a calm
   "Connect Zoho" note linking to My Zoho. */

import Link from "next/link";
import { DriveBrowser, DriveConnect, useDriveReady } from "./drive-browser";
import { DriveSkeleton } from "./skeletons";

export type DriveTab = "my" | "shared";

export function DrivePage({ tab }: { tab: DriveTab }) {
  const ready = useDriveReady();
  if (ready === "loading") return <DriveSkeleton />;
  return (
    <div className="fade-in">
      <div className="page-head"><h1>WorkDrive</h1></div>
      <div className="tabs dr-tabs" role="tablist" aria-label="WorkDrive">
        <Link className={`tab${tab === "my" ? " active" : ""}`} role="tab" aria-selected={tab === "my"} href="/drive">My files</Link>
        <Link className={`tab${tab === "shared" ? " active" : ""}`} role="tab" aria-selected={tab === "shared"} href="/drive?tab=shared">Shared</Link>
        <span className="tab" role="tab" aria-selected="false" aria-disabled="true" title="Project folders arrive in the next step">Projects <small>Coming next</small></span>
      </div>
      {ready === "ready" ? <DriveBrowser key={tab} root={{ kind: tab }} /> : <DriveConnect why={ready.why} />}
    </div>
  );
}
