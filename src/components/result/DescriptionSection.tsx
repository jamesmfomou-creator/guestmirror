import { AnalysisResult } from "@/lib/types";
import { BRAND_NAME } from "@/lib/brand";
import { Section } from "./Section";
import { CopyButton } from "@/components/ui/CopyButton";
import { reportPlatform } from "@/lib/platformCriteria";

/** `pro`: B2B report -- what the platform lets you change, and whether the proposal is ready to publish (lib/proQuality.ts). */
export function DescriptionSection({ result, pro = false }: { result: AnalysisResult; pro?: boolean }) {
  const { description_analysis } = result;
  const platform = reportPlatform(result.listing_platform);
  const review = pro ? result.pro_checks?.description ?? null : null;
  const ready = pro ? result.pro_checks?.descriptionReady === true : true;
  const profileText = pro && platform.id === "booking";
  return (
    <Section title={pro ? "La description" : "Ta description"}>
      {pro && platform.descriptionNote && (
        <p className="mb-4 rounded-2xl bg-background-alt px-4 py-3 text-[13.5px] text-muted" data-description-note>
          {platform.descriptionNote}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {description_analysis.issues.length > 0 && (
          <div className="card p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-2">
              Ce qui peut être amélioré
            </p>
            <ul className="mt-2 space-y-1.5">
              {description_analysis.issues.map((i) => (
                <li key={i} className="text-sm text-muted">
                  • {i}
                </li>
              ))}
            </ul>
          </div>
        )}
        {description_analysis.missing_information.length > 0 && (
          <div className="card p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-2">
              Informations manquantes
            </p>
            <ul className="mt-2 space-y-1.5">
              {description_analysis.missing_information.map((i) => (
                <li key={i} className="text-sm text-muted">
                  • {i}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="card mt-4 p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-2">
            {profileText ? "Texte proposé pour ton profil d'hôte" : pro ? "Description proposée" : `Description réécrite par ${BRAND_NAME}`}
          </p>
          <CopyButton text={description_analysis.improved_description} label={profileText ? "Copier le texte" : "Copier la nouvelle description"} />
        </div>
        {pro && review && (
          ready ? (
            <p className="mt-3 text-[13px] font-medium text-[#2c6b45]" data-description-ready>
              Aucune incohérence détectée par les contrôles automatiques. Une relecture humaine reste nécessaire avant publication : ces contrôles ne garantissent pas que tout est exact.
            </p>
          ) : (
            <div className="mt-3 rounded-xl bg-[#fbeee0] px-4 py-3 text-[13px] text-[#94531a]" data-description-review>
              <p className="font-semibold">À relire avant publication</p>
              {review.unverifiedTerms.length > 0 && (
                <p className="mt-1">
                  Ces éléments n&apos;apparaissent pas dans ton texte : {review.unverifiedTerms.map((t) => `« ${t} »`).join(", ")}. Garde-les seulement s&apos;ils sont exacts.
                </p>
              )}
              {(review.visualOnlyTerms ?? []).length > 0 && (
                <p className="mt-1" data-description-visual-only>
                  Vu seulement sur les photos, pas dans ton texte : {(review.visualOnlyTerms ?? []).map((t) => `« ${t} »`).join(", ")}. Confirme que c&apos;est bien disponible pour les voyageurs avant de publier.
                </p>
              )}
              {(review.distanceMismatches ?? []).length > 0 && (
                <p className="mt-1" data-description-distances>
                  Distances différentes de ton texte : {(review.distanceMismatches ?? []).join(" ; ")}. Reprends la distance de ton texte.
                </p>
              )}
              {review.unverifiedNumbers.length > 0 && (
                <p className="mt-1">Chiffres absents de ton texte : {review.unverifiedNumbers.join(", ")}. Vérifie-les.</p>
              )}
              {review.register !== "ok" && (
                <p className="mt-1">
                  {review.register === "mixed" ? "Le texte mélange tutoiement et vouvoiement" : "Le texte tutoie les voyageurs"} : harmonise-le (le vouvoiement est l&apos;usage sur les annonces).
                </p>
              )}
            </div>
          )
        )}
        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-foreground">
          {description_analysis.improved_description}
        </p>
      </div>
    </Section>
  );
}
