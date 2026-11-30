import type { AnalysisResult } from "@/lib/types";
import { buildPaywallPreview } from "@/lib/paywallPreview";

// The 7,90 € card on the result-page paywall, personalised with what THIS
// report really holds (offer card one_time_v2, see lib/resultVersion.ts).
//
// Server side only: the page passes the returned strings to the paywall, so
// the browser of a visitor who has not paid receives counts and fixed
// wording, never a title, the rewritten description, a recommendation or a
// photo verdict. Every line maps to a section rendered after unlock in
// app/result/[id]/page.tsx; a section the report does not have is left out,
// never announced with an invented or static figure.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Corrections = weaknesses that carry a real recommendation (StrengthsWeaknesses). */
function correctionCount(result: AnalysisResult): number {
  const raw = result as unknown as Record<string, unknown>;
  const weaknesses = Array.isArray(raw.weaknesses) ? raw.weaknesses : [];
  return weaknesses.filter((w) => {
    const rec = (w as Record<string, unknown> | null)?.recommendation;
    return typeof rec === "string" && rec.trim() !== "";
  }).length;
}

/** Advice on the current cover photo (CoverPhotoImpact: "Comment l'améliorer"). */
function hasCoverAdvice(result: AnalysisResult): boolean {
  const raw = result as unknown as Record<string, unknown>;
  const photos = Array.isArray(raw.photo_analysis) ? raw.photo_analysis : [];
  return photos.some((p) => {
    const photo = (p ?? {}) as Record<string, unknown>;
    return photo.image_index === 1 && typeof photo.recommendation === "string" && photo.recommendation.trim() !== "";
  });
}

/**
 * Lines for the 7,90 € card, in the order of the generic card
 * (ONE_TIME_PLAN.features). Empty array: nothing reliable to personalise
 * with -- the caller then keeps the generic list.
 */
export function buildOneTimeOfferLines(result: AnalysisResult, imageCount?: number): string[] {
  const preview = buildPaywallPreview(result);
  // PhotoGrid only renders an analysed photo whose image is stored: never
  // announce more photos than the report will show.
  const raw = result as unknown as Record<string, unknown>;
  const analysed = Array.isArray(raw.photo_analysis) ? raw.photo_analysis : [];
  const photoCount = analysed.filter((p) => {
    const i = ((p ?? {}) as Record<string, unknown>).image_index;
    return typeof i === "number" && i >= 1 && (imageCount === undefined || i <= imageCount);
  }).length;
  const lines: string[] = [];
  if (preview.suggestedTitleCount > 0) {
    lines.push(plural(preview.suggestedTitleCount, "titre optimisé prêt à copier", "titres optimisés prêts à copier"));
  }
  if (preview.hasImprovedDescription) lines.push("Ta description entièrement réécrite");
  if (hasCoverAdvice(result)) lines.push("Conseils pour ta photo de couverture");
  if (photoCount > 1) {
    lines.push(`${photoCount} photos analysées${preview.hasPhotoOrder ? " avec un ordre recommandé" : ""}`);
  } else if (photoCount === 1) {
    lines.push("1 photo analysée");
  }
  const corrections = correctionCount(result);
  if (corrections > 0) {
    lines.push(plural(corrections, "correction personnalisée à appliquer", "corrections personnalisées à appliquer"));
  }
  return lines;
}
