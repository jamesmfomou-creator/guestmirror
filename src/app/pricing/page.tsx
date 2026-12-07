import type { Metadata } from "next";
import { CtaTrackedButton } from "@/components/landing/CtaTrackedButton";
import { PricingTiers } from "@/components/pricing/PricingTiers";
import { ProAccessButton } from "@/components/pricing/ProAccessDialog";

export const metadata: Metadata = {
  title: "Tarif",
  description:
    "Ton annonce optimisée à 7,90 €, accès à vie à 89 € sans abonnement, ou GuestMirror Pro pour les conciergeries (bêta privée sur invitation).",
};

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 py-20 text-center">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Choisis comment tu veux améliorer ton annonce
      </h1>
      <p className="mx-auto mt-3 max-w-lg text-muted">
        Un rapport pour ton annonce, un accès à vie sans abonnement, ou GuestMirror Pro pour les
        conciergeries. Ton diagnostic commence toujours par une analyse gratuite.
      </p>

      <div className="mt-10">
        <PricingTiers
          oneTimeAction={
            <CtaTrackedButton href="/analyze" size="lg" className="btn-sheen w-full! rounded-2xl!" ctaLocation="pricing_page_one_time">
              Analyser mon annonce
            </CtaTrackedButton>
          }
          proAction={
            <ProAccessButton source="pricing_page" className="inline-flex w-full items-center justify-center rounded-2xl border border-border px-6 py-3.5 text-[15px] font-medium text-foreground transition-all hover:bg-background-alt active:scale-[0.98]">
              Demander un accès
            </ProAccessButton>
          }
          lifetimeAction={
            <CtaTrackedButton href="/analyze" size="lg" variant="outline" className="w-full! rounded-2xl! text-[15px]" ctaLocation="pricing_page_lifetime">
              Obtenir l&apos;accès à vie
            </CtaTrackedButton>
          }
        />
      </div>
    </div>
  );
}
