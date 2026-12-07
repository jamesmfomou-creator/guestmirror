"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { PlanView } from "@/lib/b2b/portfolio";
import { PARIS } from "./labels";

// Credits of the Conciergerie offer: what can still be launched, the month's
// quota, pack analyses, what running analyses hold. Figures come from the
// server (lib/b2b/portfolio.ts); the database enforces the spending
// (reserve_b2b_credit). On phones: one compact line, details on demand.

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

export function CreditsPanel({ plan }: { plan: PlanView }) {
  const [open, setOpen] = useState(false);
  const usedThisMonth = Math.max(0, plan.quota - plan.monthly);
  const pct = plan.quota > 0 ? Math.round((usedThisMonth / plan.quota) * 100) : 100;
  const renewal = plan.periodEnd ? new Date(plan.periodEnd).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: PARIS }) : null;

  return (
    <section className="card p-4 sm:p-6" aria-labelledby="credits" data-credits-panel>
      <div className="flex items-center justify-between gap-3 sm:items-end">
        <div className="min-w-0">
          <h2 id="credits" className="text-[12px] font-semibold uppercase tracking-wide text-muted sm:text-[13px]">
            Analyses disponibles
          </h2>
          <p className="mt-1 flex items-baseline gap-2 leading-none">
            <span className="text-[1.6rem] font-semibold tracking-tight text-foreground tabular-nums sm:text-[2rem]">{plan.startable}</span>
            <span className="text-[14px] font-medium text-muted sm:text-[15px]">{plural(plan.startable, "analyse à lancer", "analyses à lancer")}</span>
          </p>
          {/* Phone summary line (the three tiles below are folded). */}
          <p className="mt-1.5 text-[12.5px] text-muted sm:hidden" data-credits-summary>
            {usedThisMonth}/{plan.quota} ce mois-ci{plan.extra ? ` · +${plan.extra} suppl.` : ""}
            {plan.pending ? ` · ${plan.pending} en cours` : ""}
          </p>
        </div>
        {renewal && plan.blockedReason !== "period_ended" && <p className="hidden text-[13.5px] text-muted sm:block">Renouvellement le {renewal}</p>}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="credits-details"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-3 py-1.5 text-[13px] font-medium text-foreground sm:hidden"
        >
          Détails <ChevronDown size={14} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>

      <div id="credits-details" className={`mt-4 gap-3 sm:grid sm:grid-cols-3 ${open ? "grid" : "hidden"}`}>
        <div className="rounded-2xl bg-background-alt px-4 py-3">
          <p className="text-[12.5px] font-medium text-muted">Ce mois-ci</p>
          <p className="mt-0.5 text-[15px] font-semibold text-foreground">
            {usedThisMonth}/{plan.quota} {plural(usedThisMonth, "utilisée", "utilisées")}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Analyses du mois utilisées">
            <div className="h-full rounded-full bg-[#b8522d]" style={{ width: `${pct}%` }} />
          </div>
          {renewal && plan.blockedReason !== "period_ended" && <p className="mt-1.5 text-[12px] text-muted sm:hidden">Renouvellement le {renewal}</p>}
        </div>
        <div className="rounded-2xl bg-background-alt px-4 py-3">
          <p className="text-[12.5px] font-medium text-muted">Analyses supplémentaires</p>
          <p className="mt-0.5 text-[15px] font-semibold text-foreground">{plan.extra}</p>
          <p className="mt-1 text-[12px] text-muted">Utilisées après le quota du mois, sans date limite.</p>
        </div>
        <div className="rounded-2xl bg-background-alt px-4 py-3">
          <p className="text-[12.5px] font-medium text-muted">En cours ou en attente</p>
          <p className="mt-0.5 text-[15px] font-semibold text-foreground">{plan.pending}</p>
          <p className="mt-1 text-[12px] text-muted">Une analyse n&apos;est décomptée que si son rapport est produit.</p>
        </div>
      </div>

      {plan.blockedReason === "payment_failed" && (
        <p className="mt-4 rounded-2xl bg-[#f8e6e6] px-4 py-3 text-[13.5px] text-[#a83a3a]">
          Le dernier paiement de ton offre n&apos;a pas abouti : régularise-le depuis{" "}
          <Link href="/espace" className="font-semibold underline underline-offset-4">
            Mon espace
          </Link>{" "}
          pour retrouver tes analyses du mois.
        </p>
      )}
      {plan.blockedReason === "period_ended" && (
        <p className="mt-4 rounded-2xl bg-[#fbeee0] px-4 py-3 text-[13.5px] text-[#94531a]">
          Ton abonnement GuestMirror Pro n&apos;est plus actif{plan.extra > 0 ? " : seules tes analyses supplémentaires restent utilisables" : ""}.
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
