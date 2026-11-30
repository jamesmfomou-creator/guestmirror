// Client-safe copy for the three offers (pricing v2, see lib/plans.ts for the
// amounts and Stripe prices). Every feature listed here must exist in the
// product: no fake urgency, no crossed-out prices, no counters.

import type { ReactNode } from "react";
import { OFFERS, formatEur, type OfferId } from "@/lib/plans";

export interface PlanContent {
  id: OfferId;
  name: string;
  description: string;
  priceLabel: string;
  period?: string;
  /** One line shown right under the price, e.g. "20 analyses par mois". */
  keyLine?: string;
  features: string[];
  badge?: string;
  note: ReactNode;
}

// Offer card one_time_v2 (lib/resultVersion.ts OFFER_CARD_VERSION): sells the
// optimised listing (what the paid report lets the host change), not the
// diagnostic the free result already shows. Each line maps to a paid section:
// TitleSection (titles + copy buttons), DescriptionSection (rewritten
// description + copy), CoverPhotoImpact ("Comment l'améliorer"), PhotoGrid
// ("Ordre recommandé"), StrengthsWeaknesses / FullPriorities / ActionPlan.
// On the paywall these lines are replaced by the report's real counts
// (lib/offerCard.ts). The Stripe product keeps its name (OFFERS.one_time).
export const ONE_TIME_PLAN: PlanContent = {
  id: "one_time",
  name: "Ton annonce optimisée",
  description: "Rends ton annonce plus attractive sans forcément baisser tes prix.",
  priceLabel: formatEur(OFFERS.one_time.amountEur),
  keyLine: "1 annonce à optimiser",
  features: [
    "Titres optimisés prêts à copier",
    "Description entièrement réécrite",
    "Conseils pour ta photo de couverture",
    "Ordre recommandé de tes photos",
    "Corrections personnalisées étape par étape",
  ],
  note: "Paiement unique · Sans abonnement",
};

export const CONCIERGERIE_PLAN: PlanContent = {
  id: "conciergerie",
  name: OFFERS.conciergerie.name,
  description: "Pour optimiser plusieurs annonces chaque mois.",
  priceLabel: formatEur(OFFERS.conciergerie.amountEur),
  period: "/ mois",
  keyLine: `${OFFERS.conciergerie.quotaPerPeriod} analyses par mois`,
  features: [
    "Diagnostics complets",
    "Recommandations personnalisées",
    "Plusieurs annonces Airbnb",
    "Accès à tes rapports déjà débloqués",
  ],
  badge: "Pour les professionnels",
  note: "Renouvelées chaque mois, non cumulables • Résiliable à tout moment",
};

export const LIFETIME_PLAN: PlanContent = {
  id: "lifetime",
  name: OFFERS.lifetime.name,
  description: "Analyse tes annonces sans abonnement.",
  priceLabel: formatEur(OFFERS.lifetime.amountEur),
  period: "une seule fois",
  keyLine: "Analyses illimitées",
  features: ["Accès à vie", "Diagnostics détaillés illimités", "Recommandations personnalisées", "Aucun renouvellement automatique"],
  note: "Paiement unique • Aucun abonnement",
};

export const PLANS: PlanContent[] = [ONE_TIME_PLAN, CONCIERGERIE_PLAN, LIFETIME_PLAN];
