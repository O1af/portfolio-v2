import { describe, expect, it } from "vitest";
import { brandName, placeTitle } from "./food-format";

describe("brandName", () => {
  it("drops branch and company suffixes", () => {
    expect(brandName("Idly Express - Almaden")).toBe("Idly Express");
    expect(brandName("Molly Tea (Manhattan Chinatown)")).toBe("Molly Tea");
    expect(brandName("Monahan's Seafood Market Inc")).toBe("Monahan's Seafood Market");
    expect(brandName("Satkar")).toBe("Satkar");
  });

  it("keeps the name when the result would be too short", () => {
    expect(brandName("Ox - Kitchen")).toBe("Ox - Kitchen");
  });
});

describe("placeTitle", () => {
  it("names the town outside New York", () => {
    expect(placeTitle("Satkar", "Sunnyvale, CA", "Sunnyvale West")).toBe("Satkar Review – Sunnyvale");
  });

  it("names the neighborhood in New York", () => {
    expect(placeTitle("Question Mark Tea", "New York, NY", "Chinatown")).toBe("Question Mark Tea Review – Chinatown, NYC");
  });

  it("falls back to NYC when the neighborhood makes it too long", () => {
    expect(placeTitle("Cafe Spaghetti", "New York, NY", "Columbia Street Waterfront District")).toBe(
      "Cafe Spaghetti Review – NYC"
    );
  });

  it("doesn't repeat a town already in the name", () => {
    expect(placeTitle("Eat Thai Ann Arbor", "Ann Arbor, MI")).toBe("Eat Thai Ann Arbor Review");
  });
});
