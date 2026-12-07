// Non-regression for every error seen in the raw AI answers of the first beta-tester run (real
// Airbnb + Booking.com listings, 03/12/2026). The listings below are INVENTED re-creations of each
// error pattern: no text, photo or place of the beta-tester is stored in the repository.
import { describe, expect, it } from "vitest";
import {
  applyProQuality,
  capacityNote,
  centreMentions,
  claimsAbsentButPresent,
  cleanPhotoRefs,
  distanceMismatches,
  distancePairs,
  factualTitleCandidates,
  fold,
  platformRuleClaim,
  removePlaceholderSentences,
  reviewDescription,
  reviewTitles,
  type ProSources,
} from "@/lib/proQuality";
import { notAnalysedItems } from "@/components/result/ProReportHeader";
import type { AnalysisResult } from "@/lib/types";

const airbnb: ProSources = {
  platform: "airbnb",
  title: "Le Galet - Appart'hôtel Les Logis Lorientais",
  description:
    "Le Galet est un duplex rénové et climatisé, à deux pas de l'hyper-centre.\n\nIl offre un séjour avec cuisine équipée, une salle d'eau et des WC séparés. À l'étage, deux chambres doubles.\n\nPort de pêche à 800m, gare à 1,2km et piscine municipale à 1,6km. Une supérette vous attend à 60m.",
  facts: ["Lorient", null, "2", 2, 2, 1],
  photoCount: 5,
  galleryTotal: 9,
  guestCapacity: "2",
};
const booking: ProSources = {
  platform: "booking",
  title: "La Petite Ourse - Studio Cosy & Climatisé",
  description:
    "[Description de l'établissement, rédigée par Booking.com]\nL’hébergement se trouve à Vannes, à respectivement 1,8 km, 1,8 km et 2,1 km de ces lieux d’intérêt : Palais des Congrès de Vannes, Vannes Expo Centre et Hôtel de Ville de Vannes. Cet appartement est à respectivement 2,6 km et 21 km de : Bibliothèque de Vannes et Golf de Baden.\n\n[Informations sur l'hébergement, rédigées par la conciergerie]\nUn studio sous les toits, proche du centre-ville. Le linge de lit et de toilette est fourni pour le canapé-lit. Arrivée autonome. Des places gratuites sont disponibles autour du logement.\n\n[Autres informations affichées sur la page]\nÉquipements : linge de maison, climatisation, canapé-lit. Parking : l'établissement ne dispose pas de parking.\nRègles : arrivée à partir de 15:00 ; départ jusqu'à 11:00.",
  facts: ["Vannes", "Studio", "2"],
  photoCount: 10,
  galleryTotal: null,
  guestCapacity: "2",
};
const photo = (i: number, strengths: string[] = [], weaknesses: string[] = [], recommendation = "") => ({ image_index: i, score: 60, strengths, weaknesses, recommendation });

