import { describe, expect, it } from "vitest";
import { unsupportedClaims } from "./claimCheck";

describe("unsupportedClaims", () => {
  const ev = { text: "Appartement de 117m2, vue sur le Rhône, 2ème étage avec ascenseur. Métro à dix minutes.", guests: 6, bedrooms: 3, baths: 3 };
  it("accepts what the listing says, including numbers written in words and the facts", () =>
    expect(unsupportedClaims("Appart 117m², vue Rhône, ascenseur, 3 chambres, 6 personnes, métro à 10 min", ev)).toEqual([]));
  it("reports equipment, surfaces and counts the listing does not back", () =>
    expect(unsupportedClaims("Appartement de 130 m² avec piscine, parking, 4 chambres", ev)).toEqual(["piscine", "parking", "surface", "nombre de chambres"]));
  it("subjective words are not claims", () => expect(unsupportedClaims("Appartement cosy, charmant et idéal pour les familles", ev)).toEqual([]));
  it("an audience of children the listing never mentions is to check", () =>
    expect(unsupportedClaims("Convient aux couples et aux familles avec enfants.", ev)).toEqual(["adapté aux enfants"]));
});
