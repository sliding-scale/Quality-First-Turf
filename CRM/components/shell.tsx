"use client";

/* The shared shell: top bar, sidebar, and the scrolling main area every page sits in. */

import { brandLogo } from "@/lib/brand";
import { useMutation } from "convex/react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Module } from "@/convex/crm/lib/permissions";
import { setBusiness, useWorkspace } from "@/lib/clients";
import { useZohoMine } from "@/lib/zoho";
import { useTextingStatus, useUnreadTexts } from "@/lib/messages";
import { forgetClientsPlace } from "@/lib/clients-place";
import { useStoredString, writeItem } from "@/lib/store";
import { useThemeSync } from "@/lib/theme";
import { Icon } from "./icon";
import { AccountMenu } from "./account-menu";
import { ErrorBoundary } from "./error-boundary";
import { MessageCenterButton } from "./message-center";
import { NotificationsBell } from "./notifications-bell";
import { useStaff } from "./staff-context";
import { UIProvider, useUI } from "./ui-provider";

type NavItem =
  | { divider: true }
  | { divider?: false; key: string; label: string; icon: string; href?: string; create?: boolean };

const NAV: NavItem[] = [
  { key: "create", label: "Create", icon: "circle-plus", create: true },
  { key: "home", label: "Home", icon: "home", href: "/home" },
  { key: "schedule", label: "Schedule", icon: "calendar", href: "/schedule" },
  { divider: true },
  { key: "clients", label: "Clients", icon: "contact", href: "/clients" },
  { key: "requests", label: "Requests", icon: "inbox", href: "/requests" },
  { key: "quotes", label: "Quotes", icon: "quote", href: "/quotes" },
  { key: "jobs", label: "Jobs", icon: "hammer", href: "/jobs" },
  // View only for now (D-217): the pages open; making or changing anything there stays greyed (lib/billing-view-only.ts).
  { key: "invoices", label: "Invoices", icon: "receipt", href: "/invoices" },
  { key: "payments", label: "Payments", icon: "card", href: "/payments" },
  { divider: true },
  { key: "pipeline", label: "Pipeline", icon: "kanban", href: "/pipeline" },
  { key: "tasks", label: "Tasks", icon: "tasks", href: "/tasks" },
  { key: "stock", label: "Stock", icon: "package", href: "/stock" },
  // The person's own WorkDrive (spec 2026-12-18-zoho-mail-workdrive, section 5), with WorkDrive's own icon (user, 2026-12-21).
  { key: "drive", label: "WorkDrive", icon: "workdrive", href: "/drive" },
  { divider: true },
  // Open to every signed-in staff member for the Email tab (their own Zoho mailbox); Texts and WhatsApp inside stay greyed out (D-119).
  { key: "messages", label: "Messages", icon: "message", href: "/messages" },
];

/** Only Admins see this, in the same group as Messages at the bottom of the sidebar (the backend refuses everyone else anyway). */
const ADMIN_NAV: NavItem[] = [{ key: "team", label: "Manage Team", icon: "user", href: "/settings/users" }];

/** The pipelines in the PRD. */
const PIPELINES: { label: string; href?: string }[] = [
  { label: "Sales", href: "/pipeline" },
  { label: "Preplanning", href: "/pipeline/preplanning" },
  { label: "Construction", href: "/pipeline/construction" },
  { label: "Backend", href: "/pipeline/backend" },
];

/** The permission module behind each sidebar item and each page (PRD 5.5). The backend refuses what a person may not do; this only keeps the
 *  menu and the page tidy. null: open to everyone signed in. */
const NAV_MODULE: Record<string, Module | undefined> = { clients: "clients", requests: "requests", quotes: "quotes", schedule: "schedule", jobs: "jobs", invoices: "invoices", payments: "payments", tasks: "tasks", stock: "pipelinePreplanning", drive: "drive" };
const PIPELINE_MODULE: Record<string, Module> = { Sales: "pipelineSales", Preplanning: "pipelinePreplanning", Construction: "pipelineConstruction", Backend: "pipelineFinance" };
function moduleOfPath(pathname: string): Module | null {
  const first = NAV_MODULE[pathname.split("/")[1] ?? ""];
  if (first) return first;
  if (pathname === "/pipeline" || pathname.startsWith("/pipeline/edit")) return "pipelineSales";
  if (pathname.startsWith("/pipeline/preplanning")) return "pipelinePreplanning";
  if (pathname.startsWith("/pipeline/construction")) return "pipelineConstruction";
  if (pathname.startsWith("/pipeline/backend")) return "pipelineFinance";
  if (pathname.startsWith("/settings/invoices") || pathname.startsWith("/settings/disclaimers")) return "templates";
  return null;
}