describe("photo numbers: only the photos the model received", () => {
  it("a photo beyond those received is removed from a list (Booking: 'n°1, 2, 3, 6, 10 et 11' with 10 photos)", () => {
    expect(cleanPhotoRefs("Les photos n°1, 2, 3, 6, 10 et 11 montrent la cuisine.", 10).text).toBe("Les photos n°1, 2, 3, 6 et 10 montrent la cuisine.");
    expect(cleanPhotoRefs("Velux visibles sur plusieurs photos (n°1, 2, 3, 6, 7, 10, 11).", 10).text).toBe("Velux visibles sur plusieurs photos (n°1, 2, 3, 6, 7 et 10).");
    expect(cleanPhotoRefs("La poutre en photo n°4 et n°7, puis n°12.", 10).text).toBe("La poutre en photo n°4 et n°7, puis n°12.");
    expect(cleanPhotoRefs("La poutre en photo n°4 et n°7, puis n°12.", 10).orphan).toBe(true);
  });
  it("distances and counts are not photo numbers", () => {
    const t = "Sur les 10 photos reçues, la photo n°3 montre le salon, à 2,2 km de la mairie.";
    expect(cleanPhotoRefs(t, 5)).toEqual({ text: t, removed: [], orphan: false });
  });
  it("photos named as NOT analysed are allowed only with the gallery size from metadata", () => {
    const t = "Les photos 6 à 9 n'ont pas été analysées.";
    expect(cleanPhotoRefs(t, 5, 9).removed).toEqual([]);
    expect(cleanPhotoRefs(t, 5, null).orphan).toBe(true);
  });
  it("in the report: lists cleaned, an item citing only a photo not received is dropped or masked, the order filtered", () => {
    const raw = {
      photo_analysis: [1, 2, 3].map((i) => photo(i, ["Cuisine"])).concat([photo(11, ["Salle de bains"])]),
      recommended_photo_order: [2, 1, 11, 3],
      strengths: [
        { title: "Cuisine", explanation: "Les photos n°1, 2 et 11 montrent la cuisine." },
        { title: "Bains", explanation: "La photo n°11 montre la salle de bains." },
      ],
      weaknesses: [{ title: "Bains", severity: "low", explanation: "Photo n°12 sombre.", recommendation: "Refaire la photo n°12." }],
      top_priorities: [],
      action_plan: ["Déplacer la photo n°11.", "Garder les photos n°1 et 2."],
      guest_questions: ["Où se trouve la photo n°14 ?"],
      summary: "",
      first_hesitation: "",
    } as unknown as AnalysisResult;
    const { result, checks } = applyProQuality(raw, { ...booking, photoCount: 3 });
    expect(result.strengths.map((s) => s.explanation)).toEqual(["Les photos n°1 et 2 montrent la cuisine."]);
    expect(result.weaknesses).toEqual([]);
    expect(result.action_plan).toEqual(["Garder les photos n°1 et 2."]);
    expect(result.photo_analysis.map((p) => p.image_index)).toEqual([1, 2, 3]);
    expect(result.recommended_photo_order).toEqual([2, 1, 3]);
    expect(result.guest_questions).toEqual([]);
    expect(checks.photoRefs?.removed).toEqual([11, 12, 14]);
    expect(checks.masked.map((m) => m.reason).join(" ")).toContain("ne fait pas partie des 3 photos analysées");
  });
});

describe("the text to publish: declared facts only", () => {
  it("a placeholder sentence asking to contact for missing details is removed; a normal contact line is kept", () => {
    const t = "Un duplex climatisé.\n\nMerci de nous contacter pour toute précision sur la surface, les horaires d'arrivée et de départ, ou les équipements extérieurs.";
    expect(removePlaceholderSentences(t)).toEqual({ text: "Un duplex climatisé.", removed: ["Merci de nous contacter pour toute précision sur la surface, les horaires d'arrivée et de départ, ou les équipements extérieurs."] });
    const ok = "Un duplex climatisé. N'hésitez pas à nous contacter pour toute question.";
    expect(removePlaceholderSentences(ok).removed).toEqual([]);
  });
  it("an undeclared level ('au rez-de-chaussée') is flagged", () => {
    expect(reviewDescription("Au rez-de-chaussée, un séjour avec cuisine équipée.", airbnb).unverifiedTerms).toContain("rez-de-chaussée");
  });
  it("an appliance only seen on a photo is 'to confirm', not ready to publish; a declared one is fine", () => {
    const r = reviewDescription("Cuisine équipée, lave-linge à disposition.", airbnb, ["Photo n°3 : lave-linge dans un réduit"]);
    expect(r.visualOnlyTerms).toEqual(["lave-linge"]);
    expect(r.unverifiedTerms).toEqual([]);
    expect(reviewDescription("Un séjour spacieux.", airbnb, ["Photo n°2 : grand séjour lumineux"]).visualOnlyTerms).toEqual([]); // an impression, not an equipment
    const { checks } = applyProQuality({ description_analysis: { issues: [], missing_information: [], improved_description: "Cuisine équipée, lave-linge à disposition." }, information_sources: { declared: [], visible: ["Photo n°3 : lave-linge dans un réduit"], to_confirm: [] }, photo_analysis: [1, 2, 3].map((i) => photo(i)) } as unknown as AnalysisResult, airbnb);
    expect(checks.descriptionReady).toBe(false);
  });
  it("an appliance not seen and not declared (the 'lave-vaisselle' of the Airbnb answer) stays unverified", () => {
    expect(reviewDescription("Cuisine équipée (four, lave-vaisselle).", airbnb).unverifiedTerms).toEqual(["lave-vaisselle"]);
  });
});

