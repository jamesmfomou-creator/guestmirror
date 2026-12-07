import type { AnalysisResult } from "@/lib/types";
import { buildPaywallPreview, type PaywallPreviewWeakness } from "@/lib/paywallPreview";
import { buildOneTimeOfferLines } from "@/lib/offerCard";

// Paywall "v2_plan" (lib/paywallExperiment.ts): the post-analysis paywall,
// personalised with what THIS report really holds.
//
// Server side only. Same boundary as lib/paywallPreview.ts: the object
// returned here is serialized into the page of a visitor who has not paid, so
// it carries plain sentences built here from COUNTS, plus the names (never
// the explanation or the correction) of at most three weaknesses -- exactly
// what paywall v2 already showed. Never a recommendation, a suggested title,
// the rewritten description, a photo verdict or an action.
//
// Nothing is invented: every figure is a count of what is stored, a section
// the report does not have is not mentioned, and an empty or legacy report
// falls back to neutral wording. No AI call.

export type ScoreBand = "high" | "mid" | "low";

export interface PaywallPlan {
  scoreBand: ScoreBand;
  /** Personalised reminder, e.g. "Ton annonce a encore du potentiel." */
  kicker: string;
  /** What the diagnostic found, from real counts; null when it found nothing countable. */
  findings: string | null;
  /** Up to three weakness names, most severe first (as paywall v2). */
  weaknesses: PaywallPreviewWeakness[];
  /** Weaknesses found but not named above. */
  moreWeaknesses: number;
  /** "What you unlock", one line per section the report really has. */
  unlockLines: string[];
  weaknessCount: number;
  highSeverityCount: number;
  priorityCount: number;
}

/** Same thresholds as verdictFor (lib/utils.ts): 80+ "JE CLIQUE". */
export function scoreBandOf(score: unknown): ScoreBand {
  const s = typeof score === "number" && Number.isFinite(score) ? score : 0;
  if (s >= 80) return "high";
  if (s >= 50) return "mid";
  return "low";
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function buildPaywallPlan(result: AnalysisResult, imageCount?: number): PaywallPlan {
  const preview = buildPaywallPreview(result);
  const raw = result as unknown as Record<string, unknown>;
  const band = scoreBandOf(raw.overall_score);
  const { weaknessCount, highSeverityCount, priorityCount } = preview;

  // A high score is never told it has "a lot of potential": it is polished.
  const kicker =
    band === "high"
      ? "Ton annonce est déjà solide."
      : weaknessCount > 0 || priorityCount > 0
        ? "Ton annonce a encore du potentiel."
        : "Ton diagnostic est prêt.";

  let findings: string | null = null;
  if (weaknessCount > 0) {
    const what =
      band === "high"
        ? plural(weaknessCount, "ajustement possible", "ajustements possibles")
        : plural(weaknessCount, "axe d'amélioration", "axes d'amélioration");
    const prio =
      highSeverityCount > 0 && highSeverityCount < weaknessCount
        ? `, dont ${highSeverityCount} ${highSeverityCount === 1 ? "prioritaire" : "prioritaires"}`
        : highSeverityCount > 0 && weaknessCount > 1
          ? ", tous prioritaires"
          : highSeverityCount === 1
            ? ", classé prioritaire"
            : "";
    findings = `Nous avons identifié ${what}${prio}.`;
  } else if (priorityCount > 0) {
    findings = `Nous avons identifié ${plural(priorityCount, "changement prioritaire", "changements prioritaires")} pour ton annonce.`;
  }

  // What the 7,90 € report gives for THIS listing. The deliverables come from
  // the offer card (lib/offerCard.ts: titles, description, cover advice,
  // photos, corrections), led by the priority corrections.
  const unlockLines: string[] = [];
  if (priorityCount > 0) {
    unlockLines.push(plural(priorityCount, "changement prioritaire, expliqué", "changements prioritaires, dans l'ordre"));
  }
  for (const line of buildOneTimeOfferLines(result, imageCount)) unlockLines.push(line);
  if (preview.actionCount > 0) {
    unlockLines.push(`Un plan d'action personnalisé en ${plural(preview.actionCount, "étape", "étapes")}`);
  }

  return {
    scoreBand: band,
    kicker,
    findings,
    weaknesses: preview.weaknesses,
    moreWeaknesses: Math.max(0, weaknessCount - preview.weaknesses.length),
    unlockLines,
    weaknessCount,
    highSeverityCount,
    priorityCount,
  };
}
