import type { PropertyType, PropertyWithOpenListings } from "@/domain/properties/types";

/** The spot art on a grid card (properties-grid.png). */
export type CardArt = "building" | "house" | "land" | "garage";

const ART: Record<PropertyType, CardArt> = {
  apartment: "building",
  studio: "building",
  maisonette: "building",
  house: "house",
  house_floor: "house",
  plot: "land",
  garage: "garage",
};

export function cardArt(type: PropertyType): CardArt {
  return ART[type] ?? "building";
}

type OpenListing = PropertyWithOpenListings["open_listings"][number];

/** The listing a card leads with: the sale one, else the rent one. */
export function mainListing(listings: OpenListing[]): OpenListing | null {
  return listings.find((listing) => listing.offer_type === "sale") ?? listings[0] ?? null;
}

/** € per m², rounded; null without an area. */
export function pricePerSquareMeter(price: number, area: number | null): number | null {
  if (!area || area <= 0) return null;
  return Math.round(price / area);
}
