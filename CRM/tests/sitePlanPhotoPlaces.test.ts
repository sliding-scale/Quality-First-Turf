import { describe, expect, it } from "vitest";
import { aiTag } from "../lib/ai-picture";
import { photoPlaces, placeFor, placesByPlan, sitePlanHref, type PlaceArea } from "../lib/site-plan-photos";

/* D-230: the Site plan tab's photo places. Each location and area A, B, C of the visit the plan writes to is one place with its photos and
   AI pictures; the plan's own areas get theirs in their cards, the rest are listed under "Not on the plan". AI pictures say their letter. */

const photo = (id: string) => ({ id, url: `https://s/${id}` });
const pic = (id: string) => ({ id, url: `https://s/${id}`, grassName: "Players Choice" });
const loc = (over: Partial<PlaceArea<{ id: string; url: string }, ReturnType<typeof pic>>> = {}): PlaceArea<{ id: string; url: string }, ReturnType<typeof pic>> => ({
  id: "loc1", label: "Front Yard", service: "Artificial Grass", installType: "Deluxe", product: "Players Choice", photos: [], aiPictures: [],
  sections: [{ id: "s1", name: "", photos: [photo("p1")], aiPictures: [pic("ai1")] }, { id: "pa1", name: "", photos: [], aiPictures: [], planShapeId: "pa1" }],
  ...over,
});

describe("photo places", () => {
  it("makes one place per area A, B, C with its letter, and the plan area it is", () => {
    const places = photoPlaces([loc()]);
    expect(places.map((p) => [p.areaId, p.sectionId, p.letter, p.planShapeId, p.title])).toEqual([
      ["loc1", "s1", "A", null, "Front Yard · Area A"],
      ["loc1", "pa1", "B", "pa1", "Front Yard · Area B"],
    ]);
    expect(places[0].photos).toEqual([photo("p1")]);
    expect(places[0].pictures).toEqual([pic("ai1")]);
    expect(places[0].product).toBe("Players Choice");
  });

  it("adds a location's own photos as a place only when it has some", () => {
    const places = photoPlaces([loc({ photos: [photo("own")] })]);
    expect(places.at(-1)).toMatchObject({ sectionId: null, letter: null, title: "Front Yard · Other photos", photos: [photo("own")] });
  });

  it("gives a location with no areas of its own (lighting, or saved before areas) one place with no letter", () => {
    const lights = loc({ id: "l", label: "", service: "Low Voltage Lighting", installType: "", photos: [photo("x")], sections: [{ id: "A", name: "", photos: [], aiPictures: [] }] });
    const old = loc({ id: "o", label: "Side", photos: [photo("y")], aiPictures: [pic("a0")], sections: [{ id: "A", name: "", photos: [], aiPictures: [pic("aA")] }] });
    const places = photoPlaces([lights, old]);
    expect(places.map((p) => [p.areaId, p.sectionId, p.letter, p.title])).toEqual([["l", null, null, "Location 1"], ["o", null, null, "Side"]]);
    expect(places[1].photos).toEqual([photo("y")]);
    expect(places[1].pictures.map((p) => p.id)).toEqual(["a0", "aA"]);
  });

  it("splits the places into the plan's areas and the rest, which are not on the plan", () => {
    const places = photoPlaces([loc(), loc({ id: "loc2", label: "Patio", service: "Pavers", sections: [{ id: "s2", name: "", photos: [], aiPictures: [], planShapeId: "deleted" }] })]);
    const { byShape, rest } = placesByPlan(places, ["pa1", "pa9"]);
    expect(Object.keys(byShape)).toEqual(["pa1"]);
    expect(rest.map((p) => p.sectionId)).toEqual(["s1", "s2"]);
  });
});

describe("the AI tag with the area letter", () => {
  it("reads AI · A · Players Choice, and leaves out what is missing", () => {
    expect(aiTag("Players Choice", "A")).toBe("AI · A · Players Choice");
    expect(aiTag("Players Choice", null)).toBe("AI · Players Choice");
    expect(aiTag("Players Choice")).toBe("AI · Players Choice");
    expect(aiTag("", "B")).toBe("AI · B");
    expect(aiTag(" ")).toBe("AI");
  });
});

describe("the Visit tab's link to a place on the Site plan", () => {
  it("opens the Site plan tab at that location or area", () => {
    expect(sitePlanHref("o1", "loc1", "s1")).toBe("/opportunities/o1?tab=siteplan&place=loc1~s1");
    expect(sitePlanHref("o1", "loc 1", null)).toBe("/opportunities/o1?tab=siteplan&place=loc%201");
  });

  it("finds the plan area or the listed place to open, for an area or a whole location", () => {
    const places = photoPlaces([loc(), loc({ id: "loc2", label: "Patio", service: "Pavers", sections: [{ id: "s2", name: "", photos: [], aiPictures: [] }] })]);
    expect(placeFor(places, ["pa1"], "loc1~pa1")).toEqual({ shape: "pa1" });
    expect(placeFor(places, ["pa1"], "loc1~s1")).toEqual({ key: "loc1~s1" });
    // A whole location opens its first plan area, else its first place.
    expect(placeFor(places, ["pa1"], "loc1")).toEqual({ shape: "pa1" });
    expect(placeFor(places, ["pa1"], "loc2")).toEqual({ key: "loc2~s2" });
    expect(placeFor(places, ["pa1"], "nope")).toBeNull();
    expect(placeFor(places, ["pa1"], null)).toBeNull();
  });
});
