import { ReactNode } from "react";
import { LIFETIME_PLAN, ONE_TIME_PLAN, PRO_PLAN } from "@/lib/pricing";
import type { OfferId } from "@/lib/plans";
import { PricingCard } from "./PricingCard";

/**
 * The three offers (pricing v2), shared by the landing page, /pricing and the
 * paywall. Mobile-first: stacked, then side by side from the md breakpoint.
 * `highlight` is the visually emphasised card: the middle one on marketing
 * pages, the single analysis on the paywall (one listing, one report).
 * Since 2026-12 the middle card is GuestMirror Pro (34,90 €/mois,
 * "Bientôt disponible", nothing to pay yet) instead of the Conciergerie card.
 */
export function PricingCards({
  oneTimeAction,
  proAction,
  lifetimeAction,
  highlight = "pro",
  showConciergeBanner,
  lifetimePromo,
  oneTimeFeatures,
  oneTimeNote,
}: {
  oneTimeAction: ReactNode;
  /** GuestMirror Pro's action: ProComingSoon until the offer opens -- never a checkout here. */
  proAction: ReactNode;
  lifetimeAction: ReactNode;
  highlight?: OfferId | "pro";
  showConciergeBanner?: boolean;
  /** Marketing campaign treatment of "Accès à vie" (components/promo). */
  lifetimePromo?: { badge: string; content: ReactNode };
  /** Paywall: the report's real deliverables (lib/offerCard.ts), counts only. */
  oneTimeFeatures?: string[];
  /** Replaces the 7,90 € card's line under its button. */
  oneTimeNote?: ReactNode;
}) {
  const oneTimePlan = {
    ...ONE_TIME_PLAN,
    ...(oneTimeFeatures && oneTimeFeatures.length > 0 ? { features: oneTimeFeatures } : {}),
    ...(oneTimeNote ? { note: oneTimeNote } : {}),
  };
  return (
    <div>
      {showConciergeBanner && (
        <p className="mx-auto mb-5 max-w-md rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent-hover">
          Tu gères plusieurs logements ? GuestMirror Pro, conçu pour les conciergeries, arrive bientôt.
        </p>
      )}
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-5 md:grid-cols-3">
        <PricingCard plan={oneTimePlan} highlighted={highlight === "one_time"} action={oneTimeAction} />
        <div id="pro" className="scroll-mt-28 md:h-full">
          <PricingCard plan={PRO_PLAN} highlighted={highlight === "pro"} action={proAction} />
        </div>
        <div id="acces-a-vie" className="scroll-mt-28 md:h-full">
          <PricingCard
            plan={lifetimePromo ? { ...LIFETIME_PLAN, badge: lifetimePromo.badge } : LIFETIME_PLAN}
            highlighted={highlight === "lifetime"}
            featured={Boolean(lifetimePromo)}
            promo={lifetimePromo?.content}
            action={lifetimeAction}
          />
        </div>
      </div>
    </div>
  );
}
