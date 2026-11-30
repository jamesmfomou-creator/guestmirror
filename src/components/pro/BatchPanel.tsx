"use client";

import Link from "next/link";
import type { BatchItem, BatchRun } from "@/lib/b2b/types";
import { ITEM_STATUS, formatDateTime, reasonLabel } from "./labels";

// Progress of one grouped analysis. Analyses run on the server: the page may
// be closed at any time; this panel only reflects the stored state.

const DOT: Record<string, string> = {
  queued: "bg-muted-2/50",
  running: "bg-accent animate-pulse",
  completed: "bg-score-high",
  locked: "bg-score-mid",
  failed: "bg-score-low",
  skipped: "bg-muted-2",
  canceled: "bg-muted-2/50",
};

/** Status line of an item: a delayed retry reads differently from a first wait. */
function statusLine(i: BatchItem): string {
  if (i.status === "queued" && i.errorCode) return "Nouvelle tentative dans quelques minutes";
  return ITEM_STATUS[i.status];
}

export function BatchPanel({
  batch,
  names,
  platformLabels,
  onCancel,
}: {
  batch: BatchRun;
  names: Record<string, string>;
  platformLabels: Record<string, string>;
  onCancel: () => void;
}) {
  const done = batch.items.filter((i) => !["queued", "running"].includes(i.status)).length;
  const pending = batch.items.some((i) => i.status === "queued" || i.status === "running");
  const hasQueued = batch.items.some((i) => i.status === "queued");
  const pct = Math.round((done / Math.max(1, batch.items.length)) * 100);
  const date = formatDateTime(batch.createdAt);
  const left = batch.items.length - done;
  // 2 analyses at a time per account, about 1 to 2 minutes each.
  const minutes = Math.max(1, Math.ceil(left / 2) * 2);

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
        <div className="mt-4 rounded-2xl bg-accent-soft px-4 py-3" data-background-notice>
          <p className="text-[14.5px] font-semibold text-foreground">
            Tes annonces sont en cours d&apos;analyse. Tu peux quitter cette page, tes résultats seront disponibles dans ton espace dès qu&apos;ils seront prêts.
          </p>
          <p className="mt-1 text-[13px] text-muted">
            Encore environ {minutes} min pour {left} logement{left > 1 ? "s" : ""}. Les rapports apparaissent ici et dans « Mes logements » au fur et à mesure.
          </p>
        </div>
      )}
      <ul className="mt-3 divide-y divide-border">
        {batch.items.map((i) => {
          const reason = i.status === "completed" || i.status === "queued" ? null : reasonLabel(i.errorCode, platformLabels[i.propertyId]);
          return (
            <li key={i.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-batch-item={i.status}>
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[14.5px] font-medium text-foreground">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[i.status]}`} />
                  <span className="truncate">{names[i.propertyId] ?? "Logement retiré"}</span>
                </p>
                <p className="ml-4 text-[12.5px] text-muted">
                  {statusLine(i)}
                  {i.creditSource === "pack" ? " · analyse supplémentaire utilisée" : ""}
                  {reason ? ` · ${reason}` : ""}
                </p>
              </div>
              {i.analysisId && (
                <Link href={`/result/${i.analysisId}?from=logements`} className="ml-4 shrink-0 text-[13.5px] font-semibold text-[#a94e2b] underline-offset-4 hover:underline sm:ml-0">
                  {i.status === "completed" ? "Voir le rapport" : "Voir le diagnostic"}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {hasQueued && (
        <div className="mt-4">
          <button type="button" onClick={onCancel} className="rounded-full border border-border px-4 py-2 text-[14px] font-medium text-foreground hover:border-[#a83a3a] hover:text-[#a83a3a]">
            Annuler les analyses en attente
          </button>
        </div>
      )}
    </section>
  );
}
