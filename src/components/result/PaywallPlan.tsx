"use client";

import type { ReactNode } from "react";
import { Check, Lock, ShieldCheck } from "lucide-react";
import { track } from "@/lib/analytics";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";
import { severityEmoji, severityLabel } from "@/lib/utils";
import type { PaywallPlan as PaywallPlanData } from "@/lib/paywallPlan";
import { OFFERS, formatEur } from "@/lib/plans";
import { LIFETIME_PLAN, ONE_TIME_PLAN } from "@/lib/pricing";
import { ProAccessButton } from "@/components/pricing/ProAccessDialog";

/**
 * Paywall "v2_plan" (lib/paywallExperiment.ts): the post-analysis paywall,
 * shown at once under the free diagnostic (no "Débloquer" click first).
 * Revision of the v2 head (PaywallPreviewV2): same boundary, same data kind.
 *
 * Hierarchy (owner's brief, 2026-12):
 *   1. personalised reminder of what the diagnostic found (real counts);
 *   2. the 7,90 € offer, visually dominant;
 *   3. what it unlocks for THIS listing;
 *   4. the purchase button;
 *   5. reassurance;
 *   6. lifetime and GuestMirror Pro as secondary options, with their price and
 *      conditions visible (never hidden), never competing with the main CTA.
 *
 * Client component: `plan` is built server side by lib/paywallPlan.ts (counts,
 * fixed sentences, weakness names) -- never pass the analysis result here.
 */
