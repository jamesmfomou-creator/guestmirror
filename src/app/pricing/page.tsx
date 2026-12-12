import type { Metadata } from "next";
import { CtaTrackedButton } from "@/components/landing/CtaTrackedButton";
import { OfferComparison } from "@/components/pricing/OfferComparison";
import { ProComingSoon } from "@/components/pricing/ProComingSoon";

export const metadata: Metadata = {
  title: "Tarif",
  description:
    "Ton annonce optimisée à 7,90 €, accès à vie à 89 € sans abonnement, ou GuestMirror Pro à 34,90 €/mois pour les professionnels.",
};

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-[70rem] px-5 py-20 text-center">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Choisis comment transformer ton annonce
      </h1>
      <p className="mx-auto mt-3 max-w-lg text-muted">
        Une annonce optimisée, un accès à vie sans abonnement, ou GuestMirror Pro pour les
        professionnels. Tout commence par un aperçu gratuit de ton annonce transformée.
      </p>

      <div className="mt-10">
        <OfferComparison
          oneTimeAction={
            <CtaTrackedButton href="/analyze" size="lg" className="btn-sheen w-full!" ctaLocation="pricing_page_one_time">
              Transformer mon annonce
            </CtaTrackedButton>
          }
          proAction={
            <ProComingSoon source="pricing_page" />
          }
          lifetimeAction={
            <CtaTrackedButton href="/analyze" size="lg" variant="outline" className="w-full! text-[15px]" ctaLocation="pricing_page_lifetime">
              Obtenir l&apos;accès à vie
            </CtaTrackedButton>
          }
        />
      </div>
    </div>
  );
}
