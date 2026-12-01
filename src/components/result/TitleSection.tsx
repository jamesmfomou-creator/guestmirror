import { AnalysisResult } from "@/lib/types";
import { BRAND_NAME } from "@/lib/brand";
import { Section } from "./Section";
import { CopyButton } from "@/components/ui/CopyButton";
import { sanitizeTitles, titleCharCount } from "@/lib/titles";
import { reportPlatform } from "@/lib/platformCriteria";
import { filterProTitles } from "@/lib/proQuality";

const RULE_LABEL = { official: "Règle officielle", platform_guidance: "Recommandation de la plateforme", editorial: "Conseil GuestMirror" } as const;

/** `pro`: B2B report -- titles out of bounds are dropped, never cut; the platform rule and how to change the title are shown. */
export function TitleSection({ result, pro = false }: { result: AnalysisResult; pro?: boolean }) {
  const { title_analysis } = result;
  // Re-sanitized here too (not just at generation time in lib/ai.ts): a
  // no-op for new analyses (already clean when stored), but guarantees an
  // analysis stored before this limit existed still never renders a
  // title over AIRBNB_TITLE_MAX_LENGTH.
  // Platform of a B2B report (absent = Airbnb, every B2C report: 50 characters).
  const platform = reportPlatform(result.listing_platform);
  const suggestedTitles = pro
    ? filterProTitles(title_analysis.suggested_titles, platform.id, title_analysis.current_title).titles
    : sanitizeTitles(title_analysis.suggested_titles, platform.titleMaxLength);
  const isBookingName = platform.id === "booking";
  return (
    <Section title={isBookingName ? "Nom de l'établissement" : "Ton titre"}>
      <div className="card p-6">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-2">{isBookingName ? "Nom actuel" : "Ton titre actuel"}</p>
        <p className="mt-2 text-lg font-medium">&ldquo;{title_analysis.current_title}&rdquo;</p>
        <p className="mt-1 text-sm text-muted">Score : {result.scores.title}/100</p>

        {title_analysis.issues.length > 0 && (
          <div className="mt-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-2">Pourquoi</p>
            <ul className="mt-2 space-y-1.5">
              {title_analysis.issues.map((issue) => (
                <li key={issue} className="text-sm text-muted">
                  • {issue}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="mt-5">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-2">
          Propositions {BRAND_NAME}
        </p>
        {pro && (
          <p className="mt-2 text-[13px] text-muted" data-title-rule>
            <span className="font-semibold text-foreground">{RULE_LABEL[platform.titleRule.kind]} · </span>
            {platform.titleRule.text}
          </p>
        )}
        {pro && suggestedTitles.length === 0 && (
          <p className="mt-3 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted" data-no-title>
            Aucune proposition ne respectait la limite de {platform.label} : pars des pistes ci-dessus pour écrire ton titre, en {platform.titleMinLength > 1 ? `${platform.titleMinLength} à ` : ""}
            {platform.titleMaxLength} caractères au plus.
          </p>
        )}
        <div className="mt-3 space-y-3">
          {suggestedTitles.map((t) => {
            const review = pro ? result.pro_checks?.titleReviews?.find((r) => r.title === t) : undefined;
            return (
            <div key={t} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <div>
                <span className="text-sm text-foreground">{t}</span>
                <p className="mt-1 text-xs text-muted-2">
                  {titleCharCount(t)} / {platform.titleMaxLength} caractères
                </p>
                {pro && result.pro_checks?.fallbackTitles?.includes(t) && (
                  <p className="mt-1 text-xs text-muted" data-title-fallback>
                    Composé par GuestMirror à partir de ton titre et de ta description uniquement.
                  </p>
                )}
                {review && (
                  <p className="mt-1 text-xs font-medium text-[#94531a]" data-title-review>
                    À vérifier : {[...review.terms.map((x) => `« ${x} »`), ...review.numbers.map((x) => `« ${x} »`)].join(", ")} n&apos;apparaît pas dans ton texte.
                  </p>
                )}
              </div>
              <CopyButton text={t} />
            </div>
            );
          })}
        </div>
        {pro && platform.titleNote && <p className="mt-3 text-[13px] text-muted">{platform.titleNote}</p>}
        <p className="mt-3 text-xs text-muted-2">
          Ces propositions sont des suggestions {BRAND_NAME}, pas une garantie de meilleure
          performance.
        </p>
      </div>
    </Section>
  );
}
