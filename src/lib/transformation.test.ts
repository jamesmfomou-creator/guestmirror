import { describe, expect, it } from "vitest";
import { DEMO_RESULT } from "./demo-data";
import type { AnalysisResult } from "./types";
import { buildTransformation, disclaimerText, LOCKED_DESCRIPTION_MAX, mentionsPhotoPlace, normalizedOrder, titleOpening, txUnlockSummary } from "./transformation";

const IMAGES = ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg", "https://x/4.jpg", "https://x/5.jpg"];
const base = (over: Partial<AnalysisResult> & Record<string, unknown> = {}): AnalysisResult =>
  ({
    ...structuredClone(DEMO_RESULT),
    listing_title: "Superbe appartement au cœur de Marseille",
    listing_description_excerpt: "Bel appartement rénové, très calme. Idéalement situé.",
    ...over,
  }) as AnalysisResult;

const json = (v: unknown) => JSON.stringify(v);

describe("normalizedOrder", () => {
  it("keeps a valid permutation", () => expect(normalizedOrder([3, 1, 2], 3)).toEqual([3, 1, 2]));
  it("drops invalid and repeated numbers, appends forgotten photos in their order", () =>
    expect(normalizedOrder([4, 4, 9, 0, 2, "1", 1.5], 5)).toEqual([4, 2, 1, 3, 5]));
  it("no order: current order", () => expect(normalizedOrder(null, 3)).toEqual([1, 2, 3]));
});

describe("buildTransformation — unlocked report", () => {
  const r = base();
  const t = buildTransformation(r, IMAGES, { locked: false, city: "Marseille", guestCapacity: "4" })!;

  it("before = the real listing in its current order", () => {
    expect(t.before.title).toBe("Superbe appartement au cœur de Marseille");
    expect(t.before.gallery.map((p) => p.n)).toEqual([1, 2, 3, 4, 5]);
    expect(t.before.cover?.url).toBe(IMAGES[0]);
    expect(t.before.description).toBe("Bel appartement rénové, très calme. Idéalement situé.");
  });

  it("after = the report's recommended order, first different title, full rewritten description", () => {
    expect(t.after.gallery.map((p) => p.n)).toEqual(normalizedOrder(r.recommended_photo_order, 5));
    expect(t.after.cover?.n).toBe(r.recommended_photo_order[0]);
    expect(t.after.title).toBe(r.title_analysis.suggested_titles[0]);
    expect(t.after.description).toBe(r.description_analysis.improved_description.trim());
    expect(t.after.descriptionIsExcerpt).toBe(false);
    expect(t.after.orderLocked).toBe(false);
  });

  it("carries the paid content: every title variant, photo verdicts, missing information", () => {
    expect(t.titleVariants.length).toBeGreaterThan(1);
    expect(t.after.gallery.every((p) => p.score !== null)).toBe(true);
    expect(t.missingInformation.length).toBeGreaterThan(0);
  });

  it("each change says why, in the report's own words", () => {
    const kinds = t.changes.map((c) => c.kind);
    expect(kinds).toContain("cover");
    expect(kinds).toContain("title");
    expect(kinds).toContain("description");
    for (const c of t.changes.filter((c) => c.kind !== "order")) expect(c.reasons.length).toBeGreaterThan(0);
  });

  it("facts are only what is known (no guess)", () => {
    expect(t.facts).toEqual({ city: "Marseille", propertyType: null, guests: "4", bedrooms: null, beds: null, baths: null, rating: null });
    const withFacts = buildTransformation(base({ listing_facts: { bedrooms: 2, beds: 3, baths: 1, rating: "4,87" } }), IMAGES, { locked: false })!;
    expect(withFacts.facts).toMatchObject({ bedrooms: 2, beds: 3, baths: 1, rating: "4,87" });
  });
});

