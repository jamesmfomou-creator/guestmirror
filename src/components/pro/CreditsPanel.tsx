"use client";

import Link from "next/link";
import type { PlanView } from "@/lib/b2b/portfolio";
import { PARIS } from "./labels";

// Credits of the Conciergerie offer, as the dashboard shows them: what can
// still be launched, the month's quota, pack analyses, what running analyses
// hold. Figures come from the server (lib/b2b/portfolio.ts); the database
// enforces the spending (reserve_b2b_credit).

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

export function CreditsPanel({ plan }: { plan: PlanView }) {
  const usedThisMonth = Math.max(0, plan.quota - plan.monthly);
  const pct = plan.quota > 0 ? Math.round((usedThisMonth / plan.quota) * 100) : 100;
  const renewal = plan.periodEnd
    ? new Date(plan.periodEnd).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: PARIS })
    : null;

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="credits" data-credits-panel>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="credits" className="text-[13px] font-semibold uppercase tracking-wide text-muted-2">
            Analyses disponibles
          </h2>
          <p className="mt-1 text-[2rem] font-semibold leading-none tracking-tight text-foreground">
            {plan.startable}
            <span className="ml-2 text-[15px] font-medium text-muted">{plural(plan.startable, "analyse à lancer", "analyses à lancer")}</span>
          </p>
        </div>
        {renewal && plan.blockedReason !== "period_ended" && (
          <p className="text-[13.5px] text-muted">Renouvellement le {renewal}</p>
        )}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-background-alt px-4 py-3">
          <p className="text-[12.5px] font-medium text-muted-2">Ce mois-ci</p>
          <p className="mt-0.5 text-[15px] font-semibold text-foreground">
            {usedThisMonth}/{plan.quota} {plural(usedThisMonth, "utilisée", "utilisées")}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Analyses du mois utilisées">
            <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="rounded-2xl bg-background-alt px-4 py-3">
          <p className="text-[12.5px] font-medium text-muted-2">Analyses supplémentaires</p>
          <p className="mt-0.5 text-[15px] font-semibold text-foreground">{plan.extra}</p>
          <p className="mt-1 text-[12px] text-muted-2">Utilisées après le quota du mois, sans date limite.</p>
        </div>
        <div className="rounded-2xl bg-background-alt px-4 py-3">
          <p className="text-[12.5px] font-medium text-muted-2">En cours ou en attente</p>
          <p className="mt-0.5 text-[15px] font-semibold text-foreground">{plan.pending}</p>
          <p className="mt-1 text-[12px] text-muted-2">Une analyse n&apos;est décomptée que si son rapport est produit.</p>
        </div>
      </div>

      {plan.blockedReason === "payment_failed" && (
        <p className="mt-4 rounded-2xl bg-score-low/10 px-4 py-3 text-[13.5px] text-score-low">
          Le dernier paiement de ton offre n&apos;a pas abouti : régularise-le depuis <Link href="/espace" className="font-semibold underline underline-offset-4">Mon espace</Link> pour retrouver tes analyses du mois.
        </p>
      )}
      {plan.blockedReason === "period_ended" && (
        <p className="mt-4 rounded-2xl bg-score-mid/10 px-4 py-3 text-[13.5px] text-score-mid">
          Ton abonnement Conciergerie n&apos;est plus actif{plan.extra > 0 ? " : seules tes analyses supplémentaires restent utilisables" : ""}.
        </p>
      )}
      {plan.blockedReason === "quota_exhausted" && plan.extra === 0 && (
        <p className="mt-4 rounded-2xl bg-background-alt px-4 py-3 text-[13.5px] text-muted">
          Tu as utilisé toutes les analyses du mois{renewal ? ` : elles reviennent le ${renewal}` : ""}.
        </p>
      )}
    </section>
  );
}
