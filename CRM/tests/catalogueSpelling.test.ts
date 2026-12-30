import { describe, expect, it } from "vitest";
import { fixSpelling } from "../../convex/crm/catalogueSpelling";

describe("price list spelling fixes (D-261)", () => {
  it("fixes the known misspellings and leaves the rest alone", () => {
    expect(fixSpelling("89.06 RP - PEntertaintment Putting Green Installation - Champions Choice [2000 + SF]")).toBe("89.06 RP - Entertainment Putting Green Installation - Champions Choice [2000 + SF]");
    expect(fixSpelling("90.01 RP - Entertaintment Putting Green Installation")).toBe("90.01 RP - Entertainment Putting Green Installation");
    expect(fixSpelling("2.5 Lbs per SF of Antimicobrial Infill")).toBe("2.5 Lbs per SF of Antimicrobial Infill");
    expect(fixSpelling("2 lb per SF of Antimicrobial Infil \n✅ Artificial Grass")).toBe("2 lb per SF of Antimicrobial Infill \n✅ Artificial Grass");
    expect(fixSpelling("3.05 RP - DEMO AND REGRADE [15000 - 1999 SF]")).toBe("3.05 RP - DEMO AND REGRADE [1500 - 1999 SF]");
    expect(fixSpelling("97.10 RP - Add Ons - Black Aluminium Border Installed")).toBe("97.10 RP - Add Ons - Black Aluminum Border Installed");
    expect(fixSpelling("1.5 Lbs per SF of Silica Infill")).toBe("1.5 Lbs per SF of Silica Infill");
  });
});