/** Clients folds open to Clients and Contacts (D-158). */
const CLIENT_PAGES: { label: string; href: string }[] = [
  { label: "Clients", href: "/clients" },
  { label: "Contacts", href: "/clients/contacts" },
];
function clientItemOn(href: string, pathname: string): boolean {
  const contacts = pathname === "/clients/contacts" || pathname.startsWith("/clients/contacts/");
  return href === "/clients" ? pathname.startsWith("/clients") && !contacts : contacts;
}

/** Sales lives at /pipeline, which is also the prefix of the other pipelines, so it must not match those. */
function pipelineItemOn(href: string, pathname: string): boolean {
  if (href === "/pipeline") return pathname === "/pipeline" || pathname.startsWith("/pipeline/edit");
  return pathname === href || pathname.startsWith(`${href}/`);
}

const RAIL_KEY ="qft-mock-rail";

/** Phones: below this width the sidebar becomes a menu that opens over the page (keep in step with the 700px rules in globals.css). */
const MOBILE_QUERY = "(max-width: 700px)";

function useIsMobile(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(MOBILE_QUERY);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <UIProvider>
      <ShellInner>{children}</ShellInner>
    </UIProvider>
  );
}

/** The business's own logo (D-112): the Quality First Turf one for Landscape and Construction, the Patios one for Patios. */
function BrandMark({ slug }: { slug: string }) {
  const logo = brandLogo(slug);
  return <Image className="brand-logo" src={logo.src} alt="" width={logo.width} height={logo.height} priority />;
}

/** The business switcher. It asks the backend, so it sits behind an error boundary: if the backend says no, the rest of the app still shows. */
function Brand() {
  const { dropdown } = useUI();
  const workspace = useWorkspace();
  const align = useMutation(api.crm.businesses.alignNames);
  const aligning = useRef(false);
  const turfName = workspace.state === "ready" ? workspace.businesses.find((b) => b.slug === "quality-first-turf")?.name : undefined;
  // Also true while any business still has an old name, such as "Quality First Construction".
  const oldName = workspace.state === "ready" && workspace.businesses.some((b) => b.name === "Quality First Construction" || b.name === "Quality First Turf");
  // The stored name was "Quality First Turf". Rename it once, in place, the first time someone opens the CRM (D-066).
  useEffect(() => {
    if (turfName === undefined || (turfName === "Quality First Turf Landscape" && !oldName) || aligning.current) return;
    aligning.current = true;
    void align().catch(() => { aligning.current = false; });
  }, [turfName, oldName, align]);
  return (
    <button
      type="button"
      className="brand"
      aria-label="Switch business"
      onClick={(e) => {
        if (workspace.state !== "ready") return;
        const current = workspace.business._id;
        dropdown(
          e.currentTarget,
          workspace.businesses.map((b) => ({ label: b.name, checked: b._id === current, onSelect: () => setBusiness(b._id) })),
        );
      }}
    >
      <BrandMark slug={workspace.state === "ready" ? workspace.business.slug : "quality-first-turf"} />
      <span className="brand-name">{workspace.state === "ready" ? workspace.business.name : workspace.state === "loading" ? <span className="sk sk-inline" style={{ width: 130, height: 16 }} /> : "Quality First Turf Landscape"}</span>
      <Icon name="chevdown" size={16} />
    </button>
  );
}

/** Shown in place of a page the person has no access to (PRD 5.5). */
function NoAccess() {
  return (
    <div className="empty-state">
      <h2>You do not have access to this</h2>
      <p>Your role does not include this part of the CRM. An Admin can change that in Manage Team.</p>
      <Link className="btn primary" href="/home">Back to Home</Link>
    </div>
  );
}

