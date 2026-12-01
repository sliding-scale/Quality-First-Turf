"use client";

/* The pop-up that opens when an item on the calendar is clicked (D-062): title and type, a Completed tick (tasks) or a status (the rest),
   the team as chips, start and end, and Edit, Details and Delete. */

import { useMutation } from "convex/react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { isProjectVisit, visitTimeState } from "@/convex/crm/lib/visitTime";
import { failure } from "@/lib/pipeline";
import { ITEM_LABEL, KIND_STYLE, REPEAT_LABEL, VISIT_LABEL, dateText, itemName, timeText, type ScheduleItem } from "@/lib/schedule";
import { Icon } from "./icon";
import type { Person } from "./schedule-grid";
import { useUI } from "./ui-provider";
import { useDialogFocus } from "./use-dialog-focus";

const EXIT_MS = 140; // keep in step with sc-pop-out in schedule.css
const STATUS_LABEL = { upcoming: "Upcoming", completed: "Completed", confirmed: "Confirmed by client" } as const;

/** Puts the popup beside the item it opened from, on whichever side has room. */
function placeNextTo(el: HTMLElement, anchor: DOMRect) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const wanted = anchor.right + 8 + w > window.innerWidth ? anchor.left - w - 8 : anchor.right + 8;
  el.style.left = `${Math.max(8, Math.min(wanted, window.innerWidth - w - 8))}px`;
  el.style.top = `${Math.max(64, Math.min(anchor.top, window.innerHeight - h - 12))}px`;
}

export function SchedulePopup({ item, anchor, people, canEdit, onClose, onEdit, onReschedule, onReopen }: {
  item: ScheduleItem;
  anchor: DOMRect;
  people: Person[];
  canEdit: boolean;
  onClose: () => void;
  onEdit: () => void;
  /** A project's visit: moved through the Reschedule dialog, and reopened through its own when it is done. */
  onReschedule: () => void;
  onReopen: () => void;
}) {
  const { toast } = useUI();
  const setDone = useMutation(api.crm.opportunityTasks.setDone);
  const setStatus = useMutation(api.crm.schedule.setStatus);
  const remove = useMutation(api.crm.schedule.remove);
  const box = useDialogFocus(false, false); // the calendar behind it stays usable, so Tab is not trapped
  const [leaving, setLeaving] = useState(false);
  const isTask = item.kind === "task";
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Someone";
  const projectVisit = isProjectVisit(item.kind, item.opportunityId);
  const [openedAt] = useState(() => Date.now());
  const done = projectVisit && visitTimeState(item, openedAt) === "done";

  useLayoutEffect(() => { if (box.current) placeNextTo(box.current, anchor); }, [anchor, item.key, box]);

  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onClose, EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving, onClose]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setLeaving(true); };
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (box.current && !box.current.contains(t) && !t.closest(".menu, .modal, .sc-item, .sc-chip, .sc-mchip")) setLeaving(true);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", down);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", down); };
  }, [box]);

  const run = (p: Promise<unknown>, fallback: string) => p.catch((e) => toast(failure(e, fallback)));
  const style = KIND_STYLE[item.kind];

  return (
    <div ref={box} className={`sc-popup${leaving ? " leaving" : ""}`} role="dialog" aria-label={item.title} tabIndex={-1} style={{ borderTopColor: style.edge }}>
      <div className="sc-pophead">
        <div>
          <h3>{itemName(item)}</h3>
          <div className="sc-poptype">{item.visitKind ? VISIT_LABEL[item.visitKind] : ITEM_LABEL[item.kind]}{item.repeat !== "none" ? ` · ${REPEAT_LABEL[item.repeat]}` : ""}</div>
        </div>
        <button type="button" className="icon-btn" aria-label="Close" onClick={() => setLeaving(true)}><Icon name="x" size={20} /></button>
      </div>

      {isTask ? (
        <label className="sc-check">
          <input type="checkbox" checked={item.status === "completed"} disabled={!canEdit} onChange={(e) => void run(setDone({ taskId: item.id as Id<"opportunityTasks">, done: e.target.checked }), "The task could not be updated.")} />
          Completed
        </label>
      ) : (
        <div className="sc-statusrow">
          <span className="sc-label">Status</span>
          <select aria-label="Status" value={item.overdue && item.status === "upcoming" ? "overdue" : item.status} disabled={!canEdit} onChange={(e) => {
            if (done && e.target.value !== "completed") return onReopen();
            void run(setStatus({ id: item.id as Id<"calendarEvents">, status: e.target.value as ScheduleItem["status"] }), "The status could not be changed.");
          }}>
            {/* Overdue is worked out from the end time, so it is shown but cannot be picked. */}
            {item.overdue && item.status === "upcoming" && <option value="overdue" disabled>Overdue</option>}
            {/* A consultation or follow-up visit is completed from its worksheet (D-166); a completed one still shows it. */}
            {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).filter((s) => s !== "completed" || !item.byWorksheet || item.status === "completed").map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          {item.overdue && item.status === "confirmed" && <span className="sc-overduetag">Overdue</span>}
        </div>
      )}

      {item.byWorksheet && item.opportunityId && item.status !== "completed" && item.status !== "lost" && <div className="sc-popclient"><Icon name="pencil" size={16} /> <Link href={`/opportunities/${item.opportunityId}?tab=visit`}>Complete it from the consultation worksheet</Link></div>}
      {item.clientName && <div className="sc-popclient"><Icon name="contact" size={16} /> {item.clientName}</div>}
      {item.visitKind && item.opportunityId && <div className="sc-popclient"><Icon name="hammer" size={16} /> <Link href={`/opportunities/${item.opportunityId}?tab=construction`}>Open the construction project</Link></div>}

      <div className="sc-label">Team</div>
      <div className="sc-chips">
        {item.assigneeIds.length === 0 && <span className="sc-muted">Unassigned</span>}
        {item.assigneeIds.map((id) => (
          <span key={id} className="sc-teamchip">
            {nameOf(id)}
          </span>
        ))}
      </div>

      <div className="sc-times">
        <div><span className="sc-label">Start</span><div>{dateText(item.start)}</div><div>{item.anytime ? "Anytime" : timeText(item.start)}</div></div>
        <div><span className="sc-label">End</span><div>{dateText(item.end)}</div><div>{item.anytime ? "Anytime" : timeText(item.end)}</div></div>
      </div>
      {item.notes && <p className="sc-notes">{item.notes}</p>}

      <div className="sc-popfoot">
        {canEdit && <button type="button" className="btn" onClick={onEdit}>Edit</button>}
        {canEdit && projectVisit && !done && item.status !== "lost" && <button type="button" className="btn" onClick={onReschedule}>Reschedule</button>}
        {/* Details opens the project's own page (D-130); an item with no project opens its client. */}
        {item.opportunityId ? <Link className="btn primary" href={`/opportunities/${item.opportunityId}`}>Details</Link> : item.clientId && <Link className="btn primary" href={`/clients/${item.clientId}`}>Details</Link>}
        {canEdit && !isTask && (
          <button type="button" className="sc-delete" onClick={() => void run(remove({ id: item.id as Id<"calendarEvents"> }).then(() => setLeaving(true)), "The item could not be deleted.")}>
            <Icon name="trash" size={16} /> Delete{item.repeat !== "none" ? " (all repeats)" : ""}
          </button>
        )}
      </div>
    </div>
  );
}
