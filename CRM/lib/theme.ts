"use client";

/* The dark theme (D-265): each person's choice of Light, Dark or Match my device, kept on this device (not on the account). The page
   is dark when html has the class "dark"; app/layout.tsx sets it before first paint and useThemeSync (in the shell) keeps it in step.
   Only staff pages are ever dark: the shell is not on customer, sign-in or hand-off pages, and the layout script skips them. */

import { useEffect, useSyncExternalStore } from "react";
import { useStoredString, writeItem } from "./store";

export type ThemeChoice = "light" | "dark" | "system";
export const THEME_KEY = "qft-theme";
export const THEME_CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match my device" },
];

const asChoice = (v: string): ThemeChoice => (v === "dark" || v === "system" ? v : "light");

export function useThemeChoice(): [ThemeChoice, (c: ThemeChoice) => void] {
  return [asChoice(useStoredString(THEME_KEY, "light")), (c) => writeItem(THEME_KEY, c)];
}

const DARK_QUERY = "(prefers-color-scheme: dark)";
function subscribeDevice(cb: () => void) {
  const mq = window.matchMedia(DARK_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** Puts html.dark on or off for the choice (following the device's own setting for "Match my device"), and takes it off when the
 *  shell goes away (signing out leads to the light sign-in page). */
export function useThemeSync() {
  const [choice] = useThemeChoice();
  const deviceDark = useSyncExternalStore(subscribeDevice, () => window.matchMedia(DARK_QUERY).matches, () => false);
  const dark = choice === "dark" || (choice === "system" && deviceDark);
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#101417" : "#ffffff");
  }, [dark]);
  useEffect(() => () => {
    document.documentElement.classList.remove("dark");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#ffffff");
  }, []);
}
