"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { PortfolioView, PropertyView } from "@/lib/b2b/portfolio";
import type { BatchRun } from "@/lib/b2b/types";
import { track } from "@/lib/analytics";
import { proFetch, ProApiError } from "./api";
import { AddPropertyPanel } from "./AddPropertyPanel";
import { PropertyRow } from "./PropertyRow";
import { BatchPanel } from "./BatchPanel";
import { PARIS, reasonLabel } from "./labels";

// Professional dashboard (B2B v1). The grouped analysis runs from this tab:
// up to `limits.maxConcurrency` workers each ask the server to process ONE
// property (POST /api/pro/batches/:id/next) until the queue is empty. The
// server decides everything that costs money (claim, credits, idempotency);
// this loop only paces the calls and shows progress.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function planSummary(plan: PortfolioView["plan"]): { title: string; detail: string } {
  if (plan.kind === "unlimited") {
    return {
      title: "Analyses illimitées",
      detail: `Jusqu'à ${plan.dailyCap} analyses groupées par jour · ${plan.startable} encore possibles aujourd'hui.`,
    };
  }
  const end = plan.periodEnd ? new Date(plan.periodEnd).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: PARIS }) : null;
  return {
    title: `${plan.startable} analyse${plan.startable > 1 ? "s" : ""} disponible${plan.startable > 1 ? "s" : ""}`,
    detail: `${plan.monthly}/${plan.quota} ce mois-ci${plan.extra ? ` + ${plan.extra} supplémentaire${plan.extra > 1 ? "s" : ""}` : ""}${end ? ` · renouvellement le ${end}` : ""}. 1 logement analysé = 1 analyse.`,
  };
}

