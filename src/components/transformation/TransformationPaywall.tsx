"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Loader2, ShieldCheck } from "lucide-react";
import { track } from "@/lib/analytics";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";
import { OFFERS, formatEur } from "@/lib/plans";
import { useStudioCounts } from "@/lib/transformationStore";

// Test paywall of the transformation page (presentation "transformation_v1").
// Same offers, same prices, same /api/checkout as the production paywall --
// only the wording sells the result: "ton annonce optimisée". The lines come
// from the server (real counts of this report, lib/transformation.ts), never
// from report content. The production paywall (Paywall.tsx / v2_plan) is not
// touched and not rendered on this page.

type Plan = "one_time" | "lifetime";
// v2 (2026-12-11, staging): "Ton annonce optimisée est prête." / "Récupérer mon annonce".
const PRESENTATION = "transformation_v2";
const CLICKED = { one_time: "one_time_offer_clicked", lifetime: "lifetime_offer_clicked" } as const;
const STARTED = { one_time: "one_time_checkout_started", lifetime: "lifetime_checkout_started" } as const;

/**
 * One purchase flow for every button of the page (same offers, same /api/checkout, same events). `from` says which
 * button: "paywall" (the block below) or "after_preview" (the strip under the listing).
 */
function useCheckout(analysisId: string, inputMethod: string | undefined, from: string) {
  const [loading, setLoading] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function buy(plan: Plan) {
    const amount = OFFERS[plan].amountEur;
    track("paywall_cta_clicked", { analysisId, plan, price: amount, presentation: PRESENTATION, input_method: inputMethod, from });
    track("unlock_clicked", { analysisId, plan, price: amount });
    track(CLICKED[plan], { analysisId, price: amount });
    setLoading(plan);
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysisId, offer: plan }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.code === "verify_first") document.getElementById("verify-access")?.scrollIntoView({ behavior: "smooth", block: "center" });
        throw new Error(json.error || "Le paiement n'a pas pu être initié.");
      }
      track("checkout_started", { analysisId, plan, price: amount, currency: "EUR", presentation: PRESENTATION, input_method: inputMethod, from });
      track(STARTED[plan], { analysisId, price: amount, currency: "EUR", presentation: PRESENTATION });
      window.location.href = json.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Une erreur est survenue.");
      setLoading(null);
    }
  }
  return { loading, error, buy };
}

/** The first purchase button, right under the listing preview (locked report). Same purchase as the paywall. */
export function TransformationUnlockStrip({ analysisId, summary, inputMethod }: { analysisId: string; summary: string; inputMethod?: string }) {
  const { loading, error, buy } = useCheckout(analysisId, inputMethod, "after_preview");
  const price = formatEur(OFFERS.one_time.amountEur);
  return (
    <div className="mx-auto mt-6 max-w-3xl rounded-[22px] border border-accent/30 bg-card px-5 py-5 shadow-[0_20px_50px_-40px_rgba(217,103,63,0.7)] sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="font-display text-[19px] font-semibold tracking-tight text-foreground">Ton annonce optimisée est prête.</p>
          <p className="mt-0.5 text-[14px] leading-snug text-muted">{summary}</p>
        </div>
        <div className="shrink-0 sm:text-center">
          <button
            type="button"
            onClick={() => buy("one_time")}
            disabled={loading !== null}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-accent px-6 py-3.5 text-[15.5px] font-semibold text-white shadow-[0_14px_30px_-12px_rgba(217,103,63,0.9)] transition-colors hover:bg-accent-hover disabled:opacity-70"
          >
            {loading && <Loader2 size={16} className="animate-spin" />}
            <span>
              Récupérer mon annonce <span className="whitespace-nowrap">— {price}</span>
            </span>
          </button>
          <p className="mt-2 text-center text-[12.5px] text-muted">Paiement unique · Sans abonnement · Paiement sécurisé</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-score-low/10 px-4 py-2.5 text-[14px] text-score-low">
          {error}
        </p>
      )}
    </div>
  );
}

