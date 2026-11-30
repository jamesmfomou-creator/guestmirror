import { describe, expect, it } from "vitest";
import { buildOneTimeOfferLines } from "./offerCard";
import { DEMO_RESULT } from "./demo-data";
import type { AnalysisResult } from "./types";

const base = DEMO_RESULT as AnalysisResult;

describe("buildOneTimeOfferLines", () => {
  it("uses the report's real counts", () => {
    const lines = buildOneTimeOfferLines(base);
    const titles = base.title_analysis.suggested_titles.length;
    const photos = base.photo_analysis.length;
    const corrections = base.weaknesses.filter((w) => w.recommendation.trim() !== "").length;
    expect(lines).toEqual([
      `${titles} titres optimisés prêts à copier`,
      "Ta description entièrement réécrite",
      "Conseils pour ta photo de couverture",
      `${photos} photos analysées avec un ordre recommandé`,
      `${corrections} corrections personnalisées à appliquer`,
    ]);
  });

  it("leaves out sections the report does not have", () => {
    const result = {
      ...base,
      title_analysis: { ...base.title_analysis, suggested_titles: [] },
      description_analysis: { ...base.description_analysis, improved_description: "  " },
      photo_analysis: [],
      recommended_photo_order: [],
      weaknesses: [],
    } as AnalysisResult;
    expect(buildOneTimeOfferLines(result)).toEqual([]);
  });

  it("singular forms, no reordering claim without an order", () => {
    const result = {
      ...base,
      title_analysis: { ...base.title_analysis, suggested_titles: ["Un seul titre"] },
      photo_analysis: [{ ...base.photo_analysis[0], image_index: 2 }],
      recommended_photo_order: [],
      weaknesses: [base.weaknesses[0], { ...base.weaknesses[0], recommendation: "" }],
    } as AnalysisResult;
    expect(buildOneTimeOfferLines(result)).toEqual([
      "1 titre optimisé prêt à copier",
      "Ta description entièrement réécrite",
      "1 photo analysée",
      "1 correction personnalisée à appliquer",
    ]);
  });

  it("never carries report text", () => {
    const text = buildOneTimeOfferLines(base).join(" ");
    for (const t of base.title_analysis.suggested_titles) expect(text).not.toContain(t);
    expect(text).not.toContain(base.description_analysis.improved_description.slice(0, 30));
    for (const w of base.weaknesses) expect(text).not.toContain(w.recommendation.slice(0, 30));
  });

  it("counts only photos the report can show", () => {
    expect(buildOneTimeOfferLines(base, 3)).toContain("3 photos analysées avec un ordre recommandé");
    expect(buildOneTimeOfferLines(base, 0).some((l) => l.includes("photo analysée") || l.includes("photos analysées"))).toBe(false);
  });

  it("survives a malformed report", () => {
    expect(() => buildOneTimeOfferLines({} as AnalysisResult)).not.toThrow();
    expect(buildOneTimeOfferLines({ weaknesses: [null], photo_analysis: [null] } as unknown as AnalysisResult)).toEqual([]);
  });
});
