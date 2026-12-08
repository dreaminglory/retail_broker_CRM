import { describe, expect, it } from "vitest";
import { cardArt, mainListing, pricePerSquareMeter } from "./property-card-model";

describe("cardArt", () => {
  it("draws a building for flats, a house for houses and land for a plot", () => {
    expect(cardArt("apartment")).toBe("building");
    expect(cardArt("studio")).toBe("building");
    expect(cardArt("maisonette")).toBe("building");
    expect(cardArt("house")).toBe("house");
    expect(cardArt("house_floor")).toBe("house");
    expect(cardArt("plot")).toBe("land");
    expect(cardArt("garage")).toBe("garage");
  });
});

describe("mainListing", () => {
  const sale = { id: "s", offer_type: "sale" as const, price: 185000, status: "active" as const };
  const rent = { id: "r", offer_type: "rent" as const, price: 900, status: "active" as const };

  it("prefers the sale listing over the rent one", () => {
    expect(mainListing([rent, sale])).toBe(sale);
  });

  it("falls back to the rent listing, and to null without one", () => {
    expect(mainListing([rent])).toBe(rent);
    expect(mainListing([])).toBeNull();
  });
});

describe("pricePerSquareMeter", () => {
  it("rounds the price over the area", () => {
    expect(pricePerSquareMeter(235000, 95)).toBe(2474);
  });

  it("is null without an area or for a zero one", () => {
    expect(pricePerSquareMeter(235000, null)).toBeNull();
    expect(pricePerSquareMeter(235000, 0)).toBeNull();
  });
});
