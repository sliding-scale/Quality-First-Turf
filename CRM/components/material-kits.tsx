"use client";

/* Settings → Kits, its own page above Materials (D-104; a page of its own since the user's request of 2026-12-08): a kit is a named list of materials that go onto a project's takeoff together, such as "Turf: Standard
   install" or "Demo: dirt to haul away". A kit holds no rates (each material has its own formula), so editing one only chooses which materials it lists.
   The client's calculator is already loaded on every business, so the buttons that loaded it were removed (user, 2026-12-08); `materialKits.loadStarter` stays for a new business. */

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { KIT_COLUMNS, KIT_SAMPLE_CSV, kitsFromCsv, kitsToCsv, type KitImport } from "@/convex/crm/lib/materialCsv";
import { TAKEOFF_INPUTS } from "@/convex/crm/lib/takeoff";
import { useWorkspace } from "@/lib/clients";
import { clock, failure } from "@/lib/pipeline";
import { CsvImportCard, download, type ImportReport } from "./csv-import";
import { Icon } from "./icon";
import { PipelineModal } from "./pipeline-dialogs";
import { KitsSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

type Kit = { id: Id<"materialKits">; name: string; group: string; description: string; items: { id: Id<"materials">; name: string; unit: string; formula: string }[]; missing: number; uses: string[] };

/** The Kits settings page: who may see it, the business, then the list. */
export function KitsPage() {
  const staff = useStaff();
  const ws = useWorkspace();
  if (!staff.can("pipelinePreplanning")) {
    return (
      <div className="empty-state">
        <h2>You do not have access to this</h2>
        <Link className="btn primary" href="/home">Back to home</Link>
      </div>
    );
  }
  if (ws.state !== "ready") return <KitsSkeleton />;
  return <MaterialKits businessId={ws.business._id} />;
}

export function MaterialKits({ businessId }: { businessId: Id<"businesses"> }) {
  const staff = useStaff();
  const kits = useQuery(api.crm.materialKits.list, { businessId });
  const [editing, setEditing] = useState<Kit | "new" | null>(null);
  const canEdit = staff.can("pipelinePreplanning", "edit");
  const canFull = staff.can("pipelinePreplanning", "full");
  const { dropdown } = useUI();
  const importRows = useMutation(api.crm.materialKits.importRows);
  const importInput = useRef<HTMLInputElement>(null);

  if (kits === undefined) return <KitsSkeleton />;
  const groups = [...new Set(kits.map((k) => k.group))];

  return (
    <section className="mk fade-in">
      <div className="page-head">
        <h1>Kits</h1>
        <div className="cat-actions" style={{ marginTop: 0 }}>
          {canEdit && <button type="button" className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={18} /> Add Kit</button>}
          <button
            type="button"
            className="btn"
            aria-haspopup="menu"
            onClick={(e) =>
              dropdown(
                e.currentTarget,
                [
                  ...(canEdit
                    ? [
                        { label: "Import CSV", icon: "import", onSelect: () => importInput.current?.click() },
                        { label: "Download sample file", icon: "file", onSelect: () => download("kits-sample.csv", KIT_SAMPLE_CSV) },
                      ]
                    : []),
                  { label: "Export CSV", icon: "export", onSelect: () => download("kits.csv", kitsToCsv(kits)) },
                ],
                { alignRight: true, variant: "actions" },
              )
            }
          >
            <Icon name="more" size={20} /> More Actions
          </button>
        </div>
      </div>
      {kits.length === 0 ? (
        <div className="empty" style={{ margin: "20px 0" }}>
          <p>No kits yet.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table cat-table stack">
            <colgroup><col style={{ width: "34%" }} /><col style={{ width: 150 }} /><col /></colgroup>
            <thead><tr><th>Kit</th><th>Uses</th><th>Materials</th></tr></thead>
            <tbody>
              {groups.map((g) => (
                [
                  <tr key={`g-${g}`} className="mk-group"><td colSpan={3}>{g || "Other"}</td></tr>,
                  ...kits.filter((k) => k.group === g).map((k) => (
                    <tr key={k.id} className="click" onClick={() => setEditing(k)}>
                      <td><b>{k.name}</b>{k.description && <div className="muted">{k.description}</div>}</td>
                      <td className="wide" data-label="Uses">{k.uses.length ? k.uses.map((u) => TAKEOFF_INPUTS.find((i) => i.key === u)?.label ?? u).join(", ") : <span className="muted">—</span>}</td>
                      <td className="wide" data-label="Materials" title={k.items.map((i) => i.name).join(", ")}>{k.items.map((i) => i.name).join(", ")}{k.missing > 0 && <span className="cat-bad"> ({k.missing} deleted)</span>}</td>
                    </tr>
                  )),
                ]
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <CsvImportCard<KitImport>
          title="Import kits"
          hint={<>One row for each material in a kit, with the columns {KIT_COLUMNS.join(", ")}. Rows with the same Kit name make one kit. Each material must already be on the Materials page.</>}
          noun="kits"
          updatedWord="replaced"
          note="A kit whose name is already in the list gets this file's materials in place of the ones it has now."
          problemsFile="kits-not-imported.csv"
          input={importInput}
          read={(text) => { const r = kitsFromCsv(text); return { items: r.kits, problems: r.problems, headerProblem: r.headerProblem, rowsRead: r.rowsRead }; }}
          send={async (all, dryRun) => {
            const total: ImportReport = { created: 0, updated: 0, errors: [] };
            const now = clock();
            for (let i = 0; i < all.length; i += 25) {
              const r = await importRows({ businessId, kits: all.slice(i, i + 25), dryRun, now });
              total.created += r.created;
              total.updated += r.updated;
              total.errors.push(...r.errors);
            }
            return total;
          }}
        />
      )}
      {editing && <KitDialog businessId={businessId} kit={editing === "new" ? null : editing} canEdit={canEdit} canDelete={canFull} onClose={() => setEditing(null)} />}
    </section>
  );
}

function KitDialog({ businessId, kit, canEdit, canDelete, onClose }: { businessId: Id<"businesses">; kit: Kit | null; canEdit: boolean; canDelete: boolean; onClose: () => void }) {
  const { toast } = useUI();
  const save = useMutation(api.crm.materialKits.save);
  const remove = useMutation(api.crm.materialKits.remove);
  const options = useQuery(api.crm.materials.options, { businessId });
  const [name, setName] = useState(kit?.name ?? "");
  const [group, setGroup] = useState(kit?.group ?? "");
  const [description, setDescription] = useState(kit?.description ?? "");
  const [chosen, setChosen] = useState<Id<"materials">[]>(kit?.items.map((i) => i.id) ?? []);
  const [find, setFind] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const badName = tried && !name.trim();
  const badItems = tried && chosen.length === 0;
  const shown = (options ?? []).filter((o) => !find.trim() || `${o.name} ${o.supplier}`.toLowerCase().includes(find.trim().toLowerCase()));
  const toggle = (id: Id<"materials">) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    setTried(true);
    if (!name.trim() || chosen.length === 0) {
      document.getElementById(!name.trim() ? "kt-name" : "kt-find")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await save({ ...(kit ? { id: kit.id } : {}), businessId, name, group, description, materialIds: chosen, now: clock() });
      toast(kit ? "Kit saved." : "Kit added.");
      close();
    } catch (err) {
      setError(failure(err, "That could not be saved. Try again."));
      setBusy(false);
    }
  }

  return (
    <PipelineModal title={kit ? `Edit ${kit.name}` : "New kit"} onClose={onClose} busy={busy} className="au-modal cat-modal">
      {(close) => (
        <form onSubmit={(e) => void submit(e, close)} noValidate>
          <fieldset disabled={!canEdit} className="cat-fields">
            <div className={`field${badName ? " bad" : ""}`}><label htmlFor="kt-name">Name</label><input id="kt-name" aria-invalid={badName} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoFocus /><span className="err">Give the kit a name.</span></div>
            <div className="cat-money two">
              <div className="field"><label htmlFor="kt-group">Group</label><input id="kt-group" maxLength={60} placeholder="Turf installation, Underground…" value={group} onChange={(e) => setGroup(e.target.value)} /></div>
              <div className="field"><label htmlFor="kt-desc">What it is measured by</label><input id="kt-desc" maxLength={300} placeholder="Priced by the area in square feet." value={description} onChange={(e) => setDescription(e.target.value)} /></div>
            </div>
            <div className={`field${badItems ? " bad" : ""}`}>
              <label htmlFor="kt-find">Materials in this kit ({chosen.length} chosen)</label>
              <input id="kt-find" type="search" aria-invalid={badItems} placeholder="Search materials" value={find} onChange={(e) => setFind(e.target.value)} />
              <span className="err">Choose at least one material.</span>
            </div>
            <div className="mk-pick" role="group" aria-label="Materials">
              {options === undefined ? <div className="sk" style={{ height: 120 }} /> : shown.length === 0 ? <p className="muted">{options.length === 0 ? "There are no materials yet. Add them on the Materials page first." : "Nothing matches that search."}</p> : shown.map((o) => (
                <label key={o.id} className="mk-opt">
                  <input type="checkbox" checked={chosen.includes(o.id)} onChange={() => toggle(o.id)} />
                  <span>{o.name} <span className="muted">({o.unit})</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          {error && <p className="modal-error" role="alert">{error}</p>}
          {confirming ? (
            <div className="modal-foot">
              <span className="muted" style={{ marginRight: "auto" }}>Delete this kit? The materials stay.</span>
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => { setBusy(true); remove({ id: kit!.id }).then(() => { toast("Kit deleted."); close(); }).catch((err) => { toast(failure(err, "That could not be deleted.")); setBusy(false); }); }}>Yes, delete</button>
            </div>
          ) : (
            <div className="modal-foot">
              {kit && canDelete && <button type="button" className="btn danger" style={{ marginRight: "auto" }} disabled={busy} onClick={() => setConfirming(true)}>Delete</button>}
              <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
              {canEdit && <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving…" : kit ? "Update" : "Add"}</button>}
            </div>
          )}
        </form>
      )}
    </PipelineModal>
  );
}
