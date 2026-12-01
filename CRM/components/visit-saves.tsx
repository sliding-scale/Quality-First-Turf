"use client";

/* Previous saves of one visit's worksheet (D-165): newest first, each opening to the work areas and add-ons as they were then. Read only. */

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Image from "next/image";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { quoteDateTime } from "@/lib/format";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";

type Save = FunctionReturnType<typeof api.crm.opportunityVisit.saves>[number];

const WHAT = { completed: "Saved and completed", saved: "Saved", approved: "Approved" } as const;

const sizeOf = (a: Save["areas"][number]) =>
  [a.length && a.width ? `${a.length} × ${a.width} ft` : "", a.quantity ? `${a.quantity} total` : ""].filter(Boolean).join(" · ") || "No size";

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
                      {s.areas.length === 0 && <p className="muted">No work areas.</p>}
                      {s.areas.map((a) => (
                        <div key={a.id} className="op-area">
                          <h3>{a.label}{a.service && <small className="op-sub"> · {[`${a.service}${a.installType ? `, ${a.installType}` : ""}`, a.product].filter(Boolean).join(" · ")}</small>}</h3>
                          <div className="muted">{sizeOf(a)}</div>
                          {a.notes && <p className="op-text">{a.notes}</p>}
                          {a.photos.length > 0 && <div className="op-photos">{a.photos.map((p, j) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><Image src={p.url} alt={`${a.label} photo ${j + 1}`} width={280} height={210} unoptimized /></a>)}</div>}
                        </div>
                      ))}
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
