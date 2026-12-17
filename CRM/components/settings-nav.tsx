"use client";

/* The navigation down the left of every Settings page, like Jobber's: a title, then groups of links with the current page in
   green. Only the pages that exist are listed (D-024); Businesses holds each business's contact details (D-112). */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Icon } from "./icon";
import { useStaff } from "./staff-context";
import { useActiveInView } from "@/lib/use-active-in-view";

export function SettingsNav() {
  const pathname = usePathname();
  const staff = useStaff();
  const showItems = staff.isAdmin || staff.can("settings");
  const strip = useActiveInView<HTMLElement>(pathname);

  return (
    // On a phone the list shows only on /settings itself, as its own page; a setting opens full screen with a way back (user, 2026-12-08).
    <nav ref={strip} className={`settings-nav${pathname === "/settings" ? " is-index" : ""}`} aria-label="Settings">
      <h2>Settings</h2>
      <div className="group">
        <div className="group-title">Personal</div>
        <Link href="/settings/calendar" className={pathname.startsWith("/settings/calendar") ? "active" : undefined} aria-current={pathname.startsWith("/settings/calendar") ? "page" : undefined}>
          My calendar
        </Link>
      </div>
      {(staff.isAdmin || staff.can("templates")) && (
        <div className="group">
          <div className="group-title">Business management</div>
          {staff.isAdmin && (
            <Link href="/settings/general" className={pathname.startsWith("/settings/general") ? "active" : undefined} aria-current={pathname.startsWith("/settings/general") ? "page" : undefined}>
              General
            </Link>
          )}
          {staff.isAdmin && (
            <Link href="/settings/businesses" className={pathname.startsWith("/settings/businesses") ? "active" : undefined} aria-current={pathname.startsWith("/settings/businesses") ? "page" : undefined}>
              Businesses
            </Link>
          )}
          {/* Greyed out: automations are later work (user, 2026-11-30). */}
          {staff.isAdmin && <span className="settings-soon" aria-disabled="true" title="Automations are not available yet">Automations</span>}
          {staff.can("templates") && <span className="settings-soon" aria-disabled="true" title="Invoices are not available yet">Invoices</span>}
          <Link href="/settings/products" className={pathname.startsWith("/settings/products") ? "active" : undefined} aria-current={pathname.startsWith("/settings/products") ? "page" : undefined}>
            Products &amp; Services
          </Link>
          {staff.isAdmin && <span className="settings-soon" aria-disabled="true" title="Phone numbers are not available yet">Phone numbers</span>}
          {staff.isAdmin && (
            <Link href="/settings/quickbooks" className={pathname.startsWith("/settings/quickbooks") ? "active" : undefined} aria-current={pathname.startsWith("/settings/quickbooks") ? "page" : undefined}>
              QuickBooks
            </Link>
          )}
          {staff.can("pipelineConstruction") && (
            <Link href="/settings/crews" className={pathname.startsWith("/settings/crews") ? "active" : undefined} aria-current={pathname.startsWith("/settings/crews") ? "page" : undefined}>
              Crews
            </Link>
          )}
          {staff.can("pipelinePreplanning") && (
            <Link href="/settings/suppliers" className={pathname.startsWith("/settings/suppliers") ? "active" : undefined} aria-current={pathname.startsWith("/settings/suppliers") ? "page" : undefined}>
              Suppliers
            </Link>
          )}
          {staff.can("pipelinePreplanning") && (
            <Link href="/settings/kits" className={pathname.startsWith("/settings/kits") ? "active" : undefined} aria-current={pathname.startsWith("/settings/kits") ? "page" : undefined}>
              Kits
            </Link>
          )}
          {staff.can("pipelinePreplanning") && (
            <Link href="/settings/materials" className={pathname.startsWith("/settings/materials") ? "active" : undefined} aria-current={pathname.startsWith("/settings/materials") ? "page" : undefined}>
              Materials
            </Link>
          )}
          <Link href="/settings/disclaimers" className={pathname.startsWith("/settings/disclaimers") ? "active" : undefined} aria-current={pathname.startsWith("/settings/disclaimers") ? "page" : undefined}>
            Disclaimers
          </Link>
          {showItems && (
          <Link href="/settings/site-plan-items" className={pathname.startsWith("/settings/site-plan-items") ? "active" : undefined} aria-current={pathname.startsWith("/settings/site-plan-items") ? "page" : undefined}>
            Site plan items
          </Link>
          )}
          {showItems && (
          <Link href="/settings/ai-pictures" className={pathname.startsWith("/settings/ai-pictures") ? "active" : undefined} aria-current={pathname.startsWith("/settings/ai-pictures") ? "page" : undefined}>
            AI pictures
          </Link>
          )}
        </div>
      )}
      {!(staff.isAdmin || staff.can("templates")) && showItems && (
        <div className="group">
          <div className="group-title">Business management</div>
          <Link href="/settings/site-plan-items" className={pathname.startsWith("/settings/site-plan-items") ? "active" : undefined} aria-current={pathname.startsWith("/settings/site-plan-items") ? "page" : undefined}>
            Site plan items
          </Link>
          <Link href="/settings/ai-pictures" className={pathname.startsWith("/settings/ai-pictures") ? "active" : undefined} aria-current={pathname.startsWith("/settings/ai-pictures") ? "page" : undefined}>
            AI pictures
          </Link>
        </div>
      )}
      {staff.isAdmin && (
        <>
          <div className="group">
            <div className="group-title">Team organization</div>
            <Link href="/settings/users" className={pathname.startsWith("/settings/users") ? "active" : undefined} aria-current={pathname.startsWith("/settings/users") ? "page" : undefined}>
              Manage Team
            </Link>
          </div>
        </>
      )}
    </nav>
  );
}

/** /settings: on a wide screen it goes straight to the first setting; on a phone the list above is the whole page. */
export function SettingsHome() {
  const router = useRouter();
  const { isAdmin } = useStaff();
  useEffect(() => {
    if (!window.matchMedia("(max-width: 700px)").matches) router.replace(isAdmin ? "/settings/users" : "/settings/calendar");
  }, [router, isAdmin]);
  return null;
}

/** On a phone, above each setting: the way back to the list. Manage Team is also opened from the sidebar, so it has none (user, 2026-12-08). */
export function SettingsBack() {
  const pathname = usePathname();
  if (pathname === "/settings" || pathname.startsWith("/settings/users")) return null;
  return (
    <Link href="/settings" className="settings-back">
      <Icon name="arrowleft" size={18} /> Settings
    </Link>
  );
}
