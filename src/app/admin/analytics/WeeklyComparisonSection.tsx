import { Fragment } from "react";
import type { Ratio, WeekStats, WeeklyComparison } from "@/lib/admin/weeklyComparison";
import { proSalesOpenedAt } from "@/lib/proOffer";
import { PAYWALL_PLAN_EXPERIMENT } from "@/lib/experimentFreeze";
import { V3_LAUNCHED_AT } from "@/lib/productVersion";

const paris = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });

const eur = (n: number | null) => (n === null ? "—" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 3 }));
const pct = (r: Ratio) => (r.rate === null ? "—" : `${(r.rate * 100).toFixed(1).replace(".", ",")} %`);

type Row =
  | { group?: string; label: string; hint: string; kind: "n"; get: (w: WeekStats) => number; target?: string }
  | { group?: string; label: string; hint: string; kind: "eur"; get: (w: WeekStats) => number | null; target?: string }
  | { group?: string; label: string; hint: string; kind: "ratio"; get: (w: WeekStats) => Ratio; target?: string };

const ROWS: Row[] = [
  { group: "Indicateurs prioritaires", label: "Revenu / utilisateur ayant vu son résultat", hint: "métrique principale · nouveaux paiements ÷ visiteurs uniques free_result_viewed", kind: "eur", get: (w) => w.revenuePerResultViewer },
  { label: "Résultat vu → paiement", hint: "visiteurs du résultat ayant payé ÷ visiteurs du résultat", kind: "ratio", get: (w) => w.paymentPerResultViewer, target: "repère 5 %" },
  { label: "Paywall vu → clic sur une offre", hint: "7,90 € ou accès à vie · cohorte des paywalls vus", kind: "ratio", get: (w) => w.offerClickPerPaywallViewer, target: "repère 10-15 %" },
  { label: "Paywall vu → paiement", hint: "cohorte des paywalls vus", kind: "ratio", get: (w) => w.paymentPerPaywallViewer, target: "repère 8 %" },
  { label: "Clic offre → checkout", hint: "cohorte des cliqueurs", kind: "ratio", get: (w) => w.checkoutPerOfferClicker },
  { label: "Checkout → paiement", hint: "analyses passées au checkout puis payées", kind: "ratio", get: (w) => w.paymentPerCheckout },
  { label: "Paiement / visiteur de la landing", hint: "cohorte landing_view", kind: "ratio", get: (w) => w.paymentPerLandingVisitor },
  { label: "Revenu / visiteur de la landing", hint: "nouveaux paiements ÷ visiteurs uniques de la landing", kind: "eur", get: (w) => w.revenuePerLandingVisitor },

  { group: "Acquisition (visiteurs uniques)", label: "Visiteurs de la landing", hint: "landing_view", kind: "n", get: (w) => w.landingVisitors },
  { label: "Clics sur les CTA", hint: "cta_test_clicked", kind: "n", get: (w) => w.ctaClickers },
  { label: "Annonces soumises", hint: "listing_input_submitted", kind: "n", get: (w) => w.listingSubmitters },
  { label: "E-mails soumis", hint: "email_submitted", kind: "n", get: (w) => w.emailSubmitters },
  { label: "Analyses démarrées", hint: "visiteurs (analysis_started)", kind: "n", get: (w) => w.analysesStarted },
  { label: "Analyses terminées", hint: "une par analyse (analysis_completed)", kind: "n", get: (w) => w.analysesCompleted },

  { group: "Conversion", label: "Ont vu leur résultat", hint: "free_result_viewed", kind: "n", get: (w) => w.resultViewers },
  { label: "Ont vu le paywall", hint: "paywall_viewed — sens différent selon la période, voir la note", kind: "n", get: (w) => w.paywallViewers },
  { label: "Clics CTA principal 7,90 €", hint: "paywall_cta_clicked plan=one_time", kind: "n", get: (w) => w.mainCtaClickers },
  { label: "Clics accès à vie", hint: "paywall_cta_clicked plan=lifetime", kind: "n", get: (w) => w.lifetimeClickers },
  { label: "Checkouts 7,90 €", hint: "visiteurs (checkout_started)", kind: "n", get: (w) => w.checkoutsByOffer.one_time },
  { label: "Checkouts accès à vie", hint: "visiteurs (checkout_started)", kind: "n", get: (w) => w.checkoutsByOffer.lifetime },
  { label: "Paiements 7,90 € confirmés", hint: "webhook Stripe", kind: "n", get: (w) => w.paymentsByOffer.one_time },
  { label: "Paiements accès à vie confirmés", hint: "webhook Stripe", kind: "n", get: (w) => w.paymentsByOffer.lifetime },
  { label: "CA 7,90 €", hint: "", kind: "eur", get: (w) => w.revenueByOffer.one_time },
  { label: "CA accès à vie", hint: "", kind: "eur", get: (w) => w.revenueByOffer.lifetime },
  { label: "CA B2C (7,90 € + accès à vie)", hint: "nouveaux achats, hors Pro et renouvellements", kind: "eur", get: (w) => w.revenue },
  { group: "B2B — GuestMirror Pro", label: "Nouveaux abonnements GuestMirror Pro", hint: "34,90 €/mois, souscrits depuis /pro (hors expérimentation B2C)", kind: "n", get: (w) => w.paymentsByOffer.conciergerie },
  { label: "CA 1ers paiements GuestMirror Pro", hint: "renouvellements comptés plus bas", kind: "eur", get: (w) => w.revenueByOffer.conciergerie },
  { label: "Renouvellements d'abonnement", hint: "hors funnel : anciens abonnés Plus / Conciergerie", kind: "n", get: (w) => w.renewals.count },
  { label: "CA renouvellements", hint: "", kind: "eur", get: (w) => w.renewals.revenue },

  { group: "GuestMirror 3.0 — usage (visiteurs uniques)", label: "Transformations affichées", hint: "transformation_viewed (page résultat transformation)", kind: "n", get: (w) => w.transformationViewers },
  { label: "Révélation vue jusqu'au bout", hint: "transformation_reveal_completed", kind: "n", get: (w) => w.transformationRevealCompleters },
  { label: "Onglet Annonce actuelle / optimisée utilisé", hint: "transformation_side_toggled", kind: "n", get: (w) => w.sideTogglers },
  { label: "Studio photo consulté", hint: "photo_studio_viewed", kind: "n", get: (w) => w.studioViewers },
  { label: "Comparateur du studio manipulé", hint: "photo_studio_slider_used", kind: "n", get: (w) => w.studioSliderUsers },
  { label: "Contenus copiés (titre, description)", hint: "transformation_copy_clicked", kind: "n", get: (w) => w.contentCopiers },
];

