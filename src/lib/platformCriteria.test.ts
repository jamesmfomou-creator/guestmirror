import { describe, expect, it } from "vitest";
import { buildAnalysisRequest } from "./ai";
import { analysisPlatformFor, reportPlatform } from "./platformCriteria";
import { sanitizeAirbnbTitles, sanitizeTitles } from "./titles";

const base = {
  images: [{ base64: "aGVsbG8=", mediaType: "image/png" }],
  input: { listing_url: null, city: "Annecy", property_type: "Maison", guest_capacity: "8", nightly_price: null },
  extractedListingText: { title: "Chalet familial", description: "Grand chalet." },
};

type Req = ReturnType<typeof buildAnalysisRequest>;
const system = (r: Req) => String(r.system);
const userText = (r: Req) => {
  const c = r.messages[0].content;
  return Array.isArray(c) && c[0].type === "text" ? c[0].text : "";
};
const titleItems = (r: Req) =>
  (r.tools![0] as { input_schema: { properties: { title_analysis: { properties: { suggested_titles: { items: { maxLength?: number } } } } } } }).input_schema
    .properties.title_analysis.properties.suggested_titles.items;

describe("platform criteria", () => {
  it("Airbnb request is unchanged when the platform is absent or airbnb (B2C)", () => {
    expect(buildAnalysisRequest({ ...base, platform: "airbnb", textSource: "link" })).toEqual(buildAnalysisRequest(base));
  });

  it.each(["booking", "abritel"] as const)("%s: no Airbnb rule left in the prompt, own grid appended", (platform) => {
    const r = buildAnalysisRequest({ ...base, platform, textSource: "manual" });
    expect(system(r)).not.toMatch(/airbnb/i);
    expect(system(r)).toContain(platform === "booking" ? "GRILLE BOOKING.COM" : "GRILLE ABRITEL");
    // Shared reliability rules are kept.
    expect(system(r)).toContain("FIABILITÉ FACTUELLE");
    expect(system(r)).toContain("N'invente JAMAIS de statistiques");
  });

  it("titles follow each platform's limit (schema)", () => {
    expect(titleItems(buildAnalysisRequest(base)).maxLength).toBe(50);
    expect(titleItems(buildAnalysisRequest({ ...base, platform: "booking" })).maxLength).toBe(60);
    expect(titleItems(buildAnalysisRequest({ ...base, platform: "abritel" })).maxLength).toBe(40);
  });

  it("a manual import is not described as read from the link", () => {
    const manual = userText(buildAnalysisRequest({ ...base, platform: "abritel", textSource: "manual" }));
    expect(manual).toContain("copié par le propriétaire depuis Abritel");
    expect(manual).not.toContain("récupéré automatiquement");
    expect(userText(buildAnalysisRequest(base))).toContain("récupéré automatiquement depuis le lien");
  });

  it("maps B2B platform ids to grids (Vrbo uses Abritel's)", () => {
    expect(analysisPlatformFor("airbnb")).toBe("airbnb");
    expect(analysisPlatformFor("unknown")).toBe("airbnb");
    expect(analysisPlatformFor("booking")).toBe("booking");
    expect(analysisPlatformFor("vrbo")).toBe("abritel");
    expect(analysisPlatformFor("other")).toBeNull();
  });

  it("a report without platform is an Airbnb report", () => {
    expect(reportPlatform(undefined).label).toBe("Airbnb");
    expect(reportPlatform("abritel").titleMaxLength).toBe(40);
    expect(reportPlatform("abritel").titleMinLength).toBe(20);
  });

  it("title sanitizer: same Airbnb behaviour, other limits for other platforms", () => {
    const t = "Grand chalet familial avec jardin et vue sur le lac d'Annecy, 4 chambres";
    expect(sanitizeAirbnbTitles([t])).toEqual(sanitizeTitles([t], 50));
    expect(sanitizeTitles([t], 80)).toEqual([t]);
  });
});
