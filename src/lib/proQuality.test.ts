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
  isRedundantPhoto1First,
  factualTitleCandidates,
  titleKey,
  titleRejection,
  reviewDescription,
  reviewTitles,
  type ProSources,
} from "@/lib/proQuality";
import type { AnalysisResult } from "@/lib/types";
import { titleCharCount } from "@/lib/titles";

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
    expect(r).toEqual({ unverifiedTerms: [], unverifiedNumbers: [], register: "ok", visualOnlyTerms: [], distanceMismatches: [] });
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

describe("unreliable recommendations are masked or flagged (review of 2026-12-01)", () => {
  it("Abritel: the priority saying the pergola is in no photo is masked, the first impression gets a warning", () => {
    const { result, checks } = applyProQuality(R.abritel, src("abritel"));
    expect(checks.masked).toEqual([expect.objectContaining({ section: "top_priorities", reason: expect.stringContaining("« pergola »") })]);
    expect(result.top_priorities.some((p) => /aucune des 4 photos/.test(p.title))).toBe(false);
    expect(result.top_priorities.map((p) => p.rank)).toEqual(result.top_priorities.map((_, i) => i + 1));
    expect(checks.warnings).toEqual([expect.objectContaining({ kind: "contradiction", target: "first_hesitation" })]);
  });
  it("Airbnb: 'put photo n°1 first' (already first) is masked, a conditional version is kept", () => {
    const { result, checks } = applyProQuality(R.airbnb, src("airbnb"));
    expect(checks.masked).toEqual([expect.objectContaining({ section: "action_plan" })]);
    expect(result.action_plan.some((a) => /photo n°1 \(vue balcon\/mer\) en premier/.test(a))).toBe(false);
    expect(isRedundantPhoto1First("Si elle n'est pas déjà ta couverture, mets la photo n°1 en premier.")).toBe(false);
    expect(isRedundantPhoto1First("Mets la photo n°12 en premier.")).toBe(false);
  });
  it("Booking: a doubtful photo proposed as cover gets a warning", () => {
    const { checks } = applyProQuality(R.booking, src("booking"));
    expect(checks.warnings).toEqual([expect.objectContaining({ kind: "doubtful_cover", target: "photo_order", message: expect.stringContaining("photo n°2") })]);
    expect(checks.masked).toEqual([]);
  });
});

describe("legitimate rewording is not flagged", () => {
  const s = (description: string): ProSources => ({ platform: "abritel", title: "", description });
  it.each([
    ["Grand séjour lumineux.", "Un séjour spacieux et lumineux."],
    ["Quartier tranquille.", "Un quartier calme."],
    ["Appartement face à la mer.", "Appartement avec vue sur la mer."],
    ["Stationnement gratuit dans la rue.", "Parking gratuit dans la rue."],
    ["Connexion internet incluse.", "Wifi inclus."],
    ["Draps et serviettes fournis.", "Linge fourni."],
    ["Couchage pour deux personnes, au troisième étage.", "Couchage pour 2 personnes, au 3e étage."],
    ["Arrivée à 16 h.", "Arrivée à partir de 16h00."],
    ["Boulangerie et marché à pied.", "Commerces accessibles à pied."],
  ])("%s → %s", (owner, proposed) => {
    expect(reviewDescription(proposed, s(owner))).toEqual({ unverifiedTerms: [], unverifiedNumbers: [], register: "ok", visualOnlyTerms: [], distanceMismatches: [] });
  });
  it("a visual feature the AI listed as visible on a photo is accepted, a non-visual one is not", () => {
    const visible = ["Photo n°1 : balcon avec deux fauteuils et vue sur la mer"];
    expect(reviewDescription("Un balcon avec vue mer.", s("Studio."), visible).unverifiedTerms).toEqual([]);
    expect(reviewDescription("Wifi et climatisation.", s("Studio."), ["Photo n°2 : climatiseur au mur"]).unverifiedTerms).toEqual(["climatisation", "wifi"]);
  });
  it("'télé' never matches 'téléphone'", () => {
    expect(reviewDescription("Sans téléphone fixe.", s("Studio.")).unverifiedTerms).toEqual([]);
  });
});

describe("suggested titles are checked like the description", () => {
  it("a capacity the owner never wrote is flagged ('pour 6'), a faithful title is not", () => {
    const r = reviewTitles(["Maison de village pour 6, terrasse", "Maison 3 chambres, terrasse, plage"], src("abritel"));
    expect(r).toEqual([{ title: "Maison de village pour 6, terrasse", terms: [], numbers: ["6"] }]);
  });
});

