"use client";

/* The Schedule (D-062): Jobber's calendar with the PRD's rules. Month, Week and Day (kept in the address as ?view= and ?date=), filters by
   type, team and status, Find a Time, the Unscheduled list, working hours, and the pop-ups. The backend does the repeats, the filtering
   and the double-booking checks; this file only asks and shows. */

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { DONE_LOCK, isProjectVisit, visitTimeState } from "@/convex/crm/lib/visitTime";
import type { Id } from "@/convex/_generated/dataModel";
import { useWorkspace, type BusinessDoc } from "@/lib/clients";
import { clock, failure, useMinute, usePeople } from "@/lib/pipeline";
import {
  BUSINESS_TZ, ITEM_TYPES, VIEWS, addDays, addMonths, isKey, itemName, monthDays, monthTitle, parseKey, todayKey, useAvailability, useRange, useNarrow, useScheduleSettings, useUnscheduled, windowOf,
  type RangeFilters, type ScheduleItem, type View,
} from "@/lib/schedule";
import { EmptyBackend } from "./empty-backend";
import { Icon } from "./icon";
import { ScheduleForm, type FormStart } from "./schedule-form";
import { ScheduleGrid, type DropPayload } from "./schedule-grid";
import { RescheduleDialog, ScheduleSettings, UnscheduledPanel } from "./schedule-panels";
import { SchedulePopup } from "./schedule-popup";
import { ScheduleSkeleton } from "./skeletons";
import { CrewsModal } from "./construction-dialogs";
import { useStaff } from "./staff-context";
import { useStoredString, writeItem } from "@/lib/store";
import { useUI } from "./ui-provider";
import { ReopenVisitDialog, VisitRescheduleDialog } from "./visit-reschedule";

const TYPE_OPTIONS = [...ITEM_TYPES, "task"] as const;
const TYPE_NAME: Record<string, string> = { consultation: "Requests", visit: "Visits", task: "Tasks", event: "Events", reminder: "Reminders" };
const STATUS_OPTIONS = [["completed", "Completed"], ["overdue", "Overdue"], ["upcoming", "Upcoming"], ["confirmed", "Confirmed by client"], ["lost", "Lost"]] as const;

export function SchedulePage() {
  const workspace = useWorkspace();
  if (workspace.state === "loading") return <ScheduleSkeleton />;
  if (workspace.state === "empty") return <EmptyBackend />;
  return <Schedule business={workspace.business} />;
}

