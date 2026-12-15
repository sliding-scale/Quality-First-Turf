import { describe, expect, it } from "vitest";
import {
  draftKey, draftPrefix, fillPhotoUrls, missingPhotoIds, withPlanDraft, withSavedPhotos, packDraft, readDraft, restoreDecision, visitBase, withDraftChoices,
  type DraftState,
} from "../lib/visit-draft-store";
import type { Draft } from "../lib/visit-drafts";

/* A visit's unsaved edits kept in the browser through a reload (D-225, follow-up), and the site plan offering the services on them. */

const p = (id: string, url = `blob:${id}`) => ({ id: id as never, url });
const area = (over: Partial<Draft> = {}): Draft => ({
  id: "a1", label: "Front Yard", service: "Artificial Grass", installType: "Standard", product: "", length: "", width: "", quantity: "", notes: "", photos: [p("x")],
  sections: [{ id: "s1", name: "", length: "10", width: "12", size: "", photos: [p("y")] }], ...over,
});
const state = (over: Partial<DraftState> = {}): DraftState => ({ areas: [area()], addOns: [{ question: "q", name: "Edging", quantity: "2" }], siteAnswers: [], ...over });

describe("the draft's key and base", () => {
  it("has one key per visit under the project's prefix", () => {
    expect(draftKey("o1", "e1")).toBe("visitDraft:o1:e1");
    expect(draftKey("o1", "e1").startsWith(draftPrefix("o1"))).toBe(true);
  });

  it("changes its base when the visit is saved, completed or approved", () => {
    const v = { editCount: 2, completedAt: null, approvedAt: null };
    expect(visitBase(v)).toBe(visitBase({ ...v }));
    expect(visitBase({ ...v, editCount: 3 })).not.toBe(visitBase(v));
    expect(visitBase({ ...v, completedAt: 5 })).not.toBe(visitBase(v));
    expect(visitBase({ ...v, approvedAt: 5 })).not.toBe(visitBase(v));
  });
});

describe("keeping a draft", () => {
  it("never stores a photo's address, only its storage id", () => {
    const raw = packDraft(state(), "b1");
    expect(raw).not.toContain("blob:");
    const back = readDraft(raw)!;
    expect(back.base).toBe("b1");
    expect(back.state.areas[0].photos).toEqual([{ id: "x", url: "" }]);
    expect(back.state.areas[0].sections[0].photos).toEqual([{ id: "y", url: "" }]);
    expect(back.state.addOns).toEqual(state().addOns);
  });

  it("reads nothing from a missing, broken or foreign value", () => {
    expect(readDraft(null)).toBeNull();
    expect(readDraft("{not json")).toBeNull();
    expect(readDraft(JSON.stringify({ v: 9, base: "b", areas: [] }))).toBeNull();
    expect(readDraft(JSON.stringify({ v: 1, base: "b", areas: "x", addOns: [], siteAnswers: [] }))).toBeNull();
  });
});

describe("restoring a draft", () => {
  it("restores a draft made on the same saved visit", () => {
    const d = restoreDecision(packDraft(state(), "b1"), "b1");
    expect(d.kind).toBe("restore");
  });

  it("drops a draft made before someone saved the visit", () => {
    expect(restoreDecision(packDraft(state(), "b1"), "b2")).toEqual({ kind: "stale" });
  });

  it("has nothing to do without a draft", () => {
    expect(restoreDecision(null, "b1")).toEqual({ kind: "none" });
    expect(restoreDecision("garbage", "b1")).toEqual({ kind: "none" });
  });
});

describe("photo addresses after a restore", () => {
  it("lists the photos whose address is not known yet", () => {
    const back = readDraft(packDraft(state(), "b"))!.state.areas;
    expect(missingPhotoIds(back, new Map([["x", "https://s/x"]]))).toEqual(["y"]);
  });

  it("fills known addresses and drops a photo that no longer exists", () => {
    const back = readDraft(packDraft(state(), "b"))!.state.areas;
    const filled = fillPhotoUrls(back, new Map<string, string | null>([["x", "https://s/x"], ["y", null]]));
    expect(filled[0].photos).toEqual([{ id: "x", url: "https://s/x" }]);
    expect(filled[0].sections[0].photos).toEqual([]);
  });

  it("keeps a photo whose address is still on its way", () => {
    const back = readDraft(packDraft(state(), "b"))!.state.areas;
    expect(fillPhotoUrls(back, new Map())[0].photos).toEqual([{ id: "x", url: "" }]);
  });
});

describe("the site plan's choices with unsaved services", () => {
  const saved = { services: ["Artificial Grass"], locations: [{ service: "Artificial Grass", label: "Front Yard" }] };

  it("adds a service and place name only on an unsaved draft, without duplicates", () => {
    const drafts = [[area(), area({ id: "a2", service: "Pavers", label: "Back Yard" }), area({ id: "a3", label: "front yard " })]];
    const out = withDraftChoices(saved, drafts);
    expect(out.services).toEqual(["Artificial Grass", "Pavers"]);
    expect(out.locations).toEqual([{ service: "Artificial Grass", label: "Front Yard" }, { service: "Pavers", label: "Back Yard" }]);
  });

  it("keeps every service on offer when there is no visit yet", () => {
    expect(withDraftChoices({ services: null, locations: [] }, [[area({ service: "Pavers" })]]).services).toBeNull();
  });

  it("is the saved choices when nothing is unsaved", () => {
    expect(withDraftChoices(saved, [])).toEqual(saved);
  });
});