describe("'proche du centre' is not 'au centre'", () => {
  it("how a text places the property", () => {
    expect(centreMentions(fold("à deux pas de l'hyper-centre"))).toEqual({ near: true, inside: false });
    expect(centreMentions(fold("proche du centre-ville"))).toEqual({ near: true, inside: false });
    expect(centreMentions(fold("en plein centre-ville"))).toEqual({ near: false, inside: true });
    expect(centreMentions(fold("Studio sous les toits, centre de Vannes"))).toEqual({ near: false, inside: true });
    expect(centreMentions(fold("à 1,8 km du Vannes Expo Centre et d'un centre commercial"))).toEqual({ near: false, inside: false });
  });
  it("titles placing the property in the centre are not proposed; 'proche centre' and 'cosy' are", () => {
    const r = reviewTitles(["Le Galet - Duplex climatisé, hypercentre Lorient", "La Petite Ourse - Studio sous les toits, centre de Vannes", "La Petite Ourse - Studio, proche centre Vannes", "Duplex cosy à Lorient"], airbnb);
    expect(r.map((x) => x.title)).toEqual(["Le Galet - Duplex climatisé, hypercentre Lorient", "La Petite Ourse - Studio sous les toits, centre de Vannes"]);
    expect(r[0].terms).toEqual(["au centre (ton texte dit « proche du centre »)"]);
  });
  it("a guest question stating 'en plein centre' is dropped", () => {
    const { result, checks } = applyProQuality({ guest_questions: ["Le studio est-il calme la nuit, étant donné qu'il est en plein centre-ville ?", "Où se garer ?"] } as unknown as AnalysisResult, booking);
    expect(result.guest_questions).toEqual(["Où se garer ?"]);
    expect(checks.droppedQuestions).toBe(1);
  });
});

describe("distances keep their place", () => {
  it("reads the 'respectivement' lists written by Booking.com and the 'X à 800m' style", () => {
    const b = distancePairs(booking.description!);
    expect([...b.get("hotel")!.values]).toEqual([2100]);
    expect([...b.get("palais")!.values]).toEqual([1800]);
    expect([...b.get("golf")!.values]).toEqual([21000]);
    const a = distancePairs(airbnb.description!);
    expect([...a.get("port")!.values]).toEqual([800]);
    expect([...a.get("gare")!.values]).toEqual([1200]);
  });
  it("a place grouped under another place's distance is flagged; faithful distances are not", () => {
    const wrong = "Le logement est à environ 1,8 km du Palais des Congrès, du Vannes Expo Centre et de l'Hôtel de Ville, à 2,6 km de la Bibliothèque.";
    expect(distanceMismatches(wrong, booking.description!)).toEqual(["Hôtel de Ville de Vannes : 1,8 km (ton texte : 2,1 km)"]);
    const right = "À 1,8 km du Palais des Congrès et du Vannes Expo Centre, à 2,1 km de l'Hôtel de Ville. Port de pêche à 800 m, gare à 1,2 km.";
    expect(distanceMismatches(right, `${booking.description}\n${airbnb.description}`)).toEqual([]);
    expect(reviewDescription(wrong, booking).distanceMismatches).toHaveLength(1);
  });
});

describe("capacity", () => {
  it("two double bedrooms for 2 travellers is a real inconsistency, added to 'to confirm'", () => {
    expect(capacityNote(airbnb)).toContain("deux chambres doubles (jusqu'à 4 personnes)");
    const { result } = applyProQuality({ information_sources: { declared: [], visible: [], to_confirm: [] } } as unknown as AnalysisResult, airbnb);
    expect(result.information_sources?.to_confirm.some((t) => t.includes("capacité indiquée est de 2 voyageurs"))).toBe(true);
  });
  it("consistent data is not flagged", () => {
    expect(capacityNote({ ...airbnb, description: "Une chambre avec un lit double." })).toBeNull();
    expect(capacityNote({ ...airbnb, description: "Deux chambres doubles.", guestCapacity: "4" })).toBeNull();
    expect(capacityNote({ ...airbnb, guestCapacity: null })).toBeNull();
  });
});