describe("buildTransformation — locked report (free page boundary)", () => {
  const r = base();
  const t = buildTransformation(r, IMAGES, { locked: true, city: "Marseille" })!;
  const payload = json(t);

  it("shows the recommended cover and only the opening of the new title (the full title is paid)", () => {
    const full = r.title_analysis.suggested_titles[0];
    expect(t.after.cover?.n).toBe(r.recommended_photo_order[0]);
    expect(t.after.titleIsExcerpt).toBe(true);
    expect(t.after.title).toBe(titleOpening(full));
    expect(full.startsWith(t.after.title!)).toBe(true);
    expect(t.after.title!.length).toBeLessThan(full.length);
    expect(payload).not.toContain(full);
  });

  it("the new cover is shown, no order at all for the other photos; never the paid photo verdicts", () => {
    const cover = r.recommended_photo_order[0];
    expect(t.after.gallery.map((p) => p.n)).toEqual([cover]);
    expect(t.after.cover?.n).toBe(cover);
    expect(t.after.orderLocked).toBe(true);
    expect(JSON.stringify(t)).not.toContain(JSON.stringify(r.recommended_photo_order));
    for (const p of t.after.gallery) {
      expect(p.score).toBeNull();
      expect(p.note).toBeNull();
    }
  });

  it("never carries the other titles, the full description, photo verdicts or missing information", () => {
    expect(t.titleVariants).toEqual([]);
    expect(t.titleVariantCount).toBeGreaterThan(1);
    for (const other of r.title_analysis.suggested_titles.slice(1)) expect(payload).not.toContain(other);
    expect(t.after.description!.length).toBeLessThanOrEqual(LOCKED_DESCRIPTION_MAX);
    expect(t.after.descriptionIsExcerpt).toBe(true);
    expect(payload).not.toContain(r.description_analysis.improved_description.slice(-80));
    for (const p of r.photo_analysis) {
      expect(payload).not.toContain(p.recommendation);
      for (const w of p.weaknesses) expect(payload).not.toContain(w);
    }
    for (const m of r.description_analysis.missing_information) expect(payload).not.toContain(m);
    for (const a of r.action_plan) expect(payload).not.toContain(a);
    for (const w of r.weaknesses) expect(payload).not.toContain(w.recommendation);
    expect(t.after.gallery.every((p) => p.score === null && p.note === null)).toBe(true);
  });

  it("at most the report's first issue per change", () => {
    for (const c of t.changes) expect(c.reasons.length).toBeLessThanOrEqual(1);
  });
});

describe("buildTransformation — edge cases", () => {
  it("a strength that points at a photo by its place is not shown on the optimised listing", () => {
    const t = buildTransformation(
      base({ strengths: [{ title: "La dernière photo montre un intérieur lumineux", explanation: "x" }, { title: "Terrasse avec vue dégagée", explanation: "y" }] }),
      IMAGES,
      { locked: true }
    )!;
    expect(t.highlights).toEqual(["Terrasse avec vue dégagée"]);
  });

  it("mentionsPhotoPlace: places and numbers of the current gallery", () => {
    for (const s of ["La dernière photo montre un intérieur lumineux", "La première photo est sombre", "photo n°3 floue", "Photos 4 et 5 redondantes", "ta couverture actuelle"])
      expect(mentionsPhotoPlace(s)).toBe(true);
    for (const s of ["Intérieur lumineux", "Belles photos du salon", "Terrasse avec vue"]) expect(mentionsPhotoPlace(s)).toBe(false);
  });

  it("nothing to transform: null (the page keeps the classic result)", () => {
    const r = base({
      recommended_photo_order: [1, 2, 3, 4, 5],
      title_analysis: { current_title: "A", issues: [], suggested_titles: [] },
      description_analysis: { issues: [], missing_information: [], improved_description: "" },
    });
    expect(buildTransformation(r, IMAGES, { locked: false })).toBeNull();
  });

  it("a single photo: no order change, cover unchanged", () => {
    const t = buildTransformation(base({ recommended_photo_order: [1] }), IMAGES.slice(0, 1), { locked: false })!;
    expect(t.changes.map((c) => c.kind)).not.toContain("order");
    expect(t.changes.map((c) => c.kind)).not.toContain("cover");
    expect(t.after.cover?.url).toBe(IMAGES[0]);
  });

  it("a photo not stored (empty slot) is never shown and keeps the others' numbers", () => {
    const imgs = [IMAGES[0], "", IMAGES[2], IMAGES[3], IMAGES[4]];
    const t = buildTransformation(base({ recommended_photo_order: [2, 3, 1, 4, 5] }), imgs, { locked: false })!;
    expect(t.after.gallery.map((p) => p.n)).toEqual([3, 1, 4, 5]);
    expect(t.after.cover?.n).toBe(3);
    expect(t.photosAnalysed).toBe(4);
  });

  it("broken model text is never shown", () => {
    const t = buildTransformation(
      base({ title_analysis: { current_title: "x", issues: ["<parameter name=x>", "Titre trop court, rien sur le logement."], suggested_titles: ['{"a":1}', "Studio lumineux près du Vieux-Port"] } }),
      IMAGES,
      { locked: false }
    )!;
    expect(t.after.title).toBe("Studio lumineux près du Vieux-Port");
    expect(json(t)).not.toContain("parameter");
  });

  it("a title over Airbnb's limit is never proposed", () => {
    const long = "Magnifique appartement lumineux et très spacieux au cœur de Marseille";
    const t = buildTransformation(base({ title_analysis: { current_title: "x", issues: ["Titre trop court."], suggested_titles: [long, "Appartement lumineux à Marseille"] } }), IMAGES, { locked: false })!;
    expect(t.after.title).toBe("Appartement lumineux à Marseille");
    expect(t.titleVariants).not.toContain(long);
  });

  it("a title already good is kept and said so", () => {
    const cur = "Superbe appartement au cœur de Marseille";
    const t = buildTransformation(base({ title_analysis: { current_title: cur, issues: [], suggested_titles: [cur] } }), IMAGES, { locked: false })!;
    expect(t.titleKept).toBe(true);
    expect(t.after.title).toBe(cur);
    expect(t.changes.map((c) => c.kind)).not.toContain("title");
  });

  it("no real description stored: before.description is null (never a placeholder)", () => {
    const t = buildTransformation(base({ listing_description_excerpt: undefined }), IMAGES, { locked: false })!;
    expect(t.before.description).toBeNull();
  });
});

