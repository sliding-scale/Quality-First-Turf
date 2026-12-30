"use client";

/* A picture shown full screen inside the page (CRM D-259, copied from CRM/components/intake/image-viewer.tsx on 2026-12-30). It replaces
   "open in a new tab": in the app installed on the phone's home screen a new tab has no back button, so the person was stuck on the picture. Closes with the X, Esc, a tap on the dark around the picture, or the phone's
   back gesture (a history entry is added while it is open). */

import { Maximize2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function ImageViewerButton({ src, label }: { src: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="open-image"
        aria-label={label}
        title="View full size"
        onClick={(e) => {
          // The button sits inside a product's <label>: it must not tick or untick the product.
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Maximize2 size={16} aria-hidden="true" />
      </button>
      {open ? <ImageViewer src={src} label={label} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const LEAVE_MS = 160;

function ImageViewer({ src, label, onClose }: { src: string; label: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [leaving, setLeaving] = useState(false);
  const closing = useRef(false);
  const latestClose = useRef(onClose);
  useEffect(() => {
    latestClose.current = onClose;
  });

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!d.open) d.showModal();
    // The back gesture closes the picture instead of leaving the page (once, though React may run this twice in development).
    if (!window.history.state?.imageViewer) window.history.pushState({ ...window.history.state, imageViewer: true }, "");
    const onPop = () => finish(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** Plays the closing fade, then unmounts. `fromButton`: also takes back the history entry added on opening. */
  function finish(fromButton: boolean) {
    if (closing.current) return;
    closing.current = true;
    if (fromButton && window.history.state?.imageViewer) window.history.back();
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setLeaving(true);
    window.setTimeout(() => {
      dialog.current?.close();
      latestClose.current();
    }, calm ? 0 : LEAVE_MS);
  }

  return (
    <dialog
      ref={dialog}
      className={`image-viewer${leaving ? " is-leaving" : ""}`}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        finish(true);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) finish(true);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a full-size picture already loaded on the page */}
      <img src={src} alt="" onClick={(e) => e.stopPropagation()} />
      <button type="button" className="image-viewer__close" aria-label="Close the picture" onClick={() => finish(true)} autoFocus>
        <X size={22} aria-hidden="true" />
      </button>
    </dialog>
  );
}