describe("a precise missing room is not a contradiction (real run of 2026-12-01, 2nd pass)", () => {
  const photos = [{ image_index: 4, score: 50, strengths: ["Chambre mansardée avec lit double"], weaknesses: [], recommendation: "" }, { image_index: 1, score: 60, strengths: ["Salon avec canapé"], weaknesses: [], recommendation: "" }];
  it("'la chambre avec deux lits simples n'apparaît pas' while another bedroom is shown: kept", () => {
    expect(findContradictions({ photo_analysis: photos, weaknesses: [{ title: "La chambre avec deux lits simples n'apparaît pas dans les photos reçues", severity: "low", explanation: "", recommendation: "" }] } as never)).toEqual([]);
  });
  it("'aucune photo ne montre le séjour dans son ensemble' while a sofa close-up is shown: kept", () => {
    expect(findContradictions({ photo_analysis: photos, weaknesses: [{ title: "Aucune des 3 photos ne montre la chambre ni le séjour dans son ensemble", severity: "low", explanation: "", recommendation: "" }] } as never)).toEqual([]);
  });
  it("the pergola said absent while photo n°1 shows it is still caught", () => {
    expect(findContradictions(R.abritel).some((c) => c.element === "pergola")).toBe(true);
  });
  it("masked items keep their full text, dropped titles their length", () => {
    const { checks } = applyProQuality(R.abritel, src("abritel"));
    expect(checks.masked[0].text).toBeTruthy();
    expect(checks.droppedTitleList?.map((t) => t.length)).toEqual([73, 73, 70]);
  });
});

describe("titles: at least 3 conforming titles when the data allow it (Abritel, both real runs)", () => {
  it("run 1: the 3 AI titles (70-73 chars) are dropped whole, 3 factual 20-40 titles are composed", async () => {
    const { result, checks } = applyProQuality(R.abritel, src("abritel"));
    const titles = result.title_analysis.suggested_titles;
    expect(titles.length).toBeGreaterThanOrEqual(3);
    for (const t of titles) {
      expect(titleRejection(t, "abritel")).toBeNull();
      expect(reviewTitles([t], src("abritel"))).toEqual([]);
    }
    expect(new Set(titles.map(titleKey)).size).toBe(titles.length);
    expect(checks.fallbackTitles).toEqual(titles);
    expect(checks.droppedTitleList?.map((d) => d.reason)).toEqual(["too_long", "too_long", "too_long"]);
  });
  it("run 2 (no title left): same", async () => {
    const run2 = (await import("@/lib/__fixtures__/staging-2026-12-01-run2/abritel.json")).default as unknown as AnalysisResult;
    const { result } = applyProQuality(run2, src("abritel"));
    expect(result.title_analysis.suggested_titles.length).toBeGreaterThanOrEqual(3);
    console.log(result.title_analysis.suggested_titles);
  });
  it("conforming AI titles are kept first, nothing is added when there are already 3", () => {
    const { result, checks } = applyProQuality(R.airbnb, src("airbnb"));
    expect(result.title_analysis.suggested_titles.slice(0, 4)).toEqual(R.airbnb.title_analysis.suggested_titles.filter((t) => titleRejection(t, "airbnb") === null));
    expect(checks.fallbackTitles).toEqual([]);
  });
  it("Abritel rules: « privé », discounts, contact details, capitals only; duplicates by key", () => {
    expect(titleRejection("Maison privée avec piscine", "abritel")).toBe("forbidden_word");
    expect(titleRejection("Maison -20 % en juin, terrasse", "abritel")).toBe("forbidden_word");
    expect(titleRejection("Maison terrasse 06 12 34 56 78", "abritel")).toBe("contact");
    expect(titleRejection("MAISON AVEC TERRASSE ET JARDIN", "abritel")).toBe("all_caps");
    expect(titleRejection("Maison privée avec piscine", "airbnb")).toBeNull();
    expect(filterProTitles(["Maison avec terrasse, plage", "maison avec terrasse - plage !"], "abritel").titles).toHaveLength(1);
  });
  it("no fallback is invented when the owner's text has no property type", () => {
    expect(factualTitleCandidates({ platform: "abritel", title: "Super séjour", description: "Très agréable." })).toEqual([]);
  });
});