import { transformationUnlockLines } from "./transformation";
describe("transformationUnlockLines", () => {
  it("counts only, nothing of the report's content", () => {
    const r = base();
    const t = buildTransformation(r, IMAGES, { locked: true })!;
    const lines = transformationUnlockLines(t, r.weaknesses.length);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    const text = lines.join(" ");
    for (const s of r.title_analysis.suggested_titles) expect(text).not.toContain(s);
    expect(text).toContain(`${r.weaknesses.length} point`);
  });
});

import { isMetaText } from "./transformation";
describe("model meta text (refusals) is never a rewritten description", () => {
  const refusals = [
    "Je ne peux pas proposer de description améliorée car aucune description actuelle ne m'a été fournie.",
    "Je n'ai pas le texte de description actuel sous les yeux, donc je ne peux pas le réécrire précisément.",
    "Je ne peux pas proposer une description améliorée pertinente tant que le lien ne renvoie pas vers la vraie fiche.",
  ];
  it("detects them", () => refusals.forEach((r) => expect(isMetaText(r)).toBe(true)));
  it("keeps real descriptions", () => {
    expect(isMetaText("Profitez d'une terrasse avec vue dégagée, en plein cœur de Marseille.")).toBe(false);
    expect(isMetaText("Je vous accueille dans mon appartement lumineux, à deux pas de la plage.")).toBe(false);
  });
  it("the transformation drops it", () => {
    const t = buildTransformation(base({ description_analysis: { issues: ["x"], missing_information: [], improved_description: refusals[0] } }), IMAGES, { locked: true })!;
    expect(t.after.description).toBeNull();
    expect(t.changes.map((c) => c.kind)).not.toContain("description");
  });
});

describe("the model talking about itself is never a 'why'", () => {
  it("first-person issues are dropped, real ones kept", () => {
    const r = base();
    r.title_analysis = {
      ...r.title_analysis,
      issues: [
        "Aucun titre n'a été communiqué dans les informations fournies, donc je ne peux pas l'évaluer tel quel.",
        "Le titre ne mentionne pas la vue mer, ton meilleur atout.",
      ],
    };
    const t = buildTransformation(r, IMAGES, { locked: true })!;
    const title = t.changes.find((c) => c.kind === "title")!;
    expect(title.reasons).toEqual(["Le titre ne mentionne pas la vue mer, ton meilleur atout."]);
    expect(title.moreLocked).toBe(false);
  });
});

describe("an already good listing is not rewritten to look busy", () => {
  it("no problem found in the title: the title is kept, even if the model proposed others", () => {
    const cur = "Superbe appartement au cœur de Marseille";
    const t = buildTransformation(base({ title_analysis: { current_title: cur, issues: [], suggested_titles: ["Appartement lumineux au cœur de Marseille"] } }), IMAGES, { locked: false })!;
    expect(t.after.title).toBe(cur);
    expect(t.titleKept).toBe(true);
    expect(t.changes.map((c) => c.kind)).not.toContain("title");
  });
  it("no problem found in the description: it is not presented as rewritten", () => {
    const r = base();
    r.description_analysis = { ...r.description_analysis, issues: [] };
    const t = buildTransformation(r, IMAGES, { locked: false });
    expect(t?.changes.map((c) => c.kind) ?? []).not.toContain("description");
  });
});

