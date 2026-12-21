import { redirect } from "next/navigation";

// My Zoho moved to /settings/zoho (user, 2026-12-21). This keeps old links and bookmarks working, and the Zoho
// connect step on a backend that still returns to /settings/calendar?zoho=... (production until the next deploy).
export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const sp = await searchParams;
  const zoho = typeof sp.zoho === "string" ? `?zoho=${encodeURIComponent(sp.zoho)}` : "";
  redirect(`/settings/zoho${zoho}`);
}
