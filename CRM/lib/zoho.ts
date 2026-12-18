"use client";

/* Hooks over api.crm.zohoAccount.* for the My Zoho page (and later the mail and files screens that need to know whether Zoho is on). */

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

export type ZohoService = "calendar" | "mail" | "drive";

/** The caller's own Zoho connection: undefined while loading. No tokens. */
export function useZohoMine() {
  return useQuery(api.crm.zohoAccount.mine, {});
}

export function useZohoActions() {
  return {
    setService: useMutation(api.crm.zohoAccount.setService),
    setCalendarBusiness: useMutation(api.crm.zohoAccount.setCalendarBusiness),
    syncNow: useMutation(api.crm.zohoAccount.syncNow),
    disconnect: useMutation(api.crm.zohoAccount.disconnect),
    start: useMutation(api.crm.calendarConnect.start),
  };
}