describe("passages left to fill are flagged, never silently published", () => {
  it("finds the model's instructions inside the rewritten description", async () => {
    const { placeholdersIn } = await import("./transformation");
    const t = "Le salon est lumineux. La cuisine est équipée (précisez ici les équipements clés, par exemple four, lave-vaisselle). Surface : [surface en m²].";
    const found = placeholdersIn(t);
    expect(found.some((f) => f.startsWith("(précisez ici"))).toBe(true);
    expect(found).toContain("[surface en m²]");
    expect(placeholdersIn("Appartement lumineux (2e étage, ascenseur) près du Louvre.")).toEqual([]);
  });
});

describe("buildTransformation — the model's placeholders are not values", () => {
  it('"Non fourni" as the current title is treated as unknown, never shown as a title', () => {
    for (const v of ["Non fourni", "non fourni.", "N/A", "Non disponible"]) {
      const t = buildTransformation(base({ listing_title: v, title_analysis: { ...DEMO_RESULT.title_analysis, current_title: v } }), IMAGES, { locked: false })!;
      expect(t.before.title).toBeNull();
    }
    const real = buildTransformation(base({ listing_title: "Non loin du port, studio calme" }), IMAGES, { locked: false })!;
    expect(real.before.title).toBe("Non loin du port, studio calme");
  });
});

describe("buildTransformation — nothing invented", () => {
  const withTitles = (titles: string[], excerpt: string, description = "Appartement lumineux au calme.") =>
    buildTransformation(
      base({
        listing_title: "Chambre à Toulouse",
        listing_description_excerpt: excerpt,
        title_analysis: { ...DEMO_RESULT.title_analysis, issues: ["Le titre ne dit rien du logement."], suggested_titles: titles },
        description_analysis: { ...DEMO_RESULT.description_analysis, improved_description: description },
      }),
      IMAGES,
      { locked: false, city: "Toulouse" }
    )!;

  it("a title stating a fact the listing does not back is never proposed", () => {
    const t = withTitles(["Chambre déco avec SDB privative à Toulouse", "Jolie chambre déco à Toulouse"], "Chambre décorée, salle de bain partagée.");
    expect(t.after.title).toBe("Jolie chambre déco à Toulouse");
    expect(t.titleVariants).not.toContain("Chambre déco avec SDB privative à Toulouse");
  });

  it("the same title is fine when the listing says it", () => {
    const t = withTitles(["Chambre déco avec SDB privative à Toulouse"], "Chambre décorée avec salle de bain privative.");
    expect(t.after.title).toBe("Chambre déco avec SDB privative à Toulouse");
  });

  it("unbacked facts in the rewritten description are listed to check before publishing", () => {
    const t = withTitles([], "Chambre décorée.", "Chambre de 18 m² avec piscine et parking, au calme.");
    expect(t.after.descriptionToCheck).toEqual(expect.arrayContaining(["piscine", "parking", "calme", "surface"]));
    const locked = buildTransformation(base({ description_analysis: { ...DEMO_RESULT.description_analysis, improved_description: "Avec piscine." } }), IMAGES, { locked: true })!;
    expect(locked.after.descriptionToCheck).toEqual([]);
  });
});

describe("titleOpening (locked page)", () => {
  it("keeps about 60 % of the words, never all, never fewer than 2", () => {
    expect(titleOpening("Appartement cosy, rue piétonne du centre de Paris")).toBe("Appartement cosy, rue piétonne du");
    expect(titleOpening("Studio lumineux Lille")).toBe("Studio lumineux");
    expect(titleOpening("Studio Lille")).toBeNull();
  });
});

describe("txUnlockSummary / disclaimerText", () => {
  it("says only what this report holds", () => {
    const t = buildTransformation(DEMO_RESULT as unknown as AnalysisResult, IMAGES, { locked: true })!;
    const s = txUnlockSummary(t, true);
    expect(s.startsWith("Photos retouchées")).toBe(true);
    expect(s.endsWith(", prêts à publier.")).toBe(true);
    expect(txUnlockSummary(t, false).startsWith("Photos")).toBe(false);
  });
  it("the score is the estimate", () => {
    expect(disclaimerText("GuestMirror est une estimation produite à partir…")).toBe("Le score GuestMirror est une estimation produite à partir…");
    expect(disclaimerText("Le score GuestMirror est une estimation")).toBe("Le score GuestMirror est une estimation");
  });
});