describe("photos are added and removed on the Site plan tab, never in a draft (D-230)", () => {
  const before = () => [area({ label: "Back Yard", photos: [p("x"), p("gone")], sections: [{ id: "s1", name: "", length: "15", width: "12", size: "", photos: [p("y"), p("gone2")] }] })];

  it("drops a photo removed on the Site plan tab from a draft that had it, so a later Save neither puts it back nor fails", () => {
    const saved = [area({ photos: [p("x", "https://s/x")], sections: [{ id: "s1", name: "", length: "10", width: "12", size: "", photos: [p("y", "https://s/y")] }] })];
    const out = withSavedPhotos(before(), saved);
    expect(out[0].photos.map((x) => x.id)).toEqual(["x"]);
    expect(out[0].sections[0].photos.map((x) => x.id)).toEqual(["y"]);
  });

  it("keeps photos added on the Site plan tab after the draft started, with the draft's own edits", () => {
    const saved = [area({ photos: [p("x"), p("gone"), p("new1")], sections: [{ id: "s1", name: "", length: "10", width: "12", size: "", photos: [p("y"), p("gone2"), p("new2", "https://s/new2")] }] })];
    const out = withSavedPhotos(before(), saved);
    expect(out[0].photos.map((x) => x.id)).toEqual(["x", "gone", "new1"]);
    expect(out[0].sections[0].photos).toContainEqual({ id: "new2", url: "https://s/new2" });
    expect(out[0].label).toBe("Back Yard");
    expect(out[0].sections[0].length).toBe("15");
  });

  it("gives a location or area that is not saved yet no photos, and is the same array when nothing changes", () => {
    const local = [area({ id: "new", photos: [p("q")], sections: [{ id: "sNew", name: "", length: "", width: "", size: "", photos: [p("r")] }] })];
    const out = withSavedPhotos(local, [area()]);
    expect(out[0].photos).toEqual([]);
    expect(out[0].sections[0].photos).toEqual([]);
    const same = [area()];
    expect(withSavedPhotos(same, [area()])).toBe(same);
  });
});

describe("D-234: unsaved edits take the site plan's areas", () => {
  const plan = (id: string, location = "Front Yard") => ({ id, name: "", service: "Artificial Grass", location });
  it("adds an area drawn since, keeping everything typed; the same array when nothing changes", () => {
    const typed = [area({ notes: "gate code 12" })];
    const got = withPlanDraft(typed, [plan("p1")], [area()]);
    expect(got[0].notes).toBe("gate code 12");
    expect(got[0].photos).toEqual(typed[0].photos);
    expect(got[0].sections[0]).toBe(typed[0].sections[0]);
    expect(got[0].sections[1]).toEqual({ id: "p1", name: "", length: "", width: "", size: "", photos: [], planShapeId: "p1" });
    expect(withPlanDraft(got, [plan("p1")], [area()])).toBe(got);
  });
  it("puts it in a location renamed in the draft, and takes off an empty one removed from the plan", () => {
    const saved = [area({ label: "Budget Friendly" })];
    const renamed = [area({ label: "Front Yard" })];
    const got = withPlanDraft(renamed, [plan("p1", "Budget Friendly")], saved);
    expect(got).toHaveLength(1);
    expect(got[0].sections.map((s) => s.planShapeId ?? s.id)).toEqual(["s1", "p1"]);
    expect(withPlanDraft(got, [], saved)[0].sections.map((s) => s.id)).toEqual(["s1"]);
  });
  it("makes the location a plan area names when the draft has none", () => {
    const got = withPlanDraft([area()], [{ ...plan("p1", "Patio"), service: "Pavers" }], [area()]);
    expect(got[1]).toMatchObject({ id: "plan-p1", label: "Patio", service: "Pavers", sections: [{ id: "p1", planShapeId: "p1" }] });
  });
});

describe("D-234: a section that changes location in the merge", () => {
  it("keeps what was typed in it", () => {
    const own = area({ id: "L1", label: "Front Yard", sections: [{ id: "s0", name: "", length: "", width: "", size: "500", photos: [] }] });
    const made = area({ id: "plan-p1", label: "Front Yard", sections: [{ id: "p1", name: "", length: "", width: "", size: "120", photos: [p("z")], planShapeId: "p1" }] });
    const got = withPlanDraft([own, made], [{ id: "p1", name: "", service: "Artificial Grass", location: "Front Yard" }], [own, made]);
    expect(got).toHaveLength(1);
    expect(got[0].sections[1]).toMatchObject({ id: "p1", size: "120", photos: [p("z")] });
  });
});

describe("D-234: saved photos reach an area that changed location", () => {
  it("finds the area's photos by the area, not its location", () => {
    const saved = [area({ id: "L1", sections: [] }), area({ id: "plan-p1", sections: [{ id: "p1", name: "", length: "", width: "", size: "", photos: [p("kept")], planShapeId: "p1" }] })];
    const local = [area({ id: "L1", sections: [{ id: "p1", name: "", length: "", width: "", size: "", photos: [], planShapeId: "p1" }] })];
    expect(withSavedPhotos(local, saved)[0].sections[0].photos).toEqual([p("kept")]);
  });
});
