"use client";

import Link from "next/link";
import type { BatchRun } from "@/lib/b2b/types";
import { ITEM_STATUS, reasonLabel } from "./labels";

const DOT: Record<string, string> = {
  queued: "bg-muted-2/50",
  running: "bg-accent animate-pulse",
  completed: "bg-score-high",
  locked: "bg-score-mid",
  failed: "bg-score-low",
  skipped: "bg-muted-2",
  canceled: "bg-muted-2/50",
};

export function BatchPanel({
  batch,
  names,
  platformLabels,
  running,
  onResume,
  onCancel,
}: {
  batch: BatchRun;
  names: Record<string, string>;
  platformLabels: Record<string, string>;
  running: boolean;
  onResume: () => void;
  onCancel: () => void;
}) {
  const done = batch.items.filter((i) => !["queued", "running"].includes(i.status)).length;
  const pending = batch.items.some((i) => i.status === "queued" || i.status === "running");
  const pct = Math.round((done / Math.max(1, batch.items.length)) * 100);
  const date = new Date(batch.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <section className="card mt-5 p-5 sm:p-6" aria-labelledby={`batch-${batch.id}`} data-batch={batch.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`batch-${batch.id}`} className="text-lg font-semibold tracking-tight text-foreground">
          Analyse groupée du {date}
        </h2>
        <p className="text-[13.5px] font-medium text-muted" aria-live="polite">
          {done}/{batch.items.length} terminée{done > 1 ? "s" : ""}
        </p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-background-alt" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      {pending && (
        <p className="mt-3 text-[13px] text-muted">
          {running
            ? "Analyse en cours, environ 1 à 2 minutes par logement. Garde cet onglet ouvert : les analyses s'arrêtent si tu le fermes et reprennent quand tu reviens."
            : "Cette analyse groupée est en pause (onglet fermé)."}
        </p>
      )}
      <ul className="mt-3 divide-y divide-border">
        {batch.items.map((i) => {
          const reason = i.status === "completed" ? null : reasonLabel(i.errorCode, platformLabels[i.propertyId]);
          return (
            <li key={i.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-batch-item={i.status}>
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[14.5px] font-medium text-foreground">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[i.status]}`} />
                  <span className="truncate">{names[i.propertyId] ?? "Logement retiré"}</span>
                </p>
                <p className="ml-4 text-[12.5px] text-muted-2">
                  {ITEM_STATUS[i.status]}
                  {i.creditSource === "pack" ? " · analyse supplémentaire utilisée" : ""}
                  {reason ? ` · ${reason}` : ""}
                </p>
              </div>
              {i.analysisId && (
                <Link href={`/result/${i.analysisId}`} className="ml-4 shrink-0 text-[13.5px] font-semibold text-accent-hover underline-offset-4 hover:underline sm:ml-0">
                  {i.status === "completed" ? "Voir le rapport" : "Voir le diagnostic"}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {pending && (
        <div className="mt-4 flex flex-wrap gap-3">
          {!running && (
            <button type="button" onClick={onResume} className="rounded-full bg-foreground px-4 py-2 text-[14px] font-semibold text-background">
              Reprendre
            </button>
          )}
          <button type="button" onClick={onCancel} className="rounded-full border border-border px-4 py-2 text-[14px] font-medium text-foreground hover:border-score-low hover:text-score-low">
            Annuler les analyses en attente
          </button>
        </div>
      )}
    </section>
  );
}
