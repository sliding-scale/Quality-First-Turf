import type { Metadata } from "next";
import { SitePlanItemsPage } from "@/components/site-plan-items-page";

export const metadata: Metadata = { title: "Site plan items" };

export default function Page() {
  return <SitePlanItemsPage />;
}
