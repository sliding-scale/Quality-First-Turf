/* Which customer-form service a price-list item is, so picking it on a request's or a quote's Product / Service line can ask that service's
   questions (Sal's feedback of 2026-12-29, D-259 item 1). Pure TypeScript, shared by the line editors and the tests.

   The rule (my call under D-091; the list has no service field, so the item's name decides):
   - Add-ons ("RP - Add Ons - ...") belong to whatever service they are added to, so they ask nothing.
   - Otherwise the first service in RULES whose words are in the name wins. The order settles names that hold two services: the work comes
     before the surface it is done on, so "AG Glue Down Over Concrete Install" is Artificial Grass, "Concrete / Rock Demo" is Demolition and
     "Low Voltage Lighting - Run Line Under Concrete" is lighting. Natural grass ("Sod") comes before artificial grass because it also says
     "grass". Concrete, the most common surface word, is last.
   - The price list's short forms count as whole capital words only: "AG" (artificial grass) and "DG" (decomposed granite), never "bag".
   - A name that names no service asks nothing. */

import { grassService, productsFor, turfInstallTypes, type GrassWork } from "../../shared/discovery";

const RULES: [service: string, test: RegExp][] = [
  ["Low Voltage Lighting", /low[\s-]?voltage|\blighting\b|\blights?\b|\btransformer\b/i],
  ["Putting Green", /putting\s+green/i],
  ["Underground", /\bunderground\b|\bdrains?\b/i],
  ["SOD", /\bsod\b|natural\s+grass/i],
  [grassService, /artificial\s+grass|synthetic\s+(grass|turf)|\bturf\b/i],
  [grassService, /\bAG\b/],
  ["Demo", /\bdemo(lition)?\b|\bregrade\b/i],
  ["Patio Covers", /patio\s+covers?/i],
  ["Retaining Walls", /retaining\s+walls?/i],
  ["Planter Walls", /planter\s+walls?/i],
  ["Pavers", /\bpavers?\b/i],
  ["Bar & Bbq", /\bbbq\b|barbe?cue|outdoor\s+kitchen|\bbar\b/i],
  ["Fire Pits", /fire\s*pits?/i],
  ["Decomposite Granite", /decompos(ite|ed)\s+granite/i],
  ["Decomposite Granite", /\bDG\b/],
  ["Decorative Rock", /decorative\s+rock/i],
  ["Irrigation", /irrigation|sprinklers?|drip\s+line/i],
  ["Planting", /\bplant(s|ing)?\b|\btrees?\b|\bshrubs?\b/i],
  ["Concrete", /\bconcrete\b/i],
];

const ADD_ON = /\badd[\s-]?ons?\b/i;

/** The customer-form service (one of `services` in shared/discovery) a price-list item's name is, or null. */
export function serviceForLine(name: string): string | null {
  if (!name.trim() || ADD_ON.test(name)) return null;
  return RULES.find(([, test]) => test.test(name))?.[0] ?? null;
}

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** What the service's questions start with, taken from the item's name: the turf work and package, or the demolition or putting-green type.
 *  Only a type the customer form offers is picked; anything else is left for the person to choose. */
export function presetForLine(name: string, service: string): { grassWork?: GrassWork; installTypes?: string[]; product?: string } {
  const n = words(name);
  if (service === grassService) {
    if (n.includes(" repair ")) return { grassWork: "Repair", installTypes: ["Artificial Grass Repair"] };
    if (/ replac/.test(n)) return { grassWork: "Replacement", installTypes: ["Artificial Grass Replacement"] };
    const type = [...turfInstallTypes].sort((a, b) => b.length - a.length).find((t) => n.includes(words(t)));
    // The turf named in the item ("... - Pasadena [300 - 699 SF]"), the longest name first so "Cali's Finest Light" is not "Cali's Finest".
    const product = type ? productsFor(service, type).map((p) => p.name).sort((a, b) => b.length - a.length).find((p) => n.includes(words(p))) : undefined;
    return { grassWork: "Installation", installTypes: type ? [type] : [], ...(product ? { product } : {}) };
  }
  if (service === "Demo") return { installTypes: [n.includes(" regrade ") ? "Demolition & Regrade" : "Demolition"] };
  if (service === "Putting Green") {
    if (n.includes(" pga ")) return { installTypes: ["PGA Putting Green"] };
    // The price list spells it "Entertaintment".
    if (/ entertai/.test(n)) return { installTypes: ["Entertainment Putting Green"] };
  }
  return {};
}
