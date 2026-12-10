/* Invoices and Payments can be opened and read, and nothing else (D-217, user, 2026-12-10): making, editing, sending, collecting, voiding,
   notes and export stay greyed. Set this to false to bring the rest back (the D-151 links elsewhere stay greyed until restored). */
export const BILLING_VIEW_ONLY = true;
export const VIEW_ONLY_TIP = "Not available yet: invoices and payments are view only for now";
