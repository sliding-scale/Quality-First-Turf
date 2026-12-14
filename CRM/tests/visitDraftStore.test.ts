import { describe, expect, it } from "vitest";
import {
  draftKey, draftPrefix, fillPhotoUrls, mergeNewPhotos, missingPhotoIds, packDraft, readDraft, restoreDecision, visitBase, withDraftChoices,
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
    const v = { saveCount: 2, completedAt: null, approvedAt: null };
    expect(visitBase(v)).toBe(visitBase({ ...v }));
    expect(visitBase({ ...v, saveCount: 3 })).not.toBe(visitBase(v));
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

describe("photos added straight to the saved visit while a draft is open (D-226)", () => {
  it("joins them to the same location or area of the draft, keeping the draft's own edits", () => {
    const before = [area()];
    const after = [area({ photos: [p("x"), p("new1")], sections: [{ id: "s1", name: "", length: "10", width: "12", size: "", photos: [p("y"), p("new2")] }] })];
    const local = [area({ label: "Back Yard", photos: [], sections: [{ id: "s1", name: "", length: "15", width: "12", size: "", photos: [p("y"), p("mine")] }] })];
    const merged = mergeNewPhotos(local, before, after);
    expect(merged[0].label).toBe("Back Yard");
    // "x" was taken out in the draft and stays out; only photos new on the server join.
    expect(merged[0].photos.map((x) => x.id)).toEqual(["new1"]);
    expect(merged[0].sections[0].photos.map((x) => x.id)).toEqual(["y", "mine", "new2"]);
    expect(merged[0].sections[0].length).toBe("15");
  });

  it("leaves the draft as it is when nothing new came, or the place is gone from the draft", () => {
    const local = [area({ id: "other" })];
    expect(mergeNewPhotos(local, [area()], [area()])).toBe(local);
    const after = [area({ photos: [p("x"), p("new1")] })];
    expect(mergeNewPhotos(local, [area()], after)).toEqual(local);
  });
});
