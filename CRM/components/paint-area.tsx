"use client";

/* "Paint the area" (D-221): the photo full screen, painted over with a finger or the mouse where the grass should go. Done gives a copy of the
   photo, at most 1536 px on its long side, with the painted part tinted magenta at 45%; the prompt tells Gemini to change only that part.
   It is drawn inside the "Generate with AI" dialog, so that dialog's focus trap and Escape key cover it. */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { BRUSH, brushPx, MAX_SIDE, scaleToFit, TINT, toImagePoint, type Stroke } from "@/lib/ai-picture";

/** The photo drawn once at most 1536 px; the full-size decoded bitmap is closed straight after, so a large phone photo is not kept in memory. */
type Loaded = { base: HTMLCanvasElement; w: number; h: number };

function drawStroke(g: CanvasRenderingContext2D, s: Stroke, w: number, h: number) {
  const width = brushPx(s.size, w, h);
  g.fillStyle = TINT.color;
  g.strokeStyle = TINT.color;
  g.lineWidth = width;
  g.lineCap = "round";
  g.lineJoin = "round";
  const [first, ...rest] = s.points;
  if (!first) return;
  if (rest.length === 0) {
    g.beginPath();
    g.arc(first.x * w, first.y * h, width / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  g.moveTo(first.x * w, first.y * h);
  for (const p of rest) g.lineTo(p.x * w, p.y * h);
  g.stroke();
}

export function PaintArea({ url, onDone, onCancel }: { url: string; onDone: (painted: Blob) => void; onCancel: () => void }) {
  const [image, setImage] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [size, setSize] = useState<number>(BRUSH.start);
  const [busy, setBusy] = useState(false);
  const photo = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Stroke | null>(null);
  /** The one pointer painting; a second finger is ignored until it lifts. */
  const active = useRef<number | null>(null);

  // The photo is read as bytes (the storage address allows it), so the canvas can be saved; the photo's own turn (EXIF) is applied.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("photo");
        const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: "from-image" });
        const fit = scaleToFit(bitmap.width, bitmap.height, MAX_SIDE);
        const base = document.createElement("canvas");
        base.width = fit.w;
        base.height = fit.h;
        base.getContext("2d")?.drawImage(bitmap, 0, 0, fit.w, fit.h);
        bitmap.close();
        if (live) setImage({ base, ...fit });
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [url]);

  useEffect(() => {
    if (!image || !photo.current) return;
    photo.current.getContext("2d")?.drawImage(image.base, 0, 0);
  }, [image]);

  // Undo and Clear draw the strokes again from the list.
  useEffect(() => {
    const g = mask.current?.getContext("2d");
    if (!g || !image) return;
    g.clearRect(0, 0, image.w, image.h);
    for (const s of strokes) drawStroke(g, s, image.w, image.h);
  }, [strokes, image]);

  function point(e: ReactPointerEvent<HTMLCanvasElement>) {
    return toImagePoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
  }
  function start(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!image || busy || active.current !== null) return;
    active.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = { size, points: [point(e)] };
    const g = e.currentTarget.getContext("2d");
    if (g) drawStroke(g, drawing.current, image.w, image.h);
  }
  function move(e: ReactPointerEvent<HTMLCanvasElement>) {
    const s = drawing.current;
    if (!s || !image || e.pointerId !== active.current) return;
    const last = s.points[s.points.length - 1];
    const p = point(e);
    s.points.push(p);
    const g = e.currentTarget.getContext("2d");
    if (g) drawStroke(g, { size: s.size, points: [last, p] }, image.w, image.h);
  }
  function end(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (e.pointerId !== active.current) return;
    active.current = null;
    const s = drawing.current;
    drawing.current = null;
    if (s) setStrokes((all) => [...all, s]);
  }

  function done() {
    if (!image || strokes.length === 0) return;
    setBusy(true);
    const out = document.createElement("canvas");
    out.width = image.w;
    out.height = image.h;
    const g = out.getContext("2d");
    if (!g || !mask.current) { setBusy(false); return; }
    g.drawImage(image.base, 0, 0);
    g.globalAlpha = TINT.alpha;
    g.drawImage(mask.current, 0, 0);
    out.toBlob((blob) => { if (blob) onDone(blob); else setBusy(false); }, "image/jpeg", 0.9);
  }

  return (
    <div className="ag-paint">
      <div className="ag-painthead">
        <h2>Paint the area</h2>
        <p>Paint over the part to change with your finger, then tap Done.</p>
      </div>
      <div className="ag-paintstage">
        {failed ? (
          <p className="ag-painterr" role="alert">The photo could not be opened for painting. Close this and try again.</p>
        ) : !image ? (
          <div className="sk ag-paintsk" role="status" aria-label="Opening the photo" />
        ) : (
          <div className="ag-canvases" style={{ "--r": image.w / image.h } as CSSProperties}>
            <canvas ref={photo} width={image.w} height={image.h} aria-hidden="true" />
            <canvas
              ref={mask}
              width={image.w}
              height={image.h}
              className="ag-mask"
              style={{ opacity: TINT.alpha }}
              aria-label="The photo. Paint over the part to change."
              role="img"
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
            />
          </div>
        )}
      </div>
      <div className="ag-painttools">
        <label className="ag-brush">
          <span>Brush size</span>
          <input type="range" min={BRUSH.min} max={BRUSH.max} step={1} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <div className="ag-paintbtns">
          <button type="button" className="btn plain" disabled={strokes.length === 0 || busy} onClick={() => setStrokes((all) => all.slice(0, -1))}>Undo</button>
          <button type="button" className="btn plain" disabled={strokes.length === 0 || busy} onClick={() => setStrokes([])}>Clear</button>
          <span className="ag-gap" />
          <button type="button" className="btn plain" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="btn primary" disabled={strokes.length === 0 || busy || !image} onClick={done}>{busy ? "Saving…" : "Done"}</button>
        </div>
      </div>
    </div>
  );
}