describe("issues claiming something absent that the text gives", () => {
  it("unqualified claims are dropped, qualified ones and real absences are kept", () => {
    expect(claimsAbsentButPresent("La description ne mentionne pas le canapé-lit.", booking)).toBe(true);
    expect(claimsAbsentButPresent("La description ne précise pas clairement que le canapé-lit est le seul couchage.", booking)).toBe(false);
    expect(claimsAbsentButPresent("Le texte ne précise pas la surface du logement.", booking)).toBe(false);
    const { result, checks } = applyProQuality(
      { description_analysis: { issues: ["La description ne mentionne pas le canapé-lit.", "Le texte ne précise pas la surface."], missing_information: ["Stationnement", "Surface du logement (m²)", "Le nombre de voyageurs n'est pas indiqué explicitement (il se déduit du canapé-lit)."], improved_description: "" } } as unknown as AnalysisResult,
      booking,
    );
    expect(result.description_analysis.issues).toEqual(["Le texte ne précise pas la surface."]);
    expect(result.description_analysis.missing_information).toEqual(["Surface du logement (m²)", "Le nombre de voyageurs n'est pas indiqué explicitement (il se déduit du canapé-lit)."]);
    expect(checks.droppedIssues).toBe(2);
  });
});

describe("platform rules are never stated as facts unless confirmed", () => {
  it("detects assertions, accepts hedged ones and the confirmed Airbnb title length", () => {
    expect(platformRuleClaim("Booking.com favorise les annonces avec plus de 20 photos.", "booking")).toBe(true);
    expect(platformRuleClaim("L'algorithme de Booking met en avant les studios bien notés.", "booking")).toBe(true);
    expect(platformRuleClaim("Booking.com limite le nom à 60 caractères.", "booking")).toBe(true);
    expect(platformRuleClaim("D'après l'aide partenaire, Booking.com favorise les photos lumineuses : à vérifier.", "booking")).toBe(false);
    expect(platformRuleClaim("Airbnb conseille moins de 50 caractères pour le titre.", "airbnb")).toBe(false);
    expect(platformRuleClaim("Le texte généré par Booking.com liste plusieurs distances.", "booking")).toBe(false);
  });
  it("a weakness built on an unconfirmed rule is masked, the issue dropped", () => {
    const { result, checks } = applyProQuality(
      {
        weaknesses: [{ title: "Trop peu de photos", severity: "medium", explanation: "Booking.com pénalise les annonces de moins de 20 photos.", recommendation: "Ajoute des photos." }],
        title_analysis: { current_title: "x", score: 50, issues: ["Booking.com impose un nom sans majuscules."], suggested_titles: [] },
      } as unknown as AnalysisResult,
      booking,
    );
    expect(result.weaknesses).toEqual([]);
    expect(checks.masked[0].reason).toContain("règle de Booking.com");
    expect(result.title_analysis.issues).toEqual([]);
  });
});

describe("evidence from a photo whose link to the property is in doubt", () => {
  it("a terrace only seen on a doubtful photo does not support a title", () => {
    const raw = {
      photo_analysis: [photo(1, ["Terrasse avec transats"], [], "Garder cette photo si elle montre bien ce logement, et vérifier qu'elle est privative."), photo(2, ["Cuisine"])],
      information_sources: { declared: [], visible: ["Photo n°1 : terrasse avec transats", "Photo n°2 : cuisine"], to_confirm: [] },
      title_analysis: { current_title: airbnb.title, score: 50, issues: [], suggested_titles: ["Duplex rénové, terrasse, à 800 m du port", "Duplex rénové et climatisé à Lorient"] },
    } as unknown as AnalysisResult;
    const { result, checks } = applyProQuality(raw, { ...airbnb, photoCount: 2 });
    expect(result.title_analysis.suggested_titles).toContain("Duplex rénové et climatisé à Lorient");
    expect(result.title_analysis.suggested_titles).not.toContain("Duplex rénové, terrasse, à 800 m du port");
    expect(checks.titleReviews[0].terms).toEqual(["terrasse"]);
  });
});

describe("fallback titles use only what the text affirms", () => {
  it("no type from 'linge de maison', no feature the text says is missing", () => {
    const t = factualTitleCandidates(booking);
    expect(t.length).toBeGreaterThan(0);
    expect(t.every((x) => x.startsWith("Studio"))).toBe(true);
    expect(t.some((x) => /parking/i.test(x))).toBe(false);
    expect(t.some((x) => /avec climatisé/.test(x))).toBe(false);
  });
});

describe("what was not analysed comes from metadata only", () => {
  it("link import with a known gallery, manual import", () => {
    expect(notAnalysedItems(5, { galleryTotal: 9 })[0]).toBe("Photos 6 à 9 de la galerie (au moins 9 publiées)");
    expect(notAnalysedItems(5, { galleryTotal: 6 })[0]).toBe("Photo 6 de la galerie (au moins 6 publiées)");
    expect(notAnalysedItems(10, null)[0]).toContain("seules les 10 photos importées ont été vues");
  });
});
