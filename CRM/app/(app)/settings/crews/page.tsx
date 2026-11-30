import type { Metadata } from "next";
import { CrewsPage } from "@/components/crews-page";

export const metadata: Metadata = { title: "Crews" };

export default function Page() {
  return <CrewsPage />;
}
