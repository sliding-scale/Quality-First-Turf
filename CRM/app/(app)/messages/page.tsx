import type { Metadata } from "next";
import { MessagesPage, type MessagesTab } from "@/components/messages-page";

export const metadata: Metadata = { title: "Messages" };

/* Messages: Email (the person's own Zoho mailbox) is the default tab. Texts and WhatsApp stay greyed out until they are connected (D-119). */
export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { tab } = await searchParams;
  const chosen: MessagesTab = tab === "texts" || tab === "whatsapp" ? tab : "email";
  return <MessagesPage tab={chosen} />;
}
