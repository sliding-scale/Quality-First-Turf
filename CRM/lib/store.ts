"use client";

/* A tiny localStorage-backed store for the sample-data stage (D-013). Values are strings so that
   useSyncExternalStore snapshots stay stable. Every read and write is wrapped: storage can be blocked,
   and the screens must still work for that page load. */

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

// If storage is unavailable, writes still apply for this page load.
const memory = new Map<string, string>();

export function readItem(key: string): string | null {
  try {
    const v = localStorage.getItem(key);
    if (v !== null) return v;
  } catch {
    /* storage unavailable */
  }
  return memory.get(key) ?? null;
}

export function writeItem(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the in-memory copy still works for this page load */
  }
  emit();
}

export function removeItem(key: string) {
  const had = memory.delete(key);
  let stored = false;
  try {
    stored = localStorage.getItem(key) !== null;
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
  if (had || stored) emit();
}

/** Every stored value whose key starts with `prefix`, as one string (key order), so useSyncExternalStore snapshots stay stable. */
function itemsWithPrefix(prefix: string): string {
  const found = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) found.set(k, localStorage.getItem(k) ?? "");
    }
  } catch {
    /* storage unavailable: this page load's own copies */
    for (const [k, v] of memory) if (k.startsWith(prefix)) found.set(k, v);
  }
  return JSON.stringify([...found.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v));
}

/** The stored values whose keys start with `prefix`, as a JSON array of strings ("[]" on the server and during hydration). Follows
 *  changes made in this tab and in other tabs. */
export function useStoredPrefix(prefix: string): string {
  return useSyncExternalStore(subscribe, () => itemsWithPrefix(prefix), () => "[]");
}

/** This tab's own copy of a value (sessionStorage), for view state that should not follow the person to another tab, such as the site
 *  plan grid's zoom (D-220). Null if missing or storage is blocked. */
export function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the view is simply not remembered */
  }
}

/** The stored string for `key`, or `fallback` (also used on the server and during hydration). */
export function useStoredString(key: string, fallback: string): string {
  return useSyncExternalStore(
    subscribe,
    () => readItem(key) ?? fallback,
    () => fallback,
  );
}

const noopSubscribe = () => () => {};

/** False on the server and during hydration, true afterwards. Screens that depend on the browser render only when true. */
export function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}