export function TransformationPaywall({
  analysisId,
  lines,
  canceled,
  inputMethod,
}: {
  analysisId: string;
  /** What THIS report unlocks, built server side from counts. */
  lines: string[];
  canceled: boolean;
  inputMethod?: string;
}) {
  const { loading, error, buy } = useCheckout(analysisId, inputMethod, "paywall");
  const price = formatEur(OFFERS.one_time.amountEur);
  // The photo line says what the studio really retouched once it is measured (never more than exist).
  const studio = useStudioCounts();
  const shown = lines.map((l) =>
    studio && /^Tes? \d* ?photos? retouchée/.test(l) && studio.retouched < studio.total
      ? studio.retouched > 0
        ? `Tes ${studio.total} photos à télécharger, dont ${studio.retouched} retouchée${studio.retouched > 1 ? "s" : ""} (jusqu'à 1 280 px)`
        : `Tes ${studio.total} photos à télécharger, dans le nouvel ordre`
      : l
  );

  useEffect(() => {
    track("paywall_mounted", { analysisId, input_method: inputMethod, presentation: PRESENTATION });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);
  const ref = useInViewOnce<HTMLDivElement>(() => {
    track("paywall_viewed", { analysisId, input_method: inputMethod, presentation: PRESENTATION });
    track("pricing_viewed", { analysisId });
    track("offers_viewed", { analysisId, presentation: PRESENTATION, one_time_features: "report_counts" });
  }, 0.2);

  return (
    <section ref={ref} id="tx-unlock" className="mx-auto mt-6 max-w-3xl scroll-mt-24" aria-labelledby="tx-unlock-title">
      <div className="overflow-hidden rounded-[28px] bg-foreground text-white shadow-[0_40px_90px_-50px_rgba(28,26,23,0.8)]">
        <div className="p-6 sm:p-10">
          <h2 id="tx-unlock-title" className="font-display text-[28px] font-semibold leading-[1.1] tracking-tight sm:text-[36px]">
            Récupère ta nouvelle annonce, prête à publier.
          </h2>
          <p className="mt-2 text-[15.5px] leading-snug text-white/70">
            Récupère tous les éléments pour rendre ton annonce plus attractive, sans repartir de zéro.
          </p>
          <ul className="mt-6 space-y-3">
            {shown.map((l) => (
              <li key={l} className="flex items-start gap-3 text-[15.5px] leading-snug text-white/90">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent">
                  <Check size={12} strokeWidth={3} />
                </span>
                {l}
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => buy("one_time")}
            disabled={loading !== null}
            className="mt-8 flex w-full items-center justify-center gap-2 rounded-full bg-accent px-6 py-4 text-[16.5px] font-semibold text-white shadow-[0_14px_30px_-12px_rgba(217,103,63,0.9)] transition-colors hover:bg-accent-hover disabled:opacity-70 sm:w-auto"
          >
            {loading === "one_time" && <Loader2 size={17} className="animate-spin" />}
            <span>
              Récupérer mon annonce <span className="whitespace-nowrap">— {price}</span>
            </span>
          </button>
          <p className="mt-3 flex items-center gap-1.5 text-[13px] text-white/60">
            <ShieldCheck size={14} /> Paiement unique · Sans abonnement · Paiement sécurisé par Stripe
          </p>
          <p className="mt-1 text-[13px] text-white/50">Accès en quelques secondes après le paiement. C&apos;est toi qui publies les changements sur Airbnb.</p>
          {canceled && <p className="mt-4 rounded-xl bg-white/10 px-4 py-3 text-[14px] text-white/85">Le paiement a été annulé. Tu peux réessayer quand tu veux.</p>}
          {error && (
            <p role="alert" className="mt-4 rounded-xl bg-score-low/25 px-4 py-3 text-[14px] text-white">
              {error}
            </p>
          )}
        </div>
        <div className="grid gap-px border-t border-white/10 bg-white/10 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => buy("lifetime")}
            disabled={loading !== null}
            className="flex items-center justify-between gap-3 bg-foreground px-6 py-5 text-left hover:bg-white/5 sm:px-10"
          >
            <span>
              <span className="block text-[14px] font-semibold text-white/85">Accès à vie — {formatEur(OFFERS.lifetime.amountEur)}</span>
              <span className="block text-[13px] text-white/60">Toutes tes annonces, analyses illimitées</span>
            </span>
            {loading === "lifetime" && <Loader2 size={16} className="animate-spin" />}
          </button>
          <Link href="/pro" className="flex items-center justify-between gap-3 bg-foreground px-6 py-5 hover:bg-white/5 sm:px-10">
            <span>
              <span className="block text-[14px] font-semibold text-white/85">Conciergerie ? GuestMirror Pro</span>
              <span className="block text-[13px] text-white/60">{formatEur(OFFERS.conciergerie.amountEur)}/mois · 20 analyses par mois</span>
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}
