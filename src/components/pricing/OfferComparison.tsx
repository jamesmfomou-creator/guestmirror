import type { ReactNode } from "react";
import { Check, X } from "lucide-react";
import { OFFERS, formatEur } from "@/lib/plans";
import { proSalesOpen } from "@/lib/proOffer";
import { cn } from "@/lib/utils";

// Marketing pricing zone (landing + /pricing), GuestMirror 3.0, 2026-12-13.
// Presentation only: prices come from lib/plans.ts, rights are unchanged. The
// result-page paywall keeps its own cards (components/pricing/PricingCards.tsx).
//
// Every line was checked against the code (owner's audit request):
//  - 7,90 € and Accès à vie: the B2C journey reads Airbnb listings only (link
//    or screenshots). The 3.0 transformation page, the photo studio and its
//    downloads (one by one or ZIP, api/photo-studio) open with an unlocked
//    report (is_unlocked) or the lifetime right (access.unlimited).
//  - Accès à vie: every report of the buyer's email unlocked, no quota (only
//    the anti-abuse limits of lib/analyzeRateLimit.ts). No Pro space: the B2B
//    dashboard and PDF export need the Pro subscription (lib/b2b/rights.ts).
//  - Pro: 20 analyses per paid month; Airbnb by link, Booking.com and Abritel
//    by manual import (lib/platforms.ts); dashboard, grouped analyses, PDF
//    export; the 3.0 transformation and photo studio on Airbnb listings only
//    (app/result/[id]/page.tsx), the classic report on Booking.com / Abritel.
// Photos are delivered at their stored size (1280 px max): never sold as "HD".

type Feature = { text: string; included: boolean };

interface Offer {
  key: "one_time" | "pro" | "lifetime";
  badge?: string;
  name: string;
  subtitle: string;
  price: string;
  period?: string;
  keyLine: string;
  features: Feature[];
  action: ReactNode;
  note: string;
  featured?: boolean;
}

const yes = (text: string): Feature => ({ text, included: true });
const no = (text: string): Feature => ({ text, included: false });

// The individual deliverables, in the same order on both B2C cards so the common lines line up.
const INDIVIDUAL = [
  "Photos retouchées par le studio GuestMirror",
  "Photos à télécharger, une à une ou en ZIP",
  "Titres optimisés prêts à copier",
  "Description entièrement réécrite",
  "Ordre recommandé des photos",
  "Recommandations personnalisées",
];

