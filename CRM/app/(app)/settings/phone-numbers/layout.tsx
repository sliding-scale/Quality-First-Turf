import { redirect } from "next/navigation";

/* Phone numbers are greyed out for now (user, 2026-11-30). Delete this file to bring the page back. */
export default function Layout() {
  redirect("/settings/businesses");
}
