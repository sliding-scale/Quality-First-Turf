import type { Metadata } from "next";
import { Suspense } from "react";
import { ZohoSettingsPage } from "@/components/zoho-settings-page";
import { ZohoSettingsSkeleton } from "@/components/skeletons";

export const metadata: Metadata = { title: "My Zoho" };

export default function Page() {
  return (
    <Suspense fallback={<ZohoSettingsSkeleton />}>
      <ZohoSettingsPage />
    </Suspense>
  );
}
