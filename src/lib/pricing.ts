// Client-safe copy for the three offers (pricing v2, see lib/plans.ts for the
// amounts and Stripe prices). Every feature listed here must exist in the
// product: no fake urgency, no crossed-out prices, no counters.

import type { ReactNode } from "react";
import { OFFERS, formatEur, type OfferId } from "@/lib/plans";
import { proSalesOpen } from "@/lib/proOffer";

export interface PlanContent {
  /** "pro": GuestMirror Pro, a private-beta access request -- never a checkout. */
  id: OfferId | "pro";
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

// Former public card of the Conciergerie subscription (34,90 €/mois). No longer
// shown on any page since GuestMirror Pro replaced it (2026-12); kept for
// reference. Existing subscribers are untouched: their rights, renewals,
// Stripe prices, /espace and the report-page credit panel work as before.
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

// GuestMirror Pro (2026-12): the professional subscription, 34,90 €/mois
// (the existing Conciergerie price, to be renamed in Stripe), 20 analyses per
// month. Shown "Bientôt disponible" WITHOUT any way to pay until the B2B space
// is live (owner's decision 2026-12-07): no button, no checkout, and
// /api/checkout refuses the offer (CONCIERGERIE_ON_SALE = false). Only
// features of the B2B v1 (branch b2b-v1); Booking.com by manual import.
export const PRO_PLAN: PlanContent = {
  id: "pro",
  name: "GuestMirror Pro",
  description: "Optimise toutes tes annonces Airbnb et Booking depuis un seul espace.",
  priceLabel: formatEur(OFFERS.conciergerie.amountEur),
  period: "/ mois",
  keyLine: proSalesOpen() ? `${OFFERS.conciergerie.quotaPerPeriod} analyses par mois` : "Bientôt disponible",
  features: [
    "Analyses Airbnb et Booking.com (import manuel)",
    "Tableau de bord professionnel",
    "Gestion de plusieurs logements",
    "Analyses groupées de ton portefeuille",
    "Recommandations personnalisées",
    "Rapports PDF professionnels",
  ],
  badge: "Pour les professionnels",
  note: proSalesOpen() ? "Accès immédiat · Sans engagement · Résiliable à tout moment" : "Sans engagement · Résiliable à tout moment",
};

// Lifetime vs Pro (2026-12): lifetime is the individual offer (one host, their
// own listings), Pro the professional one. Same rights as before -- unlimited
// unlocks for the buyer's email, no subscription -- only the wording changed;
// keyLine kept as sold.
export const LIFETIME_PLAN: PlanContent = {
  id: "lifetime",
  name: OFFERS.lifetime.name,
  description: "Pour analyser régulièrement tes propres annonces, sans abonnement.",
  priceLabel: formatEur(OFFERS.lifetime.amountEur),
  period: "une seule fois",
  keyLine: "Analyses illimitées",
  features: ["Analyse individuelle de tes annonces", "Diagnostics et recommandations personnalisés", "Paiement unique", "Aucun abonnement"],
  note: "Paiement unique • Aucun abonnement",
};

export const PLANS: PlanContent[] = [ONE_TIME_PLAN, PRO_PLAN, LIFETIME_PLAN];
