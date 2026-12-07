import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { OFFERS, formatEur } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { proSalesOpen } from "@/lib/proOffer";

// /pricing (owner's hierarchy, 2026-12-07): three cards, the 7,90 € offer
// emphasised (B2C conversion first), GuestMirror Pro visible but quiet (private
// beta), lifetime for regular hosts. Short lines only, each one true of the
// offer (see lib/pricing.ts for the detailed wording used elsewhere).

interface Tier {
  key: "one_time" | "pro" | "lifetime";
  audience: string;
  name: string;
  price: string;
  sub: string;
  features: string[];
  action: ReactNode;
  note?: ReactNode;
  featured?: boolean;
}

export function PricingTiers({
  oneTimeAction,
  proAction,
  lifetimeAction,
}: {
  oneTimeAction: ReactNode;
  proAction: ReactNode;
  lifetimeAction: ReactNode;
}) {
  const tiers: Tier[] = [
    {
      key: "one_time",
      audience: "Pour les hôtes",
      name: "Ton annonce optimisée",
      price: formatEur(OFFERS.one_time.amountEur),
      sub: "Paiement unique",
      features: ["Titres optimisés", "Description réécrite", "Conseils photos", "Plan d'action"],
      action: oneTimeAction,
      note: `Diagnostic gratuit, puis ${formatEur(OFFERS.one_time.amountEur).replace(" ", "\u00a0")} pour débloquer ton plan`,
      featured: true,
    },
    {
      key: "pro",
      audience: "Pour les professionnels",
      name: "GuestMirror Pro",
      price: formatEur(OFFERS.conciergerie.amountEur),
      sub: proSalesOpen() ? `par mois · ${OFFERS.conciergerie.quotaPerPeriod} analyses` : "par mois · Bientôt disponible",
      features: ["Airbnb et Booking.com (import manuel)", "Plusieurs logements", "Analyses groupées", "Rapports PDF professionnels"],
      action: proAction,
      note: proSalesOpen() ? "Accès immédiat · Sans engagement · Résiliable à tout moment" : "Sans engagement · Résiliable à tout moment",
    },
    {
      key: "lifetime",
      audience: "Pour les hôtes réguliers",
      name: "Accès à vie",
      price: formatEur(OFFERS.lifetime.amountEur),
      sub: "Paiement unique",
      features: ["Analyses illimitées", "Recommandations", "Sans abonnement"],
      action: lifetimeAction,
      note: "Aucun renouvellement automatique",
    },
  ];

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 rounded-[28px] bg-background-alt/70 p-3 sm:p-4 md:grid-cols-3">
      {tiers.map((t) => (
        <div
          key={t.key}
          id={t.key === "pro" ? "pro" : t.key === "lifetime" ? "acces-a-vie" : undefined}
          className={cn(
            "flex scroll-mt-28 flex-col rounded-[22px] border bg-card p-6 text-center",
            t.featured ? "border-2! border-accent! shadow-[0_24px_50px_-28px_rgba(217,103,63,0.5)]" : "border-border"
          )}
        >
          <p className={cn("text-[15px]", t.featured ? "font-medium text-accent-hover" : "text-muted")}>{t.audience}</p>
          <h2 className="mt-3 text-xl font-semibold tracking-tight text-foreground">{t.name}</h2>
          <p className={cn("mt-4 font-semibold tracking-tight text-foreground", "text-5xl")}>
            {t.price}
          </p>
          <p className="mt-2 text-[15px] text-muted">{t.sub}</p>
          <hr className="my-5 border-border" />
          <ul className="space-y-3 text-left">
            {t.features.map((f) => (
              <li key={f} className="flex items-center gap-2.5 text-[15px] text-foreground">
                <Check aria-hidden size={17} className={cn("shrink-0", t.featured ? "text-accent-hover" : "text-score-high")} />
                {f}
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-7">
            {t.action}
            {t.note && <p className="mt-2.5 text-balance text-xs text-muted-2">{t.note}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
