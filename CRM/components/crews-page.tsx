"use client";

/* Settings > Crews (user, 2026-11-30): the crews of the selected business, with their lead, phone, availability and agreed rate. Installers who
   sign in are people with the Installer role, added in Manage Team. */

import Link from "next/link";
import { useState } from "react";
import { useWorkspace } from "@/lib/clients";
import { CrewsManager } from "./construction-dialogs";
import { Icon } from "./icon";
import { CrewsSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";

export function CrewsPage() {
  const ws = useWorkspace();
  const staff = useStaff();
  const [adding, setAdding] = useState(0);
  if (ws.state === "loading") return <CrewsSkeleton />;
  if (ws.state === "empty") return <div className="empty-state"><h2>No businesses yet</h2></div>;
  return (
    <div className="fade-in">
      <div className="page-head">
        <h1>Crews</h1>
        {staff.can("pipelineConstruction", "edit") && <button type="button" className="btn primary" onClick={() => setAdding((n) => n + 1)}><Icon name="plus" size={18} /> Add crew</button>}
      </div>
      <p className="au-lead">
        The crews that install for {ws.business.name}. Choose them for a job on its Work package tab.{" "}
        {staff.isAdmin ? <>Installers who sign in are added with the Installer role in <Link href="/settings/users">Manage Team</Link>.</> : "Installers who sign in are added by an Admin in Manage Team."}
      </p>
      <section className="card crews-card">
        {staff.can("pipelineConstruction", "edit") ? <CrewsManager businessId={ws.business._id} addRequest={adding} /> : <p className="muted">Your role cannot change crews.</p>}
      </section>
    </div>
  );
}
