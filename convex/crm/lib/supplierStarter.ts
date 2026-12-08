/* The client's suppliers as they were in Zoho Bigin on 2026-11-27 (Contact Type = Supplier), with names tidied (D-139). How to order, minimum
   orders and lead times were not recorded there and are left for the team to fill in. Pure data. */

export type StarterSupplier = { name: string; contactName: string; phone: string; email: string; address: string; supplies: string };

const ROCK = "Decorative rock, blocks, pavers, step stones, bricks, boulders";

export const STARTER_SUPPLIERS: StarterSupplier[] = [
  { name: "Ewing Irrigation", contactName: "Jarred Hutto", phone: "(951) 653-1107", email: "", address: "6479 Box Spring Blvd, Riverside, CA 92507", supplies: "" },
  { name: "California Sod Farms – Chino", contactName: "", phone: "(909) 219-9059", email: "support@californiasodcenter.com", address: "7000 Merrill Ave Suite A310, Chino, CA 91710", supplies: "Sod" },
  { name: "Synthetic Grass Warehouse", contactName: "", phone: "(800) 730-2675", email: "info@sgwcorp.com", address: "1400 N Daly St, Anaheim, CA 92806", supplies: "Artificial grass" },
  { name: "Sunturf – City of Industry", contactName: "", phone: "(626) 900-9588", email: "info@sunturfusa.com", address: "17008 Evergreen Pl Unit D, City of Industry, CA 91745", supplies: "Artificial grass" },
  { name: "Sunburst Building Materials – Irwindale", contactName: "", phone: "(626) 446-4994", email: "sunburstrock2012@yahoo.com", address: "282 Live Oak Ave, Irwindale, CA 91706", supplies: ROCK },
  { name: "Southeast Building Materials – Chino", contactName: "", phone: "(909) 627-0742", email: "info@SouthEastProducts.com", address: "3990 Riverside Dr, Chino, CA 91710", supplies: ROCK },
  { name: "Ontario Building Materials", contactName: "", phone: "(909) 983-3066", email: "obminc@hotmail.com", address: "1360 W Holt Blvd, Ontario, CA 91762", supplies: ROCK },
  { name: "O.F. Wolfinbarger Inc.", contactName: "", phone: "(909) 627-7481", email: "ofwolfinbarger@earthlink.net", address: "5675 Francis Ave, Chino, CA 91710", supplies: "Mulch, decorative rock, decomposed granite, soils" },
  { name: "Heritage Landscape Supply", contactName: "Alejandro Perez", phone: "(714) 792-2920", email: "Alejandro.Perez@imperialsprinkler.com", address: "1485 N Manassero St, Anaheim, CA 92807", supplies: "Irrigation supplies, fertilizer, artificial grass, lighting" },
  // Was "Imperial Sprinkler Supply" in Bigin; the business is now Heritage (May, 2026-12-08, D-205). The email may be out of date.
];