function windowStatus(w: WeekStats): string {
  if (!w.started) return "pas encore démarrée";
  if (w.key === "experiment") return `${w.hoursCovered} h sur 168 h prévues · arrêtée avant échéance`;
  if (w.key === "v3") return `${w.hoursCovered} h depuis le lancement`;
  return w.hoursCovered < 168 ? `en cours : ${w.hoursCovered} h / 168 h` : "7 jours complets";
}

export function WeeklyComparisonSection({ data }: { data: WeeklyComparison }) {
  return (
    <section id="paywall-plan" className="admin-sub scroll-mt-40">
      <h3 className="admin-h3">Paywall plan et GuestMirror 3.0 — comparaison par période</h3>
      <p className="admin-note">
        <b>Paywall plan (v2_plan)</b> : expérimentation séquentielle à 100 % commencée le {paris(PAYWALL_PLAN_EXPERIMENT.startsAt)}, prévue
        jusqu&apos;au {paris(PAYWALL_PLAN_EXPERIMENT.plannedEndsAt)}, <b>arrêtée avant échéance le {paris(PAYWALL_PLAN_EXPERIMENT.endedAt)}</b>{" "}
        par le lancement de GuestMirror 3.0. Volume faible : résultats non concluants statistiquement.{" "}
        <b>GuestMirror 3.0</b> (product_version guestmirror_v3) : mesuré depuis le {paris(V3_LAUNCHED_AT)} (heure de Paris), jamais
        mélangé aux périodes précédentes. Ce n&apos;est pas un test A/B : les périodes diffèrent aussi par le trafic et la saison.
        Événements internes (?gm_internal=1) et adresses de test exclus. MRR et abonnés actifs : section Abonnés (Stripe).
      </p>
      <p className="mt-2 text-xs text-muted">
        <b>GuestMirror Pro</b> :{" "}
        {proSalesOpenedAt()
          ? `vente ouverte le ${new Date(proSalesOpenedAt()!).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" })} (heure de Paris), pendant l'expérimentation. Les événements portent pro_sales=open à partir de là ; les indicateurs B2C ci-dessous excluent les abonnements Pro.`
          : "vente non ouverte."}
      </p>
      <p className="mt-2 rounded-lg border border-score-mid/30 bg-score-mid/[0.06] px-3 py-2 text-xs leading-relaxed text-muted">
        <b>Petit échantillon.</b> Avec quelques ventes par semaine, un écart d&apos;une ou deux ventes change les taux du simple au
        double : ce sont des observations, pas des résultats significatifs. Les repères (10-15 %, 5 %, 8 %) sont des objectifs
        commerciaux, pas des seuils statistiques. <b>« Paywall vu » n&apos;a pas le même sens</b> : avant, les offres
        s&apos;ouvraient après un clic sur « Débloquer mon plan d&apos;amélioration » ; avec v2_plan, le paywall est affiché
        directement. Comparer d&apos;abord le revenu et le taux d&apos;achat par utilisateur ayant vu son résultat. Les taux sont
        calculés sur une même cohorte (jamais au-delà de 100 %) ; un paiement d&apos;un visiteur ayant vu son résultat avant la
        période figure dans les totaux, pas dans les taux. Renouvellements d&apos;abonnement : comptés à part.
      </p>
      <div className="admin-table-wrap mt-3">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="admin-thead">
              <th className="px-4 py-2.5 font-medium">Indicateur</th>
              {data.weeks.map((w) => (
                <th key={w.key} className="px-4 py-2.5 font-medium">
                  {w.label}
                  <span className="block text-[11px] font-normal text-muted-2">
                    {windowStatus(w)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <Fragment key={row.label}>
                {row.group && (
                  <tr className="bg-background-alt/50">
                    <td colSpan={1 + data.weeks.length} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-2">
                      {row.group}
                    </td>
                  </tr>
                )}
                <tr className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5">
                    <p className="font-medium">
                      {row.label}
                      {row.target && <span className="ml-2 text-[11px] font-normal text-muted-2">({row.target})</span>}
                    </p>
                    {row.hint && <p className="text-xs text-muted-2">{row.hint}</p>}
                  </td>
                  {data.weeks.map((w) =>
                    !w.started ? (
                      <td key={w.key} className="px-4 py-2.5 text-muted-2">—</td>
                    ) : row.kind === "ratio" ? (
                      <td key={w.key} className="px-4 py-2.5 tabular-nums">
                        <span className="font-medium">{pct(row.get(w))}</span>
                        <span className="ml-1.5 text-xs text-muted-2">
                          ({row.get(w).num} / {row.get(w).den})
                        </span>
                      </td>
                    ) : (
                      <td key={w.key} className="px-4 py-2.5 tabular-nums">
                        {row.kind === "eur" ? eur(row.get(w)) : row.get(w)}
                      </td>
                    )
                  )}
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted-2">
        Contrôle de la période d&apos;expérimentation — événements client par paywall_variant :{" "}
        {data.weeks[2]?.started
          ? Object.entries(data.weeks[2].variants)
              .map(([k, v]) => `${k} ${v}`)
              .join(" · ") || "aucun"
          : "—"}
        . Paiements Stripe : source de vérité, webhook signé, dédoublonnés.
      </p>
    </section>
  );
}