describe("coherence: cover advice, order and declared facts", () => {
  const photos = [
    { image_index: 1, score: 70, strengths: ["Salon lumineux"], weaknesses: [], recommendation: "" },
    { image_index: 2, score: 60, strengths: ["Terrasse"], weaknesses: ["Rendu très lissé : vérifie qu'elle correspond bien à ton logement"], recommendation: "" },
    { image_index: 3, score: 65, strengths: ["Chambre"], weaknesses: [], recommendation: "" },
  ];
  const base = { photo_analysis: photos, recommended_photo_order: [1, 2], top_priorities: [], weaknesses: [], summary: "", first_hesitation: "" };
  it("an unconditional cover advice for a doubtful photo is masked, a conditional one is kept", () => {
    const { result, checks } = applyProQuality({ ...base, action_plan: ["Mets la photo n°2 en couverture.", "Si elle montre bien ton logement, mets la photo n°2 en couverture."] } as Partial<AnalysisResult>, src("booking"));
    expect(result.action_plan).toEqual(["Si elle montre bien ton logement, mets la photo n°2 en couverture."]);
    expect(checks.masked[0].reason).toContain("photo n°2");
  });
  it("advice proposing another cover than the recommended order gets a warning", () => {
    const { checks } = applyProQuality({ ...base, action_plan: ["Utilise la photo n°3 comme photo de couverture."] } as Partial<AnalysisResult>, src("booking"));
    expect(checks.warnings.some((w) => w.kind === "order_mismatch")).toBe(true);
  });
  it("a 'declared' fact absent from the owner's text moves to 'to confirm' (never a confirmed fact)", () => {
    const { result, checks } = applyProQuality({ ...base, action_plan: [], information_sources: { declared: ["Appartement de 55 m²", "Climatisation dans le séjour"], visible: [], to_confirm: [] } } as Partial<AnalysisResult>, src("booking"));
    expect(result.information_sources?.declared).toEqual(["Appartement de 55 m²"]);
    expect(result.information_sources?.to_confirm).toEqual(["Climatisation dans le séjour"]);
    expect(checks.movedToConfirm).toEqual(["Climatisation dans le séjour"]);
  });
});

describe("Abritel title bounds, exact limits (20 to 40 characters)", () => {
  // Built from real words so the count is unambiguous (titleCharCount counts code points, spaces included).
  const make = (n: number) => {
    const base = "Maison de village avec terrasse couverte et grand jardin calme";
    return base.slice(0, n).replace(/\s$/, "x");
  };
  it.each([
    [19, "too_short"],
    [20, null],
    [39, null],
    [40, null],
    [41, "too_long"],
  ])("%i characters → %s", (n, expected) => {
    const t = make(n as number);
    expect(titleCharCount(t)).toBe(n);
    expect(titleRejection(t, "abritel")).toBe(expected);
  });
  it("« Maison de village avec terrasse couverte » is exactly 40 characters: accepted", () => {
    expect(titleCharCount("Maison de village avec terrasse couverte")).toBe(40);
    expect(titleRejection("Maison de village avec terrasse couverte", "abritel")).toBeNull();
  });
  it("accents count as one character each", () => {
    expect(titleCharCount("Maison à côté de la plage, très prisée")).toBe(38);
  });
  it("fallback titles: all within 20-40, distinct, factual, and the margin (≤ 35) is used first", () => {
    for (const r of [R.abritel]) {
      const { result, checks } = applyProQuality(r, src("abritel"));
      const fb = checks.fallbackTitles ?? [];
      expect(fb.length).toBe(3);
      for (const t of fb) {
        expect(titleCharCount(t)).toBeGreaterThanOrEqual(20);
        expect(titleCharCount(t)).toBeLessThanOrEqual(40);
        expect(reviewTitles([t], src("abritel"))).toEqual([]);
      }
      expect(fb.every((t) => titleCharCount(t) <= 35)).toBe(true);
      expect(new Set(result.title_analysis.suggested_titles.map(titleKey)).size).toBe(result.title_analysis.suggested_titles.length);
    }
  });
});

describe("real conciergerie run of 2026-12-03: two false positives fixed", () => {
  it("a photo whose recommendation suggests a bathroom does not 'show' a bathroom", () => {
    const r = {
      photo_analysis: [{ image_index: 10, score: 50, strengths: ["Montre le plan de travail"], weaknesses: ["Cinquième vue de la même cuisine"], recommendation: "À remplacer par une photo d'un espace non encore montré, comme la salle de bains." }],
      weaknesses: [{ title: "Salle de bains absente des photos reçues", severity: "medium", explanation: "Aucune des 10 photos reçues ne montre la salle de bains.", recommendation: "" }],
    };
    expect(findContradictions(r as never)).toEqual([]);
  });
  it("'lave-linge' is not 'linge fourni'; appliances seen on a photo are accepted", () => {
    const s: ProSources = { platform: "airbnb", title: "", description: "Cuisine équipée." };
    expect(reviewDescription("Un lave-linge est à disposition.", s).unverifiedTerms).toEqual(["lave-linge"]);
    expect(reviewDescription("Un lave-linge est à disposition.", s, ["Photo n°3 : lave-linge dans un cellier"]).unverifiedTerms).toEqual([]);
    expect(reviewDescription("Linge de lit fourni.", s).unverifiedTerms).toEqual(["linge fourni"]);
  });
});
