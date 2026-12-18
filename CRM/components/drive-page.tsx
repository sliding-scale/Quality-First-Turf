"use client";

/* The WorkDrive page (spec 2026-12-18-zoho-mail-workdrive, section 5): tabs My files | Shared | Projects. My files is the person's own WorkDrive
   private space and Shared the team folders they belong to, both read with their own Zoho login so WorkDrive's permissions apply. Projects
   lists the business's projects the person can see under the project rules (assigned-only included) and opens each one's folder
   (project-drive-section.tsx); an Admin also sees the copy panel there (drive-copy-panel.tsx). Not connected, or WorkDrive off: a calm "Connect Zoho" note linking to My Zoho. */

import Link from "next/link";
import { useWorkspace } from "@/lib/clients";
import { DriveBrowser, DriveConnect, useDriveReady } from "./drive-browser";
import { DriveCopyPanel } from "./drive-copy-panel";
import { DriveProjects } from "./project-drive-section";
import { DriveSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";

export type DriveTab = "my" | "shared" | "projects";

export function DrivePage({ tab }: { tab: DriveTab }) {
  const ready = useDriveReady();
  const workspace = useWorkspace();
  const staff = useStaff();
  if (ready === "loading" || workspace.state === "loading") return <DriveSkeleton />;
  return (
    <div className="fade-in">
      <div className="page-head"><h1>WorkDrive</h1></div>
      <div className="tabs dr-tabs" role="tablist" aria-label="WorkDrive">
        <Link className={`tab${tab === "my" ? " active" : ""}`} role="tab" aria-selected={tab === "my"} href="/drive">My files</Link>
        <Link className={`tab${tab === "shared" ? " active" : ""}`} role="tab" aria-selected={tab === "shared"} href="/drive?tab=shared">Shared</Link>
        <Link className={`tab${tab === "projects" ? " active" : ""}`} role="tab" aria-selected={tab === "projects"} href="/drive?tab=projects">Projects</Link>
      </div>
      {tab === "projects" ? (
        <>
          {/* Admin only: copying the uploads kept in Launchpad into the project folders (the backend checks Admin again). */}
          {staff.isAdmin && <DriveCopyPanel />}
          {workspace.state === "ready" ? <DriveProjects key={workspace.business._id} business={workspace.business} /> : <p className="empty-note">There are no businesses yet.</p>}
        </>
      ) : ready === "ready" ? (
        <DriveBrowser key={tab} root={{ kind: tab }} />
      ) : (
        <DriveConnect why={ready.why} />
      )}
    </div>
  );
}
