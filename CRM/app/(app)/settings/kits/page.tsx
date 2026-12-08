import type { Metadata } from "next";
import { KitsPage } from "@/components/material-kits";

export const metadata: Metadata = { title: "Kits" };

export default function Page() {
  return <KitsPage />;
}
