import { redirect } from "next/navigation";

/* Invoices and payments are greyed out for now (user, 2026-11-30). Delete this file to bring these pages back. */
export default function Layout() {
  redirect("/settings/businesses");
}
