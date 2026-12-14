"use client";

/* Previous saves of one visit's worksheet (D-165): newest first, each opening to its services, locations and areas A, B, C (D-172) and
   add-ons as they were then. Read only. */

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { quoteDateTime } from "@/lib/format";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { toDrafts, VisitServices } from "./visit-services";

type Save = FunctionReturnType<typeof api.crm.opportunityVisit.saves>[number];

const WHAT = { completed: "Saved and completed", saved: "Saved", approved: "Approved", photos: "Photos added" } as const;

/** One save's services, every card open. */
function SavedServices({ save }: { save: Save }) {
  const drafts = toDrafts(save.areas);
  const [open, setOpen] = useState(() => new Set(drafts.flatMap((d) => [`svc:${d.service}`, d.id])));
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <VisitServices visitId={save.id} drafts={drafts} editable={false} canAddService={false} removedServices={[]} attempted={false} busy={false} upload={null} open={open}
      onOpen={() => {}} onToggle={toggle} onChange={() => {}} onPhotos={() => {}} />
  );
}

export function VisitSavesDialog({ projectId, eventId, name, onClose }: { projectId: Id<"opportunities">; eventId: Id<"calendarEvents">; name: string; onClose: () => void }) {
  const saves = useQuery(api.crm.opportunityVisit.saves, { id: projectId, eventId });
  // The newest is open to start with.
  const [chosen, setChosen] = useState<string | null>(null);
  const open = chosen ?? saves?.[0]?.id ?? "";
  return (
    <PipelineModal title={`Previous saves: ${name}`} onClose={onClose}>
      {(close) => (
        <>
          {saves === undefined ? (
            <div role="status" aria-busy="true">
              <span className="sr">Loading…</span>
              {[0, 1, 2].map((n) => <span key={n} className="sk" style={{ display: "block", height: 52, marginBottom: 10 }} />)}
            </div>
          ) : saves.length === 0 ? (
            <p className="muted">This visit has not been saved yet.</p>
          ) : (
            <div className="vt-saves">
              {saves.map((s) => (
                <div key={s.id} className={`vz-area${open === s.id ? " open" : ""}`}>
                  <button type="button" className="vz-areahead" aria-expanded={open === s.id} aria-controls={`vs-${s.id}`} onClick={() => setChosen(open === s.id ? "" : s.id)}>
                    <span className="vz-areatitle"><b>{quoteDateTime(s.savedAt)}</b><small>{WHAT[s.what]} by {s.savedByName}</small></span>
                    <Icon name="chevdown" size={20} className="vz-chev" />
                  </button>
                  <div className="vz-areabody" id={`vs-${s.id}`}>
                    <div className="vz-areainner">
                      {s.areas.length === 0 ? <p className="muted">No services.</p> : <SavedServices save={s} />}
                      {s.addOns.length > 0 && <p className="vz-meta"><span>Add-ons</span> {s.addOns.map((x) => `${x.name} × ${x.quantity}`).join(", ")}</p>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="modal-foot"><button type="button" className="btn" onClick={close}>Close</button></div>
        </>
      )}
    </PipelineModal>
  );
}
