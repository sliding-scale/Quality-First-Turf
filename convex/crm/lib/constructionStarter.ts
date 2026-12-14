/* Demo materials and kits for Quality First Turf Construction (user, 2026-12-14). The client's calculator (materialStarter.ts) covers turf and
   landscape work only, so Construction had none. These are placeholders to test and demo the takeoff with, every name ending "(demo)":
   rough industry rates, not the client's. The client replaces them in Settings > Materials and Kits. Pure TypeScript.
   Loaded by `materialKits.loadStarterFor` with set "construction"; a name that already exists is left alone. */

import type { StarterKit, StarterMaterial } from "./materialStarter";
import type { Rounding } from "./takeoff";

const CONCRETE = "Concrete and pavers (demo)";
const DRAIN = "Drainage and water (demo)";
const ELECTRIC = "Electrical (demo)";
const COVER = "Patio covers and footings (demo)";

const DEMO = "Demo values to test with; replace with the client's own.";

const m = (category: string, name: string, unit: string, formula: string, rounding: Rounding = "up", wastagePercent = 0, sizeDetails = DEMO): StarterMaterial => ({
  name: `${name} (demo)`, category, unit, formula, wastagePercent, rounding, sizeDetails,
});

export const CONSTRUCTION_MATERIALS: StarterMaterial[] = [
  // A 4 in. slab is about 0.0123 cubic yards a square foot.
  m(CONCRETE, "Concrete 3000 PSI", "cubic yard", "ceil(area * 0.0123 * 4) / 4", "none", 5, "Ordered to the next quarter cubic yard. " + DEMO),
  m(CONCRETE, "Rebar #4, 20 ft", "piece", "area * 0.08"),
  m(CONCRETE, "Concrete pavers", "sq ft", "area", "up", 10),
  m(CONCRETE, "Paver base 4 in.", "cubic yard", "area * 0.0123"),
  m(CONCRETE, "Bedding sand 1 in.", "cubic yard", "area * 0.0031"),
  m(CONCRETE, "Polymeric sand", "bag of 50 lb", "area / 60"),

  m(DRAIN, "3 in. drain pipe", "linear ft", "length", "up", 5),
  m(DRAIN, "3 in. drain fittings", "each", "length / 10"),
  m(DRAIN, "Catch basin", "each", "length / 25"),
  m(DRAIN, "3/4 in. Sch 40 PVC pipe", "linear ft", "length", "up", 10),
  m(DRAIN, "3/4 in. Sch 40 fittings", "each", "length / 10"),

  m(ELECTRIC, "12/2 wire", "linear ft", "length", "up", 10),
  m(ELECTRIC, "3/4 in. conduit", "linear ft", "length", "up", 5),
  m(ELECTRIC, "GFCI outlet kit", "each", "quantity"),
  m(ELECTRIC, "Toggle switch kit", "each", "quantity"),
  m(ELECTRIC, "LED ceiling light", "each", "quantity"),

  m(COVER, "Footing concrete", "bag of 80 lb", "quantity * 3"),
  m(COVER, "Footing rebar", "piece", "quantity * 2"),
  m(COVER, "Patio cover post", "each", "quantity"),
  m(COVER, "Patio cover panels", "sq ft", "area", "up", 5),
];

const k = (group: string, name: string, description: string, items: string[]): StarterKit => ({ name: `${name} (demo)`, group, description: `${description} ${DEMO}`, items: items.map((i) => `${i} (demo)`) });

export const CONSTRUCTION_KITS: StarterKit[] = [
  k(CONCRETE, "Concrete slab 4 in.", "By the area in square feet.", ["Concrete 3000 PSI", "Rebar #4, 20 ft"]),
  k(CONCRETE, "Concrete pavers", "By the area in square feet.", ["Concrete pavers", "Paver base 4 in.", "Bedding sand 1 in.", "Polymeric sand"]),
  k(DRAIN, "3 in. drain", "By the length in linear feet.", ["3 in. drain pipe", "3 in. drain fittings", "Catch basin"]),
  k(DRAIN, "3/4 in. waterline", "By the length in linear feet.", ["3/4 in. Sch 40 PVC pipe", "3/4 in. Sch 40 fittings"]),
  k(ELECTRIC, "Electrical run", "By the length in linear feet.", ["12/2 wire", "3/4 in. conduit"]),
  k(ELECTRIC, "Outlets", "By the number of outlets.", ["GFCI outlet kit"]),
  k(ELECTRIC, "Switches", "By the number of switches.", ["Toggle switch kit"]),
  k(ELECTRIC, "Ceiling lights", "By the number of lights.", ["LED ceiling light"]),
  k(COVER, "Footings", "By the number of footings.", ["Footing concrete", "Footing rebar"]),
  k(COVER, "Patio cover", "By the area in square feet; set the number of posts as the quantity.", ["Patio cover panels", "Patio cover post"]),
];
