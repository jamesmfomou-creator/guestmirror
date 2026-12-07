import { describe, expect, it } from "vitest";
import { defaultPropertyName, detectPlatform, normalizeListingUrl, PLATFORMS } from "./platforms";

describe("detectPlatform", () => {
  it.each([
    ["https://www.airbnb.fr/rooms/735905979217761079", "airbnb"],
    ["https://airbnb.com/rooms/123?check_in=2026-12-01", "airbnb"],
    ["https://abnb.me/abc123", "airbnb"],
    ["https://www.booking.com/hotel/fr/les-terrasses.fr.html", "booking"],
    ["https://secure.booking.com/hotel/fr/x.html", "booking"],
    ["https://www.abritel.fr/location-vacances/p1234567", "abritel"],
    ["https://www.vrbo.com/1234567ha", "vrbo"],
    ["https://www.homeaway.co.uk/p123", "vrbo"],
    ["https://www.gites-de-france.com/fr/x", "other"],
  ])("%s -> %s", (url, platform) => {
    expect(detectPlatform(url)).toBe(platform);
  });

  it("does not trust look-alike hosts", () => {
    expect(detectPlatform("https://booking.com.evil.example/hotel")).toBe("other");
    expect(detectPlatform("https://notabritel.fr/p1")).toBe("other");
  });

  it("returns null for anything that is not an http(s) link", () => {
    expect(detectPlatform("mon appartement")).toBeNull();
    expect(detectPlatform("javascript:alert(1)")).toBeNull();
    expect(detectPlatform("")).toBeNull();
  });
});

describe("normalizeListingUrl", () => {
  it("drops tracking parameters and trailing slashes", () => {
    expect(normalizeListingUrl("https://www.airbnb.fr/rooms/42/?source_impression_id=x&adults=2#photos")).toBe(
      "https://www.airbnb.fr/rooms/42"
    );
  });
  it("keeps Vrbo's unit id", () => {
    expect(normalizeListingUrl("https://www.vrbo.com/123ha?unitId=9&foo=1")).toBe("https://www.vrbo.com/123ha?unitId=9");
  });
  it("forces https", () => {
    expect(normalizeListingUrl("http://www.booking.com/hotel/fr/a.html")).toBe("https://www.booking.com/hotel/fr/a.html");
  });
});

describe("platform metadata", () => {
  it("only Airbnb may be read from its link", () => {
    expect(Object.values(PLATFORMS).filter((p) => p.linkFetch).map((p) => p.id)).toEqual(["airbnb"]);
  });
  it("names a property from its link", () => {
    expect(defaultPropertyName("https://www.airbnb.fr/rooms/735905979217761079")).toBe("Airbnb · 735905979217761079");
    expect(defaultPropertyName("https://www.booking.com/hotel/fr/les-terrasses.fr.html")).toBe("Booking.com · les-terrasses.fr.html");
  });
});
