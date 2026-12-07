import { describe, expect, it } from "vitest";
import { buildPaywallPlan, scoreBandOf } from "./paywallPlan";
import { DEMO_RESULT } from "./demo-data";
import type { AnalysisResult } from "./types";

const base = DEMO_RESULT as AnalysisResult;
const w = (title: string, severity: "high" | "medium" | "low") => ({ title, severity, explanation: `Explication secrète ${title}`, recommendation: `Correction secrète ${title}` });

describe("buildPaywallPlan (paywall v2_plan)", () => {
  it("counts what the report really holds: axes and priority ones", () => {
    const result = { ...base, overall_score: 55, weaknesses: [w("A", "high"), w("B", "medium"), w("C", "high"), w("D", "low")] } as AnalysisResult;
    const plan = buildPaywallPlan(result);
    expect(plan.kicker).toBe("Ton annonce a encore du potentiel.");
    expect(plan.findings).toBe("Nous avons identifié 4 axes d'amélioration, dont 2 prioritaires.");
    expect(plan.weaknesses.map((x) => x.title)).toEqual(["A", "C", "B"]);
    expect(plan.moreWeaknesses).toBe(1);
  });

  it("never leaks an explanation, a correction, a title proposal or the rewritten description", () => {
    const plan = buildPaywallPlan({ ...base, weaknesses: [w("Photo sombre", "high")] } as AnalysisResult);
    const json = JSON.stringify(plan);
    expect(json).not.toContain("secrète");
    for (const t of base.title_analysis.suggested_titles) expect(json).not.toContain(t);
    expect(json).not.toContain(base.description_analysis.improved_description.slice(0, 40));
    for (const p of base.top_priorities) expect(json).not.toContain(p.recommended_change);
  });

  it("a high score is told it is solid, with 'ajustements', never 'potentiel'", () => {
    const plan = buildPaywallPlan({ ...base, overall_score: 86, weaknesses: [w("A", "low"), w("B", "low")] } as AnalysisResult);
    expect(plan.scoreBand).toBe("high");
    expect(plan.kicker).toBe("Ton annonce est déjà solide.");
    expect(plan.findings).toBe("Nous avons identifié 2 ajustements possibles.");
  });

  it("singular and 'all priority' wordings", () => {
    expect(buildPaywallPlan({ ...base, overall_score: 40, weaknesses: [w("A", "high")] } as AnalysisResult).findings).toBe(
      "Nous avons identifié 1 axe d'amélioration, classé prioritaire."
    );
    expect(buildPaywallPlan({ ...base, overall_score: 40, weaknesses: [w("A", "high"), w("B", "high")] } as AnalysisResult).findings).toBe(
      "Nous avons identifié 2 axes d'amélioration, tous prioritaires."
    );
  });

  it("missing data: neutral wording, no invented figure, nothing announced that is absent", () => {
    const empty = {
      overall_score: 60,
      weaknesses: [],
      top_priorities: [],
      title_analysis: { suggested_titles: [] },
      description_analysis: { improved_description: "" },
      photo_analysis: [],
      recommended_photo_order: [],
      action_plan: [],
    } as unknown as AnalysisResult;
    const plan = buildPaywallPlan(empty);
    expect(plan.kicker).toBe("Ton diagnostic est prêt.");
    expect(plan.findings).toBeNull();
    expect(plan.unlockLines).toEqual([]);
    expect(plan.weaknesses).toEqual([]);
    // Legacy rows without any of these fields do not throw.
    expect(() => buildPaywallPlan({ overall_score: 30 } as never)).not.toThrow();
  });

  it("unlock lines follow the report: priorities first, then the deliverables, then the action plan", () => {
    const plan = buildPaywallPlan(base, 10);
    expect(plan.unlockLines[0]).toBe(`${base.top_priorities.length} changements prioritaires, dans l'ordre`);
    expect(plan.unlockLines).toContain("Ta description entièrement réécrite");
    expect(plan.unlockLines.at(-1)).toBe(`Un plan d'action personnalisé en ${base.action_plan.length} étapes`);
  });

  it("score bands use the verdict thresholds", () => {
    expect(scoreBandOf(80)).toBe("high");
    expect(scoreBandOf(79)).toBe("mid");
    expect(scoreBandOf(49)).toBe("low");
    expect(scoreBandOf(undefined)).toBe("low");
  });
});