function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { popover, dropdown, toggleCreate, createOpen } = useUI();
  const staff = useStaff();
  const allowed = (n: NavItem) => {
    if ("divider" in n && n.divider) return true;
    const key = (n as { key: string }).key;
    if (key === "pipeline") return Object.values(PIPELINE_MODULE).some((m) => staff.can(m));
    const m = NAV_MODULE[key];
    return m === undefined || staff.can(m);
  };
  // Dividers only between groups that still have something in them.
  const shown = (staff.isAdmin ? [...NAV, ...ADMIN_NAV] : NAV).filter(allowed);
  const nav = shown.filter((n, i) => !("divider" in n && n.divider) || (i > 0 && i < shown.length - 1 && !("divider" in shown[i - 1] && shown[i - 1].divider)));
  const pageModule = moduleOfPath(pathname);
  const blocked = pageModule !== null && !staff.can(pageModule);
  const pipelines = PIPELINES.filter((p) => staff.can(PIPELINE_MODULE[p.label]));
  const mobile = useIsMobile();
  // The phone menu is open only for the page it was opened on, so going anywhere (any link in it) closes it without an effect.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === pathname;
  const rail = useStoredString(RAIL_KEY, "0") === "1";
  // The person's fold or unfold of the Pipeline list, remembered only for the page it was made on: going to any other page forgets it, so the list
  // is open on a pipeline page and folded everywhere else.
  // The same for the Clients list (D-158), each group on its own.
  const [groupChoice, setGroupChoice] = useState<Record<string, { path: string; open: boolean }>>({});
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // The person's Inbox unread count, kept by the background mail sync (a count, not mail), beside Messages.
  const zoho = useZohoMine();
  const inboxUnread = zoho?.account?.mailEnabled && zoho.account.status === "connected" ? (zoho.account.inboxUnread ?? 0) : 0;
  // Unread texts join it once texting is connected (until then the Texts tab is closed, D-119). WhatsApp is logged by hand, so it has none yet.
  const workspace = useWorkspace();
  const textBusiness = workspace.state === "ready" && staff.can("messages") ? workspace.business._id : undefined;
  const texting = useTextingStatus(textBusiness);
  const unreadTexts = useUnreadTexts(textBusiness, texting?.connected === true) ?? 0;
  const messagesUnread = inboxUnread + unreadTexts;
  const mainRef = useRef<HTMLElement>(null);

  const active = pathname === "/home" || pathname === "/" ? "home" : pathname.startsWith("/clients") ? "clients" : pathname.startsWith("/requests") ? "requests" : pathname.startsWith("/quotes") ? "quotes" : pathname.startsWith("/jobs") ? "jobs" : pathname.startsWith("/invoices") ? "invoices" : pathname.startsWith("/payments") ? "payments" : pathname.startsWith("/schedule") ? "schedule" : pathname.startsWith("/pipeline") || pathname.startsWith("/opportunities") ? "pipeline" : pathname.startsWith("/tasks") ? "tasks" : pathname.startsWith("/stock") ? "stock" : pathname.startsWith("/drive") ? "drive" : pathname.startsWith("/messages") ? "messages" : pathname.startsWith("/settings/users") ? "team" : "";

  // The collapsed sidebar is a class on <html>, so a small script in layout.tsx can set it before first paint.
  useEffect(() => {
    document.documentElement.classList.toggle("rail", rail);
  }, [rail]);
  // Light, Dark or Match my device, this device's own choice (D-265).
  useThemeSync();

  // The main area scrolls on its own, so reset it when the page changes.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  // "/" jumps to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName ?? "";
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Escape closes the phone menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuPath(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className={menuOpen ? "app menu-open" : "app"}>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <header className="topbar">
        <button
          type="button"
          className="menu-btn"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="main-nav"
          onClick={() => setMenuPath(menuOpen ? null : pathname)}
        >
          <Icon name="menu" size={24} />
          Menu
        </button>
        {/* On a phone the business name moves into the menu, to leave room for the buttons. */}
        <span className="brand-slot">
          <ErrorBoundary fallback={<span className="brand"><BrandMark slug="quality-first-turf" /><span className="brand-name">Quality First Turf Landscape</span></span>}>
            <Brand />
          </ErrorBoundary>
        </span>
        <span className="grow" />
        <form
          className="search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (search.trim()) router.push("/clients?q=" + encodeURIComponent(search.trim()));
          }}
        >
          <Icon name="search" size={18} />
          <input
            ref={searchRef}
            type="search"
            placeholder="Press / to search"
            aria-label="Search clients, projects, quotes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </form>
        <MessageCenterButton />
        <NotificationsBell />
        <button
          className="icon-btn"
          type="button"
          aria-label="Settings and account"
          aria-haspopup="menu"
          onClick={(e) => popover(e.currentTarget, (close) => <AccountMenu close={close} />, { className: "account", alignRight: true })}
        >
          <Icon name="sliders" size={24} />
        </button>
      </header>

      <div className="menu-backdrop" aria-hidden="true" onClick={() => setMenuPath(null)} />

      <nav className="sidebar" id="main-nav" aria-label="Main" inert={mobile && !menuOpen}>
        <div className="sidebar-brand">
          <ErrorBoundary fallback={<span className="brand"><BrandMark slug="quality-first-turf" /><span className="brand-name">Quality First Turf Landscape</span></span>}>
            <Brand />
          </ErrorBoundary>
        </div>
        <div className="nav">
          {nav.map((n, i) => {
            if (n.divider) return <hr key={i} className="divider" />;
            if (n.create) {
              return (
                <button
                  key={n.key}
                  type="button"
                  className={createOpen ? "item open" : "item"}
                  title="Create"
                  onClick={(e) => toggleCreate(e.currentTarget)}
                >
                  {createOpen ? (
                    <>
                      <span className="xcircle">
                        <Icon name="x" size={14} />
                      </span>
                      <span className="label">Create</span>
                    </>
                  ) : (
                    <>
                      <Icon name={n.icon} size={24} />
                      <span className="label">{n.label}</span>
                    </>
                  )}
                </button>
              );
            }
            const count = n.key === "messages" ? messagesUnread : 0;
            const inner = (
              <>
                <Icon name={n.icon} size={24} />
                <span className="label">{n.label}</span>
                {count > 0 && <span className="nav-count" aria-label={`${count} unread`}>{count > 99 ? "99+" : count}</span>}
              </>
            );
            if (n.href) {
              const on = n.key === active;
              // A sidebar tab always opens its first page. The Clients list's saved place is dropped, so only Back from a client page (which reads
              // it) returns to where the person was.
              const openClients = (e: MouseEvent<HTMLAnchorElement>) => {
                if (n.key !== "clients" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                forgetClientsPlace();
              };
              if (n.key === "pipeline" || n.key === "clients") {
                // Pipeline opens the list of pipelines; Clients opens Clients and Contacts.
                const choice = groupChoice[n.key];
                const open = choice && choice.path === pathname ? choice.open : on;
                const subId = `${n.key}-sub`;
                const items = n.key === "pipeline" ? pipelines : CLIENT_PAGES;
                const itemOn = n.key === "pipeline" ? pipelineItemOn : clientItemOn;
                return (
                  <div key={n.key} className="nav-group">
                    {/* The click only folds or unfolds the list; the person picks the pipeline from it (user, 2026-11-29). */}
                    <button
                      type="button"
                      className={on ? "item on-path" : "item"}
                      title={n.label}
                      aria-expanded={open}
                      aria-controls={subId}
                      onClick={(e) => {
                        // The narrow and collapsed sidebars have no room for the list, so there it opens as a menu.
                        const list = document.getElementById(subId);
                        if (list && getComputedStyle(list).display === "none") dropdown(e.currentTarget, items.map((p) => ({ label: p.label, disabled: !p.href, onSelect: () => { if (p.href) { if (p.href === "/clients") forgetClientsPlace(); router.push(p.href); } } })));
                        else setGroupChoice((all) => ({ ...all, [n.key]: { path: pathname, open: !open } }));
                      }}
                    >
                      {inner}
                      <span className={open ? "chev open" : "chev"}><Icon name="chevdown" size={16} /></span>
                    </button>
                    <div className={open ? "nav-sub open" : "nav-sub"} id={subId} inert={!open}>
                      <div className="nav-sub-in">
                        {items.map((p) =>
                          p.href ? (
                            <Link key={p.label} className={itemOn(p.href, pathname) ? "subitem active" : "subitem"} href={p.href} aria-current={itemOn(p.href, pathname) ? "page" : undefined} onClick={p.href === "/clients" ? openClients : undefined}>{p.label}</Link>
                          ) : (
                            <span key={p.label} className="subitem soon" aria-disabled="true" title={`${p.label} is not available yet`}>{p.label}</span>
                          ),
                        )}
                      </div>
                    </div>
                  </div>
                );
              }
              return (
                <Link key={n.key} className={on ? "item active" : "item"} href={n.href} title={n.label} aria-current={on ? "page" : undefined} onClick={openClients}>
                  {inner}
                </Link>
              );
            }
            return (
              <span key={n.key} className="item soon" aria-disabled="true" title={`${n.label} is not available yet`}>
                {inner}
              </span>
            );
          })}
        </div>
        <button type="button" className="collapse" aria-label="Collapse menu" onClick={() => writeItem(RAIL_KEY, rail ? "0" : "1")}>
          <Icon name="arrowleft" size={24} />
          <span className="label">Collapse</span>
        </button>
      </nav>

      <main className="main" id="main" tabIndex={-1} ref={mainRef}>
        <div className="page">{blocked ? <NoAccess /> : children}</div>
      </main>
    </div>
  );
}
