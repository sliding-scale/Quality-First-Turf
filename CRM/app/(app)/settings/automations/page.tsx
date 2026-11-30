import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Automations" };

/* Greyed out for now: automations are later work (user, 2026-11-30). The screen itself is kept in components/automations-page.tsx. */
export default function Page() {
  return (
    <div className="empty-state">
      <h2>Automations are not available yet</h2>
      <p>They will be added later.</p>
      <Link className="btn primary" href="/settings/businesses">Back to Settings</Link>
    </div>
  );
}
