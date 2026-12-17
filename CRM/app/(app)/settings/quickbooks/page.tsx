import type { Metadata } from "next";
import { Suspense } from "react";
import { QuickBooksSettingsPage } from "@/components/quickbooks-settings-page";
import { QuickBooksSettingsSkeleton } from "@/components/skeletons";

export const metadata: Metadata = { title: "QuickBooks" };

export default function Page() {
  return (
    <Suspense fallback={<QuickBooksSettingsSkeleton />}>
      <QuickBooksSettingsPage />
    </Suspense>
  );
}
