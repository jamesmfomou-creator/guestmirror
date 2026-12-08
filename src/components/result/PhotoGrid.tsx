import { AnalysisResult } from "@/lib/types";
import { BRAND_NAME } from "@/lib/brand";
import { Section } from "./Section";
import { scoreColor } from "@/lib/utils";
import { reportPlatform } from "@/lib/platformCriteria";

/** `pro`: B2B report -- warns when the proposed cover is a photo the analysis doubts (lib/proQuality.ts), and says when the order stays as imported. */
export function PhotoGrid({ result, images, pro = false }: { result: AnalysisResult; images: string[]; pro?: boolean }) {
  const coverWarnings = pro ? (result.pro_checks?.warnings ?? []).filter((w) => w.target === "photo_order").map((w) => w.message) : [];
  const order = result.recommended_photo_order;
  const unchanged = pro && order.length > 0 && order.every((n, i) => n === i + 1);
  if (images.length === 0) return null;

  return (
    <Section title="Tes photos" subtitle="Chaque photo évaluée individuellement.">
      <div className="grid gap-5 sm:grid-cols-2">
        {result.photo_analysis.map((p) => {
          // Beyond the photos of this report: nothing to show. An empty slot
          // ("") is a photo the AI analysed but whose display copy could not be
          // stored (lib/photoStore.ts): its review stays, without the image.
          if (p.image_index < 1 || p.image_index > images.length) return null;
          const src = images[p.image_index - 1];
          return (
            <div key={p.image_index} className="card overflow-hidden">
              <div className="relative aspect-[4/3]">
                {src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={src} alt={`Photo ${p.image_index}`} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-background-alt text-sm text-muted">Photo non disponible</div>
                )}
                <span
                  className="absolute top-3 left-3 rounded-full px-2.5 py-1 text-xs font-semibold text-white shadow"
                  style={{ background: scoreColor(p.score) }}
                >
                  {p.score}/100
                </span>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-2">
                  Photo #{p.image_index}
                </p>
                {p.strengths.length > 0 && (
                  <p className="mt-2 text-sm text-foreground">✓ {p.strengths.join(" · ")}</p>
                )}
                {p.weaknesses.length > 0 && (
                  <p className="mt-1 text-sm text-muted">– {p.weaknesses.join(" · ")}</p>
                )}
                <p className="mt-2 text-sm text-foreground">{p.recommendation}</p>
              </div>
            </div>
          );
        })}
      </div>

      {result.recommended_photo_order.length > 0 && (
        <div className="card mt-6 p-6">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-2">
            Ordre recommandé
          </p>
          {unchanged && <p className="mt-2 text-[13px] text-muted" data-order-unchanged>Aucun changement d&apos;ordre proposé pour les photos importées.</p>}
          {coverWarnings.map((m) => (
            <p key={m} className="mt-2 rounded-xl bg-[#fbeee0] px-3 py-2 text-[13px] font-medium text-[#94531a]" data-cover-warning>
              {m}
            </p>
          ))}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {result.recommended_photo_order.map((idx, i) => (
              <span key={i} className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-hover">
                  {idx}
                </span>
                {i < result.recommended_photo_order.length - 1 && (
                  <span className="text-muted-2">→</span>
                )}
              </span>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-2">
            Il s&apos;agit d&apos;une recommandation {BRAND_NAME} visant à rendre la présentation
            plus claire et attractive — ce n&apos;est pas un ordre officiellement recommandé par{" "}
            {reportPlatform(result.listing_platform).label}.
          </p>
        </div>
      )}
    </Section>
  );
}
