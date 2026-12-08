import type { Metadata } from "next";
import { SettingsHome } from "@/components/settings-nav";

export const metadata: Metadata = { title: "Settings" };

/** Settings from the gear menu (user, 2026-12-08): on a phone the list of settings is the page; on a wider screen, where the list is
 *  always down the left, it opens Manage Team (an Admin) or My calendar. */
export default function Page() {
  return <SettingsHome />;
}
