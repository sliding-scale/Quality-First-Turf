import { redirect } from "next/navigation";

/* Invoices and payments are view only for now (D-217): making or editing one goes back to the list. Delete this file to bring it back. */
export default function Layout() {
  redirect("/payments");
}
