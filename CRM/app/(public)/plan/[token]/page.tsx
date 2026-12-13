import type { Metadata } from "next";
import { ClientSitePlanApp } from "@/components/client-site-plan";

// The link is a secret: keep it out of search engines and referrers.
export const metadata: Metadata = { title: "Site plan", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ClientSitePlanApp token={token} />;
}