export function OfferComparison({
  oneTimeAction,
  proAction,
  lifetimeAction,
  className,
}: {
  oneTimeAction: ReactNode;
  proAction: ReactNode;
  lifetimeAction: ReactNode;
  className?: string;
}) {
  const open = proSalesOpen();
  const offers: Offer[] = [
    {
      key: "one_time",
      badge: "Pour les hôtes",
      name: "Ton annonce optimisée",
      subtitle: "Transforme ton annonce pour la rendre plus attractive auprès des voyageurs.",
      price: formatEur(OFFERS.one_time.amountEur),
      keyLine: "1 annonce Airbnb à optimiser",
      features: [
        ...INDIVIDUAL.map(yes),
        no("Transformations illimitées"),
        no("Tableau de bord professionnel"),
        no("Gestion centralisée des logements"),
        no("Analyses groupées du portefeuille"),
        no("Rapports PDF professionnels"),
      ],
      action: oneTimeAction,
      note: "Paiement unique · Sans abonnement",
      featured: true,
    },
    {
      key: "pro",
      badge: "Pour les professionnels",
      name: "GuestMirror Pro",
      subtitle: "Optimise et centralise tes annonces Airbnb et Booking depuis un seul espace.",
      price: formatEur(OFFERS.conciergerie.amountEur),
      period: "/mois",
      keyLine: open ? `${OFFERS.conciergerie.quotaPerPeriod} analyses par mois` : "Bientôt disponible",
      features: [
        yes("Airbnb par lien, Booking.com et Abritel par import manuel"),
        yes("Tableau de bord professionnel"),
        yes("Gestion centralisée de plusieurs logements"),
        yes("Analyses groupées du portefeuille"),
        yes("Titres et descriptions optimisés"),
        yes("Studio photo et ZIP pour les annonces Airbnb"),
        yes("Recommandations personnalisées"),
        yes("Rapports PDF professionnels"),
      ],
      action: proAction,
      note: open ? "Accès immédiat · Sans engagement · Résiliable à tout moment" : "Sans engagement · Résiliable à tout moment",
    },
    {
      key: "lifetime",
      badge: "Pour les hôtes réguliers",
      name: "Accès à vie",
      subtitle: "Optimise régulièrement tes annonces sans jamais payer d'abonnement.",
      price: formatEur(OFFERS.lifetime.amountEur),
      period: "une seule fois",
      keyLine: "Analyses individuelles illimitées",
      features: [
        // Same order as the 7,90 € card: the common lines line up, and "illimitées" faces its crossed-out line.
        ...INDIVIDUAL.map((t) => yes(t === "Description entièrement réécrite" ? "Descriptions entièrement réécrites" : t)),
        yes("Transformations illimitées de tes annonces Airbnb"),
        yes("Toutes tes annonces retrouvées dans Mon espace"),
      ],
      action: lifetimeAction,
      note: "Paiement unique · Aucun abonnement",
    },
  ];

  return (
    // Desktop: one subgrid row per part (header, price, features, button), so prices, lists and buttons line up
    // across the three cards whatever the text lengths. Phones: stacked cards.
    <div className={cn("mx-auto grid max-w-[68rem] grid-cols-1 gap-4 text-left md:grid-cols-3 md:gap-5", className)}>
      {offers.map((o) => (
        <section
          key={o.key}
          id={o.key === "pro" ? "pro" : o.key === "lifetime" ? "acces-a-vie" : undefined}
          aria-label={o.name}
          className={cn(
            "relative flex scroll-mt-28 flex-col rounded-[22px] border bg-card p-6 md:row-span-4 md:grid md:grid-rows-subgrid md:gap-0 lg:p-7",
            o.featured ? "border-2 border-accent shadow-[0_24px_50px_-28px_rgba(217,103,63,0.5)]" : "border-border shadow-[0_24px_50px_-44px_rgba(21,18,14,0.45)]"
          )}
        >
          <div>
            {o.badge && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-3 py-1 text-[11.5px] font-semibold",
                  o.featured ? "bg-accent text-accent-foreground" : "bg-foreground/[0.06] text-foreground"
                )}
              >
                {o.badge}
              </span>
            )}
            <h3 className="mt-3.5 text-[1.3rem] font-semibold tracking-tight text-foreground">{o.name}</h3>
            <p className="mt-1.5 text-[14px] leading-snug text-muted">{o.subtitle}</p>
          </div>

          <div className="mt-5 border-b border-border pb-5">
            <p className="flex flex-wrap items-baseline gap-x-1.5 font-semibold tracking-tight text-foreground">
              <span className="text-[2.6rem] leading-none">{o.price}</span>
              {o.period && <span className="text-[15px] font-medium text-muted">{o.period}</span>}
            </p>
            <p className={cn("mt-2.5 text-[14px] font-semibold", o.featured ? "text-accent-hover" : "text-foreground")}>{o.keyLine}</p>
          </div>

          <ul className="mt-5 space-y-2.5" aria-label={`Ce que comprend ${o.name}`}>
            {o.features.map((f) => (
              <li key={f.text} className="flex items-start gap-2.5 text-[14px] leading-snug">
                {f.included ? (
                  <span className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-score-high/15">
                    <Check aria-hidden size={12} strokeWidth={3} className="text-score-high" />
                  </span>
                ) : (
                  <span className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-foreground/[0.05]">
                    <X aria-hidden size={11} strokeWidth={3} className="text-muted-2" />
                  </span>
                )}
                <span className={f.included ? "text-foreground" : "text-muted-2 line-through decoration-muted-2/60"}>
                  {f.included ? null : <span className="sr-only">Non inclus : </span>}
                  {f.text}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-7 flex flex-col justify-start">
            {o.action}
            <p className="mt-2.5 text-balance text-center text-xs text-muted-2">{o.note}</p>
          </div>
        </section>
      ))}
    </div>
  );
}
