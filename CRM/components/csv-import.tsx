"use client";

/* The import card of Materials and Kits (client feedback, 2026-12-29), copied from Products & Services: the file is read here, checked with a
   dry run, then sent in batches, and every row that could not be used is listed and can be downloaded with its reason (CRM rule 6). */

import { useState, type ReactNode } from "react";
import { parseCsv, type ImportProblem } from "@/convex/crm/lib/catalogue";
import { failure } from "@/lib/pipeline";
import { useUI } from "./ui-provider";

/** Saves a text file the person asked for (an export, a sample, the rows that failed). */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ImportReport = { created: number; updated: number; errors: { line: number; name: string; message: string }[] };
export type ReadFile<T> = { items: T[]; problems: ImportProblem[]; headerProblem: string | null; rowsRead: number };

/** The file box (opened from More Actions) and, once a file is chosen, its check and report. `send` does the batching. */
export function CsvImportCard<T>({ title, hint, noun, updatedWord, note, problemsFile, input, read, send }: {
  title: string; hint: ReactNode; noun: string; updatedWord: string; note?: string; problemsFile: string;
  input: React.RefObject<HTMLInputElement | null>;
  read: (text: string) => ReadFile<T>;
  send: (items: T[], dryRun: boolean) => Promise<ImportReport>;
}) {
  const { toast } = useUI();
  const [file, setFile] = useState<{ name: string; header: string[]; raw: string[][]; parsed: ReadFile<T> } | null>(null);
  const [phase, setPhase] = useState<"idle" | "checking" | "ready" | "importing" | "done">("idle");
  const [report, setReport] = useState<ImportReport | null>(null);

  async function choose(f: File | undefined) {
    if (!f) return;
    setReport(null);
    const text = await f.text();
    const parsed = read(text);
    const raw = parseCsv(text);
    setFile({ name: f.name, header: raw[0] ?? [], raw, parsed });
    setPhase("idle");
    if (parsed.headerProblem || parsed.items.length === 0) return;
    setPhase("checking");
    try {
      setReport(await send(parsed.items, true));
      setPhase("ready");
    } catch (e) {
      toast(failure(e, "The file could not be checked."));
      setPhase("idle");
    }
  }

  async function doImport() {
    if (!file) return;
    setPhase("importing");
    try {
      setReport(await send(file.parsed.items, false));
      setPhase("done");
      toast("Import finished.");
    } catch (e) {
      toast(failure(e, "The import stopped. What was already added stays; run it again to finish."));
      setPhase("ready");
    }
  }

  // The rows that could not be used, as a file with the reason added, so they can be fixed and imported again.
  function downloadProblems() {
    if (!file) return;
    const lines = [...file.parsed.problems.map((p) => ({ why: p.message, cells: p.raw })), ...(report?.errors ?? []).map((e) => ({ why: e.message, cells: file.raw[e.line - 1] ?? [] }))];
    const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    download(problemsFile, [[...file.header, "Why it was not imported"].map(esc).join(","), ...lines.map((l) => [...l.cells, l.why].map(esc).join(","))].join("\r\n") + "\r\n");
  }

  const listed = [...(file?.parsed.problems ?? []), ...(report?.errors ?? [])].sort((a, b) => a.line - b.line);
  const box = <input ref={input} type="file" accept=".csv,text/csv" hidden disabled={phase === "checking" || phase === "importing"} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />;
  if (!file) return box;
  const p = file.parsed;
  return (
    <section className="card cat-card fade-in">
      <h2>{title}</h2>
      <p className="muted">{hint}</p>
      {box}
      <div className="cat-report" role="status">
        <b>{file.name}</b>
        {p.headerProblem ? <p className="cat-bad">{p.headerProblem}</p> : (
          <>
            <p>{p.rowsRead} rows read. {p.rowsRead - p.problems.length} can be used{p.problems.length ? `, ${p.problems.length} cannot` : ""}.</p>
            {phase === "checking" && <p className="muted">Checking against your list…</p>}
            {report && <p>{phase === "done" ? "Imported" : "Would import"}: {report.created} new, {report.updated} {updatedWord}, {listed.length} with problems.</p>}
            {report && note && report.updated > 0 && phase !== "done" && <p className="muted">{note}</p>}
            {listed.length > 0 && (
              <>
                <ul className="cat-problems">
                  {listed.slice(0, 8).map((x, i) => <li key={`${x.line}-${i}`}>Line {x.line}{x.name ? ` (${x.name})` : ""}: {x.message}</li>)}
                  {listed.length > 8 && <li className="muted">…and more. Download them all below.</li>}
                </ul>
                <button type="button" className="btn plain" onClick={downloadProblems}>Download the rows that cannot be imported</button>
              </>
            )}
            {phase === "ready" && report && report.created + report.updated > 0 && (
              <div className="cat-actions"><button type="button" className="btn primary" onClick={() => void doImport()}>Import {report.created + report.updated} {report.created + report.updated === 1 ? noun.replace(/s$/, "") : noun}</button></div>
            )}
            {phase === "importing" && <p className="muted">Importing…</p>}
          </>
        )}
      </div>
    </section>
  );
}
