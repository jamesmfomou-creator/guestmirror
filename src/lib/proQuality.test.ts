import { describe, expect, it } from "vitest";
import airbnb from "@/lib/__fixtures__/staging-2026-12-01/airbnb.json";
import booking from "@/lib/__fixtures__/staging-2026-12-01/booking.json";
import abritel from "@/lib/__fixtures__/staging-2026-12-01/abritel.json";
import sources from "@/lib/__fixtures__/staging-2026-12-01/sources.json";
import {
  applyProQuality,
  countAssertiveAiImageClaims,
  filterProTitles,
  findContradictions,
  isNonIssue,
  reviewDescription,
  type ProSources,
} from "@/lib/proQuality";
import type { AnalysisResult } from "@/lib/types";

const src = (platform: "airbnb" | "booking" | "abritel"): ProSources => ({ platform, ...sources[platform] });
const R = { airbnb, booking, abritel } as unknown as Record<string, AnalysisResult>;

describe("replayed on the real staging reports (2026-12-01)", () => {
  it("Airbnb: the 'ready to publish' description added details and mixed tu / vous", () => {
    const r = reviewDescription(R.airbnb.description_analysis.improved_description, src("airbnb"));
    expect(r.unverifiedTerms).toEqual(expect.arrayContaining(["moderne", "vue dégagée", "lever du soleil", "confortable"]));
    expect(r.register).toBe("mixed"); // "Réveille-toi" … "vos repas"
    expect(r.unverifiedNumbers).toEqual([]); // 32 m², 3e, 16 h, 2 and 10 min all come from the owner's text
    expect(applyProQuality(R.airbnb, src("airbnb")).checks.descriptionReady).toBe(false);
  });

  it("Abritel: 'entièrement rénovée' is flagged (the owner wrote 'rénovée')", () => {
    const r = reviewDescription(R.abritel.description_analysis.improved_description, src("abritel"));
    expect(r.unverifiedTerms).toContain("entièrement");
    expect(r.unverifiedTerms).not.toContain("rénové");
    expect(r.register).toBe("ok");
  });

  it("Booking.com: the faithful description is ready, its two non-problems are dropped", () => {
    const r = reviewDescription(R.booking.description_analysis.improved_description, src("booking"));
    expect(r).toEqual({ unverifiedTerms: [], unverifiedNumbers: [], register: "ok" });
    const { result, checks } = applyProQuality(R.booking, src("booking"));
    expect(checks.descriptionReady).toBe(true);
    expect(checks.droppedIssues).toBe(3); // "conforme à l'esprit Booking.com", the name-rules caveat, "rien à signaler"
    const kept = [...result.title_analysis.issues, ...result.description_analysis.issues].join(" ");
    expect(kept).not.toMatch(/conforme|rien à signaler|propres règles/);
    expect(result.title_analysis.issues.some((i) => i.includes("400 m"))).toBe(true); // a real problem stays
  });

  it("Abritel: 'the pergola appears in no photo' is detected against photo n°1", () => {
    const c = findContradictions(R.abritel);
    expect(c).toEqual(expect.arrayContaining([expect.objectContaining({ field: "top_priorities[0]", element: "pergola", photo: 1 })]));
    expect(c.some((x) => x.field === "first_hesitation")).toBe(true);
    expect(findContradictions(R.airbnb)).toEqual([]);
    expect(findContradictions(R.booking)).toEqual([]); // "n'apparaît qu'en 2e position" says where it is
    expect(c.every((x) => x.field !== "weaknesses[1]")).toBe(true);
  });

  it("Abritel: the old 70-73 character titles are all dropped under the official 40 limit (never cut)", () => {
    const { titles, dropped } = filterProTitles(R.abritel.title_analysis.suggested_titles, "abritel");
    expect(titles).toEqual([]);
    expect(dropped).toBe(3);
  });

  it("no stored report states a generated image as a fact (all hedged)", () => {
    for (const k of ["airbnb", "booking", "abritel"]) expect(countAssertiveAiImageClaims(R[k])).toBe(0);
  });
});

describe("titles are never cut", () => {
  it("keeps titles within bounds, drops the others whole", () => {
    const long = "Appartement Les Terrasses avec terrasse couverte - Argelès-sur-Mer"; // 66
    const { titles, dropped } = filterProTitles([long, "Appartement Les Terrasses - 400 m plage - Argelès-sur-Mer"], "booking");
    expect(titles).toEqual(["Appartement Les Terrasses - 400 m plage - Argelès-sur-Mer"]);
    expect(dropped).toBe(1);
  });
  it("Abritel minimum of 20 characters, symbols and duplicates of the current title", () => {
    expect(filterProTitles(["Maison 3 chambres", "Maison de village, terrasse", "★ Maison de village terrasse"], "abritel").titles).toEqual(["Maison de village, terrasse"]);
    expect(filterProTitles(["Studio vue mer"], "airbnb", "studio vue mer").titles).toEqual([]);
  });
});

describe("non-problems never stay in 'issues'", () => {
  it.each([
    "Aucune coordonnée (téléphone, e-mail, site web) n'apparaît dans le texte fourni, donc rien à signaler sur ce point.",
    "Le titre est descriptif et conforme à l'esprit Booking.com.",
    "Le titre respecte bien la limite de caractères.",
    "Booking.com applique ses propres règles de validation au nom de l'établissement.",
  ])("drops: %s", (t) => expect(isNonIssue(t)).toBe(true));
  it.each([
    "Le titre est clair mais reste assez factuel.",
    "Le texte ne précise pas le nombre de voyageurs.",
    "La description est conforme dans l'ensemble, mais ne précise pas la capacité.",
  ])("keeps: %s", (t) => expect(isNonIssue(t)).toBe(false));
});

describe("description register", () => {
  it("vous or impersonal is fine, tu is flagged", () => {
    const s: ProSources = { platform: "airbnb", title: "", description: "" };
    expect(reviewDescription("Vous profiterez du balcon.", { ...s, description: "balcon" }).register).toBe("ok");
    expect(reviewDescription("Profite du balcon : ton café t'attend.", { ...s, description: "balcon" }).register).toBe("tutoiement");
    expect(reviewDescription("Un studio lumineux avec balcon.", { ...s, description: "studio lumineux balcon" }).register).toBe("ok");
  });
  it("numbers not given by the owner are flagged", () => {
    expect(reviewDescription("Plage à 5 minutes.", { platform: "airbnb", title: "", description: "plage à 2 minutes" }).unverifiedNumbers).toEqual(["5"]);
  });
});

describe("applyProQuality", () => {
  it("is idempotent on the stored result", () => {
    const once = applyProQuality(R.booking, src("booking")).result;
    const twice = applyProQuality(once, src("booking")).result;
    expect(twice.title_analysis).toEqual(once.title_analysis);
    expect(twice.description_analysis).toEqual(once.description_analysis);
  });
});

describe("a suspicion of generated image is never counted as hedged when it is a claim", () => {
  const c = (t: string) => countAssertiveAiImageClaims({ weaknesses: [{ title: "", severity: "low", explanation: t, recommendation: "" }] } as never);
  it("assertive", () => {
    expect(c("La photo n°2 est une image générée par IA.")).toBe(1);
    expect(c("La photo de terrasse est une image d'illustration.")).toBe(1);
  });
  it("hedged, a question, or another word", () => {
    expect(c("La photo n°2 semble générée : vérifie qu'elle montre bien ce logement.")).toBe(0);
    expect(c("Est-ce une photo d'illustration ?")).toBe(0);
    expect(c("Espace extérieur généreux avec pergola.")).toBe(0);
  });
});