function Schedule({ business }: { business: BusinessDoc }) {
  const router = useRouter();
  const params = useSearchParams();
  const { popover, dropdown, toast } = useUI();
  const staff = useStaff();
  const now = useMinute();
  const people = usePeople(business._id);
  const hours = useScheduleSettings(business._id);
  const book = useMutation(api.crm.schedule.book);
  const update = useMutation(api.crm.schedule.update);
  const setTaskTime = useMutation(api.crm.opportunityTasks.setTime);

  const narrow = useNarrow();
  const today = todayKey(now);
  const rawView = params.get("view");
  // A phone shows one day at a time: the week grid is 790 px wide. An address that names a view always wins.
  const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches;
  const view: View = (VIEWS as string[]).includes(rawView ?? "") ? (rawView as View) : phone ? "day" : "week";
  const dateKey = isKey(params.get("date")) ? params.get("date")! : today;
  const go = useCallback((v: View, d: string) => router.replace(`/schedule?view=${v}&date=${d}`, { scroll: false }), [router]);

  const [types, setTypes] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [who, setWho] = useState<string[]>([]);
  const [showUnscheduled, setShowUnscheduled] = useState(false);
  const [popup, setPopup] = useState<{ item: ScheduleItem; rect: DOMRect } | null>(null);
  const [form, setForm] = useState<{ n: number; initial: FormStart; editing?: ScheduleItem; availability: boolean } | null>(null);
  const [picked, setPicked] = useState<{ start: number; personId?: string; n: number } | undefined>();
  const [availUsers, setAvailUsers] = useState<Id<"users">[] | null>(null);
  // A note asking people to connect their Zoho Calendar (D-069), hidden for a week once dismissed.
  const calendar = useQuery(api.crm.calendarConnect.mine, {});
  // Read my Zoho Calendar now that the Schedule is open (Zoho has no push; the background run is every minute, D-124).
  const refreshZoho = useMutation(api.crm.calendarConnect.refreshMine);
  useEffect(() => { void refreshZoho({ now: clock() }).catch(() => undefined); }, [refreshZoho]);
  const hiddenUntil = Number(useStoredString("qft-zoho-note", "0"));
  const showConnect = calendar !== undefined && calendar.available && (calendar.connection === null || calendar.connection.status !== "connected") && hiddenUntil < clock();
  const [dialog, setDialog] = useState<"settings" | "reschedule" | "crews" | null>(null);
  /** A project visit being moved (with the new time, when dragged there) or reopened. */
  const [moving, setMoving] = useState<{ item: ScheduleItem; to?: { start: number; end: number } } | null>(null);
  const [reopening, setReopening] = useState<Id<"calendarEvents"> | null>(null);

  const filters: RangeFilters = useMemo(() => ({ types, people: who as RangeFilters["people"], statuses }), [types, who, statuses]);
  const win = windowOf(view, dateKey);
  const data = useRange(business._id, win.from, win.to, filters, now);
  const unscheduled = useUnscheduled(business._id, "oldest", true);
  const avail = useAvailability(business._id, availUsers ?? [], win.from, win.to, availUsers !== null);

  // "/schedule?new=visit&projectId=...": opens Find a Time on the Visit tab for that project (the + on a job's Scheduled visits). Read once, on first load.
  const ask = useRef({ kind: params.get("new"), projectId: params.get("projectId"), title: params.get("title") ?? undefined, job: params.get("job") === "1", done: false });
  useEffect(() => {
    const a = ask.current;
    if (a.done || a.kind !== "visit" || !a.projectId || people === undefined || hours === undefined) return;
    a.done = true;
    setForm((f) => ({ n: (f?.n ?? 0) + 1, initial: { kind: "visit", projectId: a.projectId as Id<"opportunities">, title: a.title, job: a.job }, availability: true }));
  }, [people, hours]);

  // An old address without a view: show the week of today.
  useEffect(() => {
    if (!params.get("view") || !isKey(params.get("date"))) go(view, dateKey);
  }, [params, go, view, dateKey]);

  // "/schedule?view=day&date=...&open=<item key>": opens that item's pop-up (Home's Open button). Read once; the address is then tidied.
  const wanted = useRef(params.get("open"));
  useEffect(() => {
    const key = wanted.current;
    if (!key || data === undefined || people === undefined || hours === undefined) return;
    const item = data.items.find((i) => i.key === key);
    wanted.current = null;
    if (item) {
      // The grid scrolls itself to the working hours when it first appears, so measure the item after that.
      setTimeout(() => {
        const el = Array.from(document.querySelectorAll<HTMLElement>("[data-item-key]")).find((e) => e.dataset.itemKey === key);
        el?.scrollIntoView({ block: "center", behavior: "instant" });
        setPopup({ item, rect: el?.getBoundingClientRect() ?? new DOMRect(window.innerWidth / 2 - 160, 120, 0, 0) });
      }, 250);
    } else {
      toast("That appointment is no longer on the Schedule.");
    }
    go(view, dateKey);
  }, [data, people, hours, go, view, dateKey, toast]);

  // The pop-up shows the item as it is now, not as it was when clicked; one that has left the calendar (deleted, or filtered out) closes it.
  const popupItem = popup ? data?.items.find((i) => i.key === popup.item.key) : undefined;
  if (popup && data !== undefined && !popupItem) setPopup(null);

  if (people === undefined || hours === undefined || data === undefined) return <ScheduleSkeleton />;

  const roster = people.map((p) => ({ id: p.id as string, name: p.name }));
  // Everyone sees their own calendar only (user, 2026-11-29); an Admin also has the Unassigned column. The backend filters the items the same way.
  // Whoever the backend lets see everyone (D-268) gets a column per person, narrowed by the People filter.
  const dayPeople = data.everyone ? roster.filter((p) => who.length === 0 || who.includes(p.id)) : roster.filter((p) => p.id === staff._id);
  const whoLabel = who.length === 0 ? "Everyone" : who.length === 1 ? (who[0] === "unassigned" ? "Unassigned" : (roster.find((p) => p.id === who[0])?.name ?? "1 selected")) : `${who.length} selected`;
  const step = (dir: 1 | -1) => go(view, view === "month" ? addMonths(dateKey, dir) : addDays(dateKey, dir * (view === "week" ? 7 : 1)));
  const typeLabel = types.length === 0 ? "All" : types.length === 1 ? TYPE_NAME[types[0]] : `${types.length} selected`;
  const statusLabel = statuses.length === 0 ? "All" : statuses.length === 1 ? (STATUS_OPTIONS.find((s) => s[0] === statuses[0])?.[1] ?? "") : `${statuses.length} selected`;

  const fail = (e: unknown, fallback: string) => toast(failure(e, fallback));

  function openForm(initial: FormStart, editing?: ScheduleItem, availability = true) {
    setPopup(null);
    setForm((f) => ({ n: (f?.n ?? 0) + 1, initial, editing, availability }));
  }

  function emptySlot(start: number, personId?: string) {
    if (form) return setPicked((p) => ({ start, personId: personId || undefined, n: (p?.n ?? 0) + 1 }));
    openForm({ start, personId: personId || undefined });
  }

  /** A dragged visit whose date is locked says so, and one whose time has passed is asked about. True when the drag is handled here. */
  function held(item: ScheduleItem, to: { start: number; end: number }) {
    if (!isProjectVisit(item.kind, item.opportunityId) || (to.start === item.start && to.end === item.end)) return false;
    const state = visitTimeState(item, clock());
    if (state === "done") toast(DONE_LOCK);
    else if (state === "passed") setMoving({ item, to });
    return state !== "free";
  }

  async function moveItem(item: ScheduleItem, start: number, personId?: string) {
    const shiftTo = (s: number) => ({ start: item.seriesStart + (s - item.start), end: item.seriesEnd + (s - item.start) });
    try {
      if (item.kind === "task") {
        await setTaskTime({ taskId: item.id as Id<"opportunityTasks">, startAt: start, endAt: start + (item.end - item.start) });
        return;
      }
      if (held(item, { start, end: start + (item.end - item.start) })) return;
      const ids = personId === undefined || item.assigneeIds.includes(personId as never) ? undefined : personId === "" ? [] : [personId as Id<"users">];
      await update({ id: item.id as Id<"calendarEvents">, ...shiftTo(start), ...(ids ? { assigneeIds: ids } : {}), now: clock() });
    } catch (e) {
      fail(e, "That could not be moved.");
    }
  }

  async function resizeItem(item: ScheduleItem, end: number) {
    if (held(item, { start: item.start, end })) return;
    try {
      await update({ id: item.id as Id<"calendarEvents">, end: item.seriesEnd + (end - item.end), now: clock() });
    } catch (e) {
      fail(e, "That could not be resized.");
    }
  }

  async function dropUnscheduled(payload: DropPayload, start: number, personId?: string) {
    const row = unscheduled?.find((r) => r.id === payload.id);
    try {
      if (payload.kind === "task") {
        await setTaskTime({ taskId: payload.id as Id<"opportunityTasks">, startAt: start, endAt: start + 3_600_000 });
        return;
      }
      await book({
        businessId: business._id, type: "consultation", title: `Consultation: ${row?.title ?? "Project"}`, start, end: start + 3_600_000, anytime: false,
        assigneeIds: personId ? [personId as Id<"users">] : personId === "" ? [] : [staff._id as Id<"users">], notes: "", opportunityId: payload.opportunityId as Id<"opportunities">, ...(row?.clientId ? { clientId: row.clientId } : {}), now: clock(),
      });
      toast("The consultation is booked.");
    } catch (e) {
      fail(e, "That could not be booked.");
    }
  }

  const multi = (anchor: HTMLElement, options: { value: string; label: string }[], selected: string[], set: (v: string[]) => void) =>
    popover(anchor, () => <MultiMenu options={options} selected={selected} onChange={set} />, { className: "filter" });

  return (
    <div className="sc fade-in">
      <h1 className="sr">Schedule</h1>
      {showConnect && (
        <div className="sc-connectnote" role="status">
          <span className="sc-connecttext">
            <b>{calendar.connection === null ? "Connect your Zoho Calendar" : "Reconnect your Zoho Calendar"}</b>
            <small>{calendar.connection === null ? "So it matches this one." : "Its connection has stopped working, so it no longer matches this one."}</small>
          </span>
          <Link href="/settings/zoho" className="btn primary">{calendar.connection === null ? "Connect" : "Reconnect"}</Link>
          <button type="button" aria-label="Hide for a week" onClick={() => writeItem("qft-zoho-note", String(clock() + 7 * 86_400_000))}><Icon name="x" size={16} /></button>
        </div>
      )}
      {/* On a desktop sc-head and sc-strip vanish (display: contents) and CSS order keeps month, arrows, Today, Find a Time, filters, tools.
          On a phone the month and Find a Time are the top row and everything else is one row that scrolls sideways. */}
      <div className="sc-bar">
        <div className="sc-nav">
          <div className="sc-head">
            <button
              type="button"
              className="sc-month-btn"
              onClick={(e) => popover(e.currentTarget, (close) => <MiniCalendar dateKey={dateKey} today={today} onPick={(d) => { go(view, d); close(); }} />, { className: "mini" })}
            >
              {monthTitle(dateKey)} <Icon name="chevdown" size={16} />
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!staff.canEdit}
              onClick={() => {
                if (form && !form.editing) {
                  setForm(null);
                  setPicked(undefined);
                  setAvailUsers(null);
                  return;
                }
                openForm({});
              }}
            >
              Find a Time
            </button>
          </div>
          <div className="sc-strip">
            <button type="button" className="btn icon" aria-label="Previous" data-tip="Previous" onClick={() => step(-1)}><Icon name="arrowleft" size={18} /></button>
            <button type="button" className="btn icon" aria-label="Next" data-tip="Next" onClick={() => step(1)}><span style={{ display: "inline-grid", transform: "rotate(180deg)" }}><Icon name="arrowleft" size={18} /></span></button>
            <button type="button" className="btn" onClick={() => go(view, today)}>Today</button>
            <button type="button" className="chip" onClick={(e) => multi(e.currentTarget, TYPE_OPTIONS.map((t) => ({ value: t, label: TYPE_NAME[t] })), types, setTypes)}>Type<span className="sep" /><b>{typeLabel}</b></button>
            {data.everyone && <button type="button" className="chip" onClick={(e) => multi(e.currentTarget, [...roster.map((p) => ({ value: p.id, label: p.id === staff._id ? `${p.name} (me)` : p.name })), { value: "unassigned", label: "Unassigned" }], who, setWho)}>People<span className="sep" /><b>{whoLabel}</b></button>}
            <button type="button" className="chip" onClick={(e) => multi(e.currentTarget, STATUS_OPTIONS.map((s) => ({ value: s[0], label: s[1] })), statuses, setStatuses)}>Status<span className="sep" /><b>{statusLabel}</b></button>
            <div className="sc-tools">
              <span className="sc-info" tabIndex={0} aria-label={`Times shown are in the business time zone (${BUSINESS_TZ})`} data-tip={`Times shown are in the business time zone (${BUSINESS_TZ})`}><Icon name="help" size={20} /></span>
              <div className="sc-views" role="tablist" aria-label="View">
                {VIEWS.map((v) => (
                  <button key={v} type="button" role="tab" aria-selected={view === v} className={`sc-viewbtn${view === v ? " on" : ""}`} onClick={() => go(v, dateKey)}>{v[0].toUpperCase() + v.slice(1)}</button>
                ))}
              </div>
              <button
                type="button"
                className="btn sc-toolmore"
                aria-label="More"
                onClick={(e) =>
                  dropdown(
                    e.currentTarget,
                    [
                      { label: `${showUnscheduled ? "Hide" : "Show"} unscheduled appointments (${unscheduled?.length ?? 0})`, icon: "calendar", onSelect: () => setShowUnscheduled((s) => !s) },
                      { label: "Reschedule and reassign", icon: "timeline", reason: !staff.canEdit ? "Your role can look at this but not change it." : undefined, onSelect: () => setDialog("reschedule") },
                      { label: "Manage crews", icon: "crew", reason: !staff.can("pipelineConstruction", "edit") ? "Your role cannot change crews." : undefined, onSelect: () => setDialog("crews") },
                      { label: "Schedule Settings", icon: "sliders", reason: !staff.canEdit ? "Your role can look at this but not change it." : undefined, onSelect: () => setDialog("settings") },
                    ],
                    { alignRight: true },
                  )
                }
              >
                <Icon name="more" size={18} /> <span>More</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="sc-main">
        <ScheduleGrid
          view={view}
          dateKey={dateKey}
          items={data.items}
          people={view === "day" ? dayPeople : roster}
          showUnassigned={staff.isAdmin && !narrow && (who.length === 0 || who.includes("unassigned")) /* a phone shows only the person's own column (user, 2026-12-08) */}
          hours={hours}
          now={now}
          busy={avail?.busy ?? []}
          canEdit={staff.canEdit}
          onOpenItem={(item, rect) => setPopup((p) => (p?.item.key === item.key ? null : { item, rect }))}
          onEmptySlot={emptySlot}
          onMoveItem={(i, s, p) => void moveItem(i, s, p)}
          onResizeItem={(i, e) => void resizeItem(i, e)}
          onDropUnscheduled={(p, s, who) => void dropUnscheduled(p, s, who)}
          onOpenDay={(d) => go("day", d)}
        />
        {showUnscheduled && <UnscheduledPanel
            businessId={business._id}
            canEdit={staff.canEdit}
            onClose={() => setShowUnscheduled(false)}
            onPick={(row) => openForm(row.kind === "task" ? { kind: "task", title: row.title } : { kind: "consultation", projectId: row.opportunityId as Id<"opportunities">, title: `Consultation: ${row.title}` })}
          />}
      </div>

      {popup && popupItem && (
        <SchedulePopup
          key={popupItem.key}
          item={popupItem}
          anchor={popup.rect}
          people={roster}
          canEdit={staff.canEdit}
          onClose={() => setPopup(null)}
          onEdit={() => openForm({}, popupItem, false)}
          onReschedule={() => { setPopup(null); setMoving({ item: popupItem }); }}
          onReopen={() => { setPopup(null); setReopening(popupItem.id as Id<"calendarEvents">); }}
        />
      )}
      {form && (
        <ScheduleForm
          key={form.n}
          businessId={business._id}
          people={roster}
          hours={hours}
          initial={form.initial}
          editing={form.editing}
          showAvailability={form.availability}
          picked={picked}
          onClose={() => { setForm(null); setPicked(undefined); setAvailUsers(null); }}
          onAvailability={setAvailUsers}
        />
      )}
      {moving && <VisitRescheduleDialog visit={{ ...moving.item, id: moving.item.id as Id<"calendarEvents">, name: itemName(moving.item) }} people={roster} initial={moving.to} onClose={() => setMoving(null)} />}
      {reopening && <ReopenVisitDialog id={reopening} onClose={() => setReopening(null)} />}
      {dialog === "settings" && <ScheduleSettings businessId={business._id} hours={hours} onClose={() => setDialog(null)} />}
      {dialog === "crews" && <CrewsModal businessId={business._id} onClose={() => setDialog(null)} />}
      {dialog === "reschedule" && <RescheduleDialog businessId={business._id} people={roster} todayKey={today} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** A searchable list of ticks, laid out like Jobber's Type and Status filters: the choices, a tick on each
 *  chosen one, and Select All and Clear under them. The ticks are kept here, so they change the moment one is clicked (the menu is drawn once
 *  and does not see the page's state change). Everything ticked is the same as no filter; Clear unticks them so a few can be picked. */
function MultiMenu({ options, selected, onChange }: { options: { value: string; label: string }[]; selected: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const [ticked, setTicked] = useState<string[]>(selected.length === 0 ? options.map((o) => o.value) : selected);
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const apply = (next: string[]) => {
    setTicked(next);
    onChange(next.length === options.length ? [] : next);
  };
  const toggle = (v: string) => apply(ticked.includes(v) ? ticked.filter((t) => t !== v) : [...ticked, v]);
  const all = ticked.length === options.length;
  return (
    <>
      <input className="menu-search" type="search" placeholder="Search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="menu-list" role="listbox" aria-multiselectable="true">
        {shown.map((o) => (
          <button key={o.value} type="button" role="option" aria-selected={ticked.includes(o.value)} className="opt" onClick={() => toggle(o.value)}>
            <span>{o.label}</span>
            {ticked.includes(o.value) && <Icon name="check" size={22} className="tick" />}
          </button>
        ))}
        {shown.length === 0 && <div className="menu-empty">No matches</div>}
      </div>
      <div className="mm-foot">
        <button type="button" className="btn small" onClick={() => apply(options.map((o) => o.value))} disabled={all}>Select All</button>
        <button type="button" className="pl-clear" onClick={() => apply([])} disabled={ticked.length === 0}>Clear</button>
      </div>
    </>
  );
}

/** The little calendar under the month title: pick any day. */
function MiniCalendar({ dateKey, today, onPick }: { dateKey: string; today: string; onPick: (d: string) => void }) {
  const [shown, setShown] = useState(dateKey);
  const days = monthDays(shown);
  const month = parseKey(shown).m;
  return (
    <div className="mini-cal">
      <div className="mini-head">
        <span>{monthTitle(shown)}</span>
        <span>
          <button type="button" aria-label="Previous month" onClick={() => setShown(addMonths(shown, -1))}><Icon name="chevleft" size={18} /></button>
          <button type="button" aria-label="Next month" onClick={() => setShown(addMonths(shown, 1))}><Icon name="chevright" size={18} /></button>
        </span>
      </div>
      <div className="mini-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d} className="mini-dow">{d}</span>)}
        {days.map((d) => (
          <button key={d} type="button" className={`mini-day${parseKey(d).m !== month ? " out" : ""}${d === today ? " today" : ""}${d === dateKey ? " sel" : ""}`} onClick={() => onPick(d)}>{parseKey(d).d}</button>
        ))}
      </div>
    </div>
  );
}

