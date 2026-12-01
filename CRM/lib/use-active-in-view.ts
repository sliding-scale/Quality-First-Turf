"use client";

import { useEffect, useRef } from "react";

/** For a strip of tabs or links that slides sideways on a phone: brings the `.active` one into view when `key` changes. Only the strip
 *  moves, never the page. */
export function useActiveInView<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const strip = ref.current;
    const active = strip?.querySelector<HTMLElement>(".active");
    if (!strip || !active || strip.scrollWidth <= strip.clientWidth) return;
    const a = active.getBoundingClientRect();
    strip.scrollLeft += a.left - strip.getBoundingClientRect().left - (strip.clientWidth - a.width) / 2;
  }, [key]);
  return ref;
}
