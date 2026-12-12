import { ShieldCheck } from "lucide-react";
import { getVisitorAnalysesCount } from "@/lib/store";
import { proofPreviewCount } from "@/lib/landingExperience";

// "Déjà plus de N analyses réalisées", right under the hero form. A real
// count (getVisitorAnalysesCount: test addresses excluded), floored to the
// hundred, so "plus de" is always literally true. Nothing below 100: no
// figure rather than a thin one. Revalidated with the page (see page.tsx).
// Staging only: the TEST database holds a few dozen analyses, so the line never shows there.
// HERO_PROOF_PREVIEW_COUNT lets the staging preview show the layout with production's figure; it is
// ignored unless STAGING_SHOW_ACCESS_CODES=1 (a staging-only flag, never set in production).
// plain: text only, no pill (transform_v1 hero, under the CTA).
export async function HeroAnalysesProof({ className = "", plain = false }: { className?: string; plain?: boolean }) {
  const count = proofPreviewCount() ?? (await getVisitorAnalysesCount());
  if (count === null || count < 100) return null;
  const shown = Math.floor(count / 100) * 100;
  return (
    <p
      className={`inline-flex items-center justify-center gap-2 ${
        plain
          ? "text-[clamp(12.5px,3.6vw,14px)] font-semibold text-foreground sm:text-[14.5px]"
          : "rounded-full border border-border bg-card/80 px-4 py-2 text-[14px] font-semibold text-foreground backdrop-blur"
      } ${className}`}
    >
      <ShieldCheck aria-hidden size={17} strokeWidth={2.2} className="shrink-0 text-score-high" />
      Déjà plus de {shown.toLocaleString("fr-FR")} analyses réalisées
    </p>
  );
}
