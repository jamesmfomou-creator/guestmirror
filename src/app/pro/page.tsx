import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { currentIdentity } from "@/lib/access/session";
import { listGrantsByEmail } from "@/lib/access/accessStore";
import { isConciergerieGrantUsable } from "@/lib/access/entitlements";
import { EspaceLogin } from "@/components/account/EspaceLogin";
import { ProCheckoutButton } from "@/components/pro/ProCheckoutButton";
import { AnalyticsBeacon } from "@/components/AnalyticsBeacon";
import { OFFERS, formatEur } from "@/lib/plans";
import { PRO_PLAN } from "@/lib/pricing";
import { proSalesOpen } from "@/lib/proOffer";
import { b2bMode } from "@/lib/b2b/access";

// GuestMirror Pro: account (e-mail + 6-digit code, no password) then the
// 34,90 €/mois Stripe checkout (/api/pro/checkout). Subscribers go straight to
// their professional space. Closed sales: the offer is shown, nothing to buy.

export const metadata: Metadata = {
  title: "GuestMirror Pro",
  description: "GuestMirror Pro : 34,90 €/mois, 20 analyses par mois, plusieurs logements, analyses groupées, rapports PDF. Sans engagement.",
};
export const dynamic = "force-dynamic";

export default async function ProPage({ searchParams }: { searchParams: Promise<{ canceled?: string }> }) {
  const canceled = (await searchParams).canceled === "1";
  const open = proSalesOpen() && b2bMode() === "all";
  const identity = await currentIdentity();
  const loggedIn = identity !== null && identity.scopeCheckoutSessionId === null;
  if (loggedIn) {
    if (await hasUsableProGrant(identity.email)) redirect("/espace/logements");
  }

  return (
    <div className="px-4 pb-24 pt-10 sm:px-5 sm:pt-16">
      <AnalyticsBeacon event="pro_signup_viewed" props={{ logged_in: loggedIn, open }} />
      <div className="mx-auto grid max-w-5xl gap-8 md:grid-cols-[1.05fr_1fr] md:items-start">
        <section className="text-left">
          <span className="inline-flex rounded-full bg-accent-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-accent-hover">
            {PRO_PLAN.badge}
          </span>
          <h1 className="text-display mt-4 text-[2.3rem] leading-tight text-foreground sm:text-[2.9rem]">GuestMirror Pro</h1>
          <p className="mt-3 max-w-md text-[16px] leading-relaxed text-muted">{PRO_PLAN.description}</p>
          <p className="mt-6 flex items-baseline gap-2">
            <span className="text-5xl font-semibold tracking-tight text-foreground">{formatEur(OFFERS.conciergerie.amountEur)}</span>
            <span className="text-[16px] font-medium text-muted">/ mois</span>
          </p>
          <p className="mt-1 text-[15px] font-semibold text-accent-hover">{OFFERS.conciergerie.quotaPerPeriod} analyses par mois</p>
          <ul className="mt-6 space-y-3">
            {PRO_PLAN.features.map((f) => (
              <li key={f} className="flex items-start gap-3 text-[15px] text-foreground">
                <Check aria-hidden size={17} className="mt-0.5 shrink-0 text-score-high" />
                {f}
              </li>
            ))}
          </ul>
          <p className="mt-6 max-w-md text-[13px] leading-relaxed text-muted-2">
            Les analyses sont renouvelées chaque mois et ne se cumulent pas. Booking.com : import manuel du texte et des photos.
            Les rapports signalent les éléments à vérifier avant publication et ne garantissent pas de réservations.
          </p>
        </section>

        <section>
          {!open ? (
            <div className="card p-6 text-center sm:p-8">
              <p className="text-lg font-semibold text-foreground">Bientôt disponible</p>
              <p className="mt-2 text-[15px] text-muted">L&apos;abonnement GuestMirror Pro ouvre très prochainement.</p>
              <Link href="/pricing" className="mt-5 inline-flex rounded-full border border-border px-6 py-3 text-[15px] font-medium hover:bg-background-alt">
                Voir les tarifs
              </Link>
            </div>
          ) : loggedIn ? (
            <div className="card p-6 sm:p-8">
              <p className="label-mono text-muted-2">Ton compte</p>
              <p className="mt-2 break-all text-[15px] font-medium text-foreground">{identity.email}</p>
              {canceled && (
                <p className="mt-4 rounded-xl bg-score-mid/10 px-4 py-3 text-sm text-score-mid">Le paiement a été annulé. Rien n&apos;a été débité.</p>
              )}
              <dl className="mt-5 space-y-2 border-t border-border pt-5 text-[14.5px]">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">GuestMirror Pro, {OFFERS.conciergerie.quotaPerPeriod} analyses / mois</dt>
                  <dd className="font-semibold text-foreground">{formatEur(OFFERS.conciergerie.amountEur)}/mois</dd>
                </div>
                <div className="flex justify-between gap-4 text-muted">
                  <dt>TVA incluse · prélevé chaque mois</dt>
                  <dd>sans engagement</dd>
                </div>
              </dl>
              <ProCheckoutButton />
              <p className="mt-3 text-center text-[13px] font-medium text-muted">Accès immédiat · Sans engagement · Résiliable à tout moment</p>
              <p className="mt-2 text-center text-[12.5px] text-muted-2">Paiement sécurisé par Stripe. Résiliation en un clic depuis Mon espace.</p>
            </div>
          ) : (
            <EspaceLogin
              purpose="pro_signup"
              title="Crée ton compte GuestMirror Pro"
              intro="Indique ton adresse e-mail professionnelle : tu reçois un code à 6 chiffres, pas de mot de passe à créer. Tu passes ensuite au paiement."
              footer="Déjà client ? Utilise la même adresse : tu retrouves ton espace."
            />
          )}
        </section>
      </div>
    </div>
  );
}

async function hasUsableProGrant(email: string): Promise<boolean> {
  const grants = await listGrantsByEmail(email);
  const now = Date.now();
  return grants.some((g) => isConciergerieGrantUsable(g, now));
}
