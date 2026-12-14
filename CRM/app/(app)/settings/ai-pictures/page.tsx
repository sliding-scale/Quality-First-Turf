import type { Metadata } from "next";
import { AiPicturesSettings } from "@/components/ai-pictures-settings";

export const metadata: Metadata = { title: "AI pictures" };

export default function Page() {
  return <AiPicturesSettings />;
}
