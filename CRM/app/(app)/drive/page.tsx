import type { Metadata } from "next";
import { DrivePage, type DriveTab } from "@/components/drive-page";

export const metadata: Metadata = { title: "WorkDrive" };

/* WorkDrive: My files (the default), Shared and Projects (spec 2026-12-18-zoho-mail-workdrive, section 5). */
export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { tab } = await searchParams;
  const chosen: DriveTab = tab === "shared" ? "shared" : tab === "projects" ? "projects" : "my";
  return <DrivePage tab={chosen} />;
}