export function PortfolioDashboard({ initial }: { initial: PortfolioView }) {
  const [data, setData] = useState(initial);
  const [adding, setAdding] = useState(initial.properties.length === 0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [runningBatch, setRunningBatch] = useState<string | null>(null);
  // The batch started or resumed in this visit stays on screen once finished
  // (its results and report links), until the next one.
  const [focusBatchId, setFocusBatchId] = useState<string | null>(null);
  const stopRef = useRef(false);

  const names = useMemo(() => Object.fromEntries(data.properties.map((p) => [p.id, p.name])), [data.properties]);
  const platformLabels = useMemo(() => Object.fromEntries(data.properties.map((p) => [p.id, p.platformLabel])), [data.properties]);
  const readyIds = data.properties.filter((p) => p.readiness === "ready").map((p) => p.id);

  useEffect(() => {
    track("b2b_dashboard_viewed", { properties: initial.properties.length, plan: initial.plan.kind, startable: initial.plan.startable });
    return () => {
      stopRef.current = true;
    };
  }, [initial]);

  const refresh = useCallback(async () => {
    try {
      setData(await proFetch<PortfolioView>("/api/pro/portfolio"));
    } catch {
      /* keep the current view */
    }
  }, []);

  const upsertBatch = (b: BatchRun) =>
    setData((d) => ({ ...d, batches: [b, ...d.batches.filter((x) => x.id !== b.id)].sort((x, y) => y.createdAt.localeCompare(x.createdAt)) }));

  const runBatch = useCallback(
    async (batch: BatchRun) => {
      setRunningBatch(batch.id);
      setFocusBatchId(batch.id);
      stopRef.current = false;
      const workers = Math.max(1, Math.min(data.limits.maxConcurrency, batch.items.filter((i) => i.status === "queued").length));
      let finished = false;
      const worker = async (n: number) => {
        await sleep(n * 1500); // stagger: never two claims at the same instant
        while (!finished && !stopRef.current) {
          try {
            const res = await proFetch<{ step: { done: boolean }; batch: BatchRun | null }>(`/api/pro/batches/${batch.id}/next`, { method: "POST" });
            if (res.batch) upsertBatch(res.batch);
            if (res.step.done) finished = true;
          } catch (err) {
            if (err instanceof ProApiError && err.status === 429) {
              await sleep(Number(err.body.retryAfterMs) || 5000);
              continue;
            }
            if (err instanceof ProApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
              setNotice(err.message);
              finished = true;
              break;
            }
            await sleep(4000); // network hiccup: try again, the server never double-charges
          }
        }
      };
      await Promise.all(Array.from({ length: workers }, (_, n) => worker(n)));
      setRunningBatch(null);
      if (!stopRef.current) {
        track("b2b_batch_finished", { batch_id: batch.id });
        await refresh();
      }
    },
    [data.limits.maxConcurrency, refresh]
  );

  // A batch left unfinished (tab closed): offer to resume, never auto-start.
  const pendingBatch = data.batches.find((b) => b.items.some((i) => i.status === "queued" || i.status === "running"));
  const shownBatch = pendingBatch ?? data.batches.find((b) => b.id === focusBatchId);

  async function startSelection() {
    const ids = [...selected];
    if (!ids.length) return;
    const n = Math.min(ids.length, data.plan.startable);
    const cost = data.plan.kind === "conciergerie" ? ` Cela utilisera jusqu'à ${n} analyse${n > 1 ? "s" : ""} de ton offre.` : "";
    if (!window.confirm(`Analyser ${ids.length} logement${ids.length > 1 ? "s" : ""} ?${cost}`)) return;
    setNotice(null);
    try {
      const res = await proFetch<{ batch: BatchRun; notQueued: { propertyId: string; reason: string }[] }>("/api/pro/batches", {
        method: "POST",
        body: { propertyIds: ids },
      });
      if (res.notQueued.length) {
        const reasons = res.notQueued.map((x) => `${names[x.propertyId] ?? "Logement"} : ${reasonLabel(x.reason, platformLabels[x.propertyId])}`);
        setNotice(`${res.notQueued.length} logement${res.notQueued.length > 1 ? "s" : ""} non ajouté${res.notQueued.length > 1 ? "s" : ""}. ${reasons.join(" ")}`);
      }
      setSelected(new Set());
      upsertBatch(res.batch);
      track("b2b_batch_started", { batch_id: res.batch.id, queued: res.batch.total, not_queued: res.notQueued.length });
      void runBatch(res.batch);
    } catch (err) {
      setNotice(err instanceof ProApiError ? err.message : "L'analyse groupée n'a pas pu démarrer.");
    }
  }

  async function cancel(batchId: string) {
    try {
      const res = await proFetch<{ batch: BatchRun | null }>(`/api/pro/batches/${batchId}/cancel`, { method: "POST" });
      if (res.batch) upsertBatch(res.batch);
    } catch (err) {
      setNotice(err instanceof ProApiError ? err.message : "L'annulation n'a pas abouti.");
    }
  }

  const summary = planSummary(data.plan);
  const busy = runningBatch !== null;

  return (
    <div className="mt-8">
      <section className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6" aria-label="Mes analyses disponibles">
        <div>
          <p className="text-[17px] font-semibold text-foreground">{summary.title}</p>
          <p className="mt-1 text-[14px] leading-relaxed text-muted">{summary.detail}</p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-background px-4 py-2.5 text-[14.5px] font-semibold text-foreground transition-colors hover:border-accent hover:text-accent-hover"
        >
          <Plus size={16} aria-hidden /> Ajouter un logement
        </button>
      </section>

      {!data.airbnbAutoFetch && (
        <p className="mt-4 rounded-2xl bg-score-mid/10 px-4 py-3 text-[13.5px] text-score-mid">
          La lecture automatique des annonces Airbnb est désactivée pour le moment : ajoute les photos de chaque logement (import manuel).
        </p>
      )}

      {adding && (
        <AddPropertyPanel
          autoFetch={data.airbnbAutoFetch}
          onAdded={(p) => setData((d) => ({ ...d, properties: [...d.properties, p] }))}
          onClose={() => setAdding(false)}
        />
      )}

      {notice && (
        <p role="status" className="mt-4 rounded-2xl border border-border bg-background px-4 py-3 text-[14px] text-foreground">
          {notice}
        </p>
      )}

      {shownBatch && (
        <BatchPanel
          batch={shownBatch}
          names={names}
          platformLabels={platformLabels}
          running={runningBatch === shownBatch.id}
          onResume={() => void runBatch(shownBatch)}
          onCancel={() => void cancel(shownBatch.id)}
        />
      )}

      <section className="card mt-5 p-5 sm:p-6" aria-labelledby="logements">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="logements" className="text-lg font-semibold tracking-tight text-foreground">
            Mes logements{data.properties.length ? ` (${data.properties.length})` : ""}
          </h2>
          {readyIds.length > 1 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setSelected((s) => (s.size === Math.min(readyIds.length, data.limits.maxBatchSize) ? new Set() : new Set(readyIds.slice(0, data.limits.maxBatchSize))))
              }
              className="text-[13.5px] font-semibold text-accent-hover underline-offset-4 hover:underline disabled:opacity-50"
            >
              {selected.size ? "Tout désélectionner" : "Sélectionner les logements prêts"}
            </button>
          )}
        </div>
        {data.properties.length === 0 ? (
          <p className="mt-2 text-[14.5px] text-muted">Ajoute ton premier logement par son lien ou par import manuel.</p>
        ) : (
          <ul className="mt-1 divide-y divide-border">
            {data.properties.map((p) => (
              <PropertyRow
                key={p.id}
                property={p}
                selected={selected.has(p.id)}
                disabled={busy}
                onToggle={(checked) =>
                  setSelected((s) => {
                    const next = new Set(s);
                    if (checked && next.size < data.limits.maxBatchSize) next.add(p.id);
                    else next.delete(p.id);
                    return next;
                  })
                }
                onChange={(np: PropertyView) => setData((d) => ({ ...d, properties: d.properties.map((x) => (x.id === np.id ? np : x)) }))}
                onRemoved={(id) => {
                  setSelected((s) => {
                    const next = new Set(s);
                    next.delete(id);
                    return next;
                  });
                  setData((d) => ({ ...d, properties: d.properties.filter((x) => x.id !== id) }));
                }}
              />
            ))}
          </ul>
        )}
      </section>

      {data.batches.filter((b) => b.id !== shownBatch?.id).length > 0 && (
        <details className="mt-5 text-[14px]">
          <summary className="cursor-pointer font-semibold text-foreground">Analyses groupées précédentes</summary>
          {data.batches
            .filter((b) => b.id !== shownBatch?.id)
            .map((b) => (
              <BatchPanel key={b.id} batch={b} names={names} platformLabels={platformLabels} running={false} onResume={() => {}} onCancel={() => {}} />
            ))}
        </details>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:px-5" data-selection-bar>
          <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px] text-foreground">
              <strong>{selected.size}</strong> logement{selected.size > 1 ? "s" : ""} sélectionné{selected.size > 1 ? "s" : ""}
              {data.plan.kind === "conciergerie" ? ` · ${data.plan.startable} analyse${data.plan.startable > 1 ? "s" : ""} disponible${data.plan.startable > 1 ? "s" : ""}` : ""}
            </p>
            <button
              type="button"
              onClick={startSelection}
              disabled={busy || data.plan.startable === 0}
              className="btn-sheen inline-flex items-center justify-center rounded-full bg-accent px-6 py-3 text-[15px] font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {busy ? "Analyse groupée en cours…" : `Analyser la sélection (${selected.size})`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