export function PaywallPlan({
  analysisId,
  plan,
  emailsReportLink,
  loadingPlan,
  onBuy,
  notice,
}: {
  analysisId: string;
  plan: PaywallPlanData;
  emailsReportLink: boolean;
  loadingPlan: "one_time" | "lifetime" | null;
  onBuy: (offer: "one_time" | "lifetime") => void;
  /** Canceled checkout / checkout error, shown right under the purchase button. */
  notice?: ReactNode;
}) {
  const price = formatEur(OFFERS.one_time.amountEur);
  const lines = plan.unlockLines.length > 0 ? plan.unlockLines : ONE_TIME_PLAN.features;
  const busy = loadingPlan !== null;

  const headRef = useInViewOnce<HTMLDivElement>(() => {
    // Same "locked preview seen" step as every other presentation.
    track("locked_preview_viewed", {
      analysisId,
      weakness_count: plan.weaknessCount,
      high_severity_count: plan.highSeverityCount,
      presentation: "v2_plan",
      score_band: plan.scoreBand,
    });
  }, 0.2);
  // The three offers' denominator: here the main offer card itself.
  const offerRef = useInViewOnce<HTMLDivElement>(() => {
    track("offers_viewed", {
      analysisId,
      presentation: "v2_plan",
      one_time_features: plan.unlockLines.length > 0 ? "report_counts" : "generic",
    });
  }, 0.25);

  return (
    <div className="mx-auto max-w-xl">
      <div
        ref={offerRef}
        className="card relative overflow-hidden border-2! border-accent! p-6 shadow-[0_24px_60px_-28px_rgba(217,103,63,0.45)] sm:p-8"
      >
        {/* 1. What the diagnostic found -- real counts only. */}
        <div ref={headRef}>
          <p className="text-[13px] font-semibold uppercase tracking-wide text-accent-hover">{plan.kicker}</p>
          {plan.findings && <p className="mt-1.5 text-[15px] font-medium leading-snug text-foreground">{plan.findings}</p>}
          {plan.weaknesses.length > 0 && (
            <ul className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-background/60">
              {plan.weaknesses.map((w) => (
                <li key={w.title} className="flex items-start gap-2.5 px-3.5 py-2.5 text-[14px] text-foreground">
                  <span aria-hidden="true">{severityEmoji(w.severity)}</span>
                  <span className="min-w-0 flex-1">
                    {w.title}
                    <span className="sr-only"> — {severityLabel(w.severity)}, correction dans le rapport complet</span>
                  </span>
                  <Lock aria-hidden size={13} className="mt-1 shrink-0 text-muted-2" />
                </li>
              ))}
              {plan.moreWeaknesses > 0 && (
                <li className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-muted-2">
                  <Lock aria-hidden size={12} className="shrink-0" />
                  {plan.moreWeaknesses === 1 ? "+ 1 autre point" : `+ ${plan.moreWeaknesses} autres points`}
                </li>
              )}
            </ul>
          )}
        </div>

        {/* 2. The 7,90 € offer. */}
        <h2 className="text-display mt-7 text-balance text-[1.75rem] leading-tight text-foreground sm:text-[2rem]">
          Débloque ton plan d&apos;optimisation complet
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          Découvre exactement ce que tu dois modifier pour donner davantage envie aux voyageurs de réserver.
        </p>
        <p className="mt-5 flex items-baseline gap-2">
          <span className="text-4xl font-semibold tracking-tight text-foreground">{price}</span>
          <span className="text-[15px] font-medium text-muted">une seule fois</span>
        </p>

        {/* 3. What it unlocks for this listing. */}
        <ul className="mt-5 space-y-2.5">
          {lines.map((line) => {
            const count = /^(\d+) (.+)$/.exec(line);
            return (
              <li key={line} className="flex items-start gap-3 text-[15px] text-foreground">
                <Check aria-hidden size={17} className="mt-0.5 shrink-0 text-score-high" />
                <span>
                  {count ? (
                    <>
                      <strong className="font-semibold">{count[1]}</strong> {count[2]}
                    </>
                  ) : (
                    line
                  )}
                </span>
              </li>
            );
          })}
        </ul>

        {/* 4. The purchase. */}
        <button
          type="button"
          onClick={() => onBuy("one_time")}
          disabled={busy}
          className="btn-sheen mt-7 inline-flex w-full items-center justify-center whitespace-normal rounded-full bg-accent px-6 py-4 text-base font-semibold text-accent-foreground shadow-[0_14px_28px_-12px_rgba(217,103,63,0.7)] transition-all hover:bg-accent-hover active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60 sm:text-[17px]"
        >
          {loadingPlan === "one_time" ? "Redirection…" : `Débloquer mon plan complet — ${price}`}
        </button>

        {notice}

        {/* 5. Reassurance. */}
        <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[13px] font-medium text-muted">
          <ShieldCheck aria-hidden size={15} className="shrink-0 text-score-high" />
          Paiement sécurisé · Accès immédiat · Sans abonnement
        </p>
        <p className="mt-2 text-center text-[12.5px] leading-relaxed text-muted-2">
          Paiement unique par Stripe. Ton rapport complet s&apos;affiche sur cette page juste après le paiement
          {emailsReportLink ? " ; tu reçois aussi son lien par e-mail." : "."}
        </p>
      </div>

      {/* 6. Secondary options: visible with their price and conditions, quieter. */}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card/60 p-4 text-left">
          <p className="text-[13.5px] text-muted">Tu souhaites analyser régulièrement tes annonces&nbsp;?</p>
          <p className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold text-foreground">{LIFETIME_PLAN.name}</span>
            <span className="whitespace-nowrap text-[15px] font-semibold text-foreground">
              {LIFETIME_PLAN.priceLabel}
              <span className="text-[12.5px] font-normal text-muted"> {LIFETIME_PLAN.period}</span>
            </span>
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-2">
            {LIFETIME_PLAN.keyLine} · {LIFETIME_PLAN.features.join(" · ")}
          </p>
          <button
            type="button"
            onClick={() => onBuy("lifetime")}
            disabled={busy}
            className="mt-3 inline-flex w-full items-center justify-center rounded-full border border-border px-4 py-2.5 text-[14px] font-medium text-foreground transition-colors hover:bg-background-alt disabled:opacity-50"
          >
            {/* Starts the 89 € checkout: the label says so (no "Découvrir"). */}
            {loadingPlan === "lifetime" ? "Redirection…" : `Obtenir l'accès à vie — ${LIFETIME_PLAN.priceLabel}`}
          </button>
        </div>
        <div className="rounded-2xl border border-border bg-card/60 p-4 text-left">
          <p className="text-[13.5px] text-muted">Tu gères plusieurs logements&nbsp;?</p>
          <p className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold text-foreground">GuestMirror Pro</span>
            <span className="whitespace-nowrap rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent-hover">
              Bêta privée
            </span>
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-2">
            Pour les conciergeries : plusieurs logements, Airbnb et Booking.com, rapports PDF. Sur invitation, sans paiement.
          </p>
          <ProAccessButton
            source="paywall"
            analysisId={analysisId}
            className="mt-3 inline-flex w-full items-center justify-center rounded-full border border-border px-4 py-2.5 text-[14px] font-medium text-foreground transition-colors hover:bg-background-alt"
          >
            Découvrir GuestMirror Pro
          </ProAccessButton>
        </div>
      </div>
    </div>
  );
}
