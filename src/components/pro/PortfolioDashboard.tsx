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
import { reasonLabel } from "./labels";
import { CreditsPanel } from "./CreditsPanel";
import { LaunchDialog } from "./LaunchDialog";
import { scoreColor } from "@/lib/utils";

// Professional dashboard (B2B v1). The grouped analysis runs from this tab:
// up to `limits.maxConcurrency` workers each ask the server to process ONE
// property (POST /api/pro/batches/:id/next) until the queue is empty. The
// server decides everything that costs money (claim, credits, idempotency);
// this loop only paces the calls and shows progress.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Scores at a glance: average, listings to work on, never analysed. */
function PortfolioOverview({ properties }: { properties: PropertyView[] }) {
  const scored = properties.filter((p) => p.last);
  if (properties.length < 2 || scored.length === 0) return null;
  const avg = Math.round(
    scored.reduce((s, p) => s + (p.last?.score ?? 0), 0) / scored.length,
  );
  const weak = scored.filter((p) => (p.last?.score ?? 100) < 60).length;
  const never = properties.length - scored.length;
  const items = [
    { label: "Score moyen", value: `${avg}/100`, color: scoreColor(avg) },
    {
      label: "À retravailler (moins de 60)",
      value: String(weak),
      color: weak ? "var(--score-low)" : undefined,
    },
    { label: "Jamais analysés", value: String(never), color: undefined },
  ];
  return (
    <dl className="mt-3 grid grid-cols-3 gap-2" data-portfolio-overview>
      {items.map((i) => (
        <div
          key={i.label}
          className="rounded-2xl bg-background-alt px-3 py-2.5"
        >
          <dt className="text-[12px] leading-tight text-muted-2">{i.label}</dt>
          <dd
            className="mt-0.5 text-[17px] font-semibold"
            style={i.color ? { color: i.color } : undefined}
          >
            {i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  const steps = [
    [
      "Ajoute tes logements",
      "Par leur lien Airbnb, ou par import manuel (photos, titre, description) pour Booking.com et Abritel.",
    ],
    [
      "Sélectionne ceux à analyser",
      "Un, plusieurs ou tous : chaque logement analysé utilise une analyse de ton offre.",
    ],
    [
      "Lance l'analyse groupée",
      "Suis la progression, puis ouvre le rapport de chaque logement.",
    ],
  ];
  return (
    <section className="card mt-5 p-6 sm:p-8" data-empty-state>
      <h2 className="text-lg font-semibold tracking-tight text-foreground">
        Ton portefeuille est vide
      </h2>
      <ol className="mt-4 space-y-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13.5px] font-semibold text-accent-hover">
              {i + 1}
            </span>
            <div>
              <p className="text-[15px] font-semibold text-foreground">{t}</p>
              <p className="text-[14px] leading-relaxed text-muted">{d}</p>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={onAdd}
        className="btn-sheen mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-accent px-6 py-3 text-[15px] font-semibold text-accent-foreground hover:bg-accent-hover sm:w-auto"
      >
        <Plus size={16} aria-hidden /> Ajouter mon premier logement
      </button>
    </section>
  );
}

export function PortfolioDashboard({ initial }: { initial: PortfolioView }) {
  const [data, setData] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [runningBatch, setRunningBatch] = useState<string | null>(null);
  // The batch started or resumed in this visit stays on screen once finished
  // (its results and report links), until the next one.
  const [focusBatchId, setFocusBatchId] = useState<string | null>(null);
  const stopRef = useRef(false);

  const names = useMemo(
    () => Object.fromEntries(data.properties.map((p) => [p.id, p.name])),
    [data.properties],
  );
  const platformLabels = useMemo(
    () =>
      Object.fromEntries(data.properties.map((p) => [p.id, p.platformLabel])),
    [data.properties],
  );
  const readyIds = data.properties
    .filter((p) => p.readiness === "ready")
    .map((p) => p.id);

  useEffect(() => {
    track("b2b_dashboard_viewed", {
      properties: initial.properties.length,
      plan: initial.plan.kind,
      startable: initial.plan.startable,
    });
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
    setData((d) => ({
      ...d,
      batches: [b, ...d.batches.filter((x) => x.id !== b.id)].sort((x, y) =>
        y.createdAt.localeCompare(x.createdAt),
      ),
    }));

  const runBatch = useCallback(
    async (batch: BatchRun) => {
      setRunningBatch(batch.id);
      setFocusBatchId(batch.id);
      stopRef.current = false;
      const workers = Math.max(
        1,
        Math.min(
          data.limits.maxConcurrency,
          batch.items.filter((i) => i.status === "queued").length,
        ),
      );
      let finished = false;
      const worker = async (n: number) => {
        await sleep(n * 1500); // stagger: never two claims at the same instant
        while (!finished && !stopRef.current) {
          try {
            const res = await proFetch<{
              step: { done: boolean };
              batch: BatchRun | null;
            }>(`/api/pro/batches/${batch.id}/next`, { method: "POST" });
            if (res.batch) upsertBatch(res.batch);
            if (res.step.done) finished = true;
          } catch (err) {
            if (err instanceof ProApiError && err.status === 429) {
              await sleep(Number(err.body.retryAfterMs) || 5000);
              continue;
            }
            if (
              err instanceof ProApiError &&
              (err.status === 401 || err.status === 403 || err.status === 404)
            ) {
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
    [data.limits.maxConcurrency, refresh],
  );

  // A batch left unfinished (tab closed): offer to resume, never auto-start.
  const pendingBatch = data.batches.find((b) =>
    b.items.some((i) => i.status === "queued" || i.status === "running"),
  );
  const shownBatch =
    pendingBatch ?? data.batches.find((b) => b.id === focusBatchId);

  async function startSelection() {
    const ids = [...selected];
    if (!ids.length) return;
    setNotice(null);
    try {
      const res = await proFetch<{
        batch: BatchRun;
        notQueued: { propertyId: string; reason: string }[];
      }>("/api/pro/batches", {
        method: "POST",
        body: { propertyIds: ids },
      });
      if (res.notQueued.length) {
        const reasons = res.notQueued.map(
          (x) =>
            `${names[x.propertyId] ?? "Logement"} : ${reasonLabel(x.reason, platformLabels[x.propertyId])}`,
        );
        setNotice(
          `${res.notQueued.length} logement${res.notQueued.length > 1 ? "s" : ""} non ajouté${res.notQueued.length > 1 ? "s" : ""}. ${reasons.join(" ")}`,
        );
      }
      setSelected(new Set());
      upsertBatch(res.batch);
      track("b2b_batch_started", {
        batch_id: res.batch.id,
        queued: res.batch.total,
        not_queued: res.notQueued.length,
      });
      void runBatch(res.batch);
    } catch (err) {
      setNotice(
        err instanceof ProApiError
          ? err.message
          : "L'analyse groupée n'a pas pu démarrer.",
      );
    }
  }

  async function cancel(batchId: string) {
    try {
      const res = await proFetch<{ batch: BatchRun | null }>(
        `/api/pro/batches/${batchId}/cancel`,
        { method: "POST" },
      );
      if (res.batch) upsertBatch(res.batch);
    } catch (err) {
      setNotice(
        err instanceof ProApiError
          ? err.message
          : "L'annulation n'a pas abouti.",
      );
    }
  }

  const busy = runningBatch !== null;
  const selectedProps = data.properties.filter((p) => selected.has(p.id));
  const empty = data.properties.length === 0;

  return (
    <div className="mt-8">
      <CreditsPanel plan={data.plan} />

      {!data.airbnbAutoFetch && (
        <p className="mt-4 rounded-2xl bg-score-mid/10 px-4 py-3 text-[13.5px] text-score-mid">
          La lecture automatique des annonces Airbnb est désactivée pour le
          moment : ajoute les photos de chaque logement (import manuel).
        </p>
      )}

      {empty && !adding && <EmptyState onAdd={() => setAdding(true)} />}

      {adding && (
        <AddPropertyPanel
          autoFetch={data.airbnbAutoFetch}
          onAdded={(p) =>
            setData((d) => ({ ...d, properties: [...d.properties, p] }))
          }
          onClose={() => setAdding(false)}
        />
      )}

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-2xl border border-border bg-background px-4 py-3 text-[14px] text-foreground"
        >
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

      {!empty && (
        <section className="card mt-5 p-5 sm:p-6" aria-labelledby="logements">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="logements"
              className="text-lg font-semibold tracking-tight text-foreground"
            >
              Mes logements ({data.properties.length})
            </h2>
            {!adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-2 text-[14px] font-semibold text-foreground transition-colors hover:border-accent hover:text-accent-hover"
              >
                <Plus size={15} aria-hidden /> Ajouter un logement
              </button>
            )}
          </div>
          <PortfolioOverview properties={data.properties} />
          {readyIds.length > 1 && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setSelected((s) =>
                    s.size ===
                    Math.min(readyIds.length, data.limits.maxBatchSize)
                      ? new Set()
                      : new Set(readyIds.slice(0, data.limits.maxBatchSize)),
                  )
                }
                className="text-[13.5px] font-semibold text-accent-hover underline-offset-4 hover:underline disabled:opacity-50"
              >
                {selected.size
                  ? "Tout désélectionner"
                  : "Sélectionner les logements prêts"}
              </button>
            </div>
          )}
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
                    if (checked && next.size < data.limits.maxBatchSize)
                      next.add(p.id);
                    else next.delete(p.id);
                    return next;
                  })
                }
                onChange={(np: PropertyView) =>
                  setData((d) => ({
                    ...d,
                    properties: d.properties.map((x) =>
                      x.id === np.id ? np : x,
                    ),
                  }))
                }
                onRemoved={(id) => {
                  setSelected((s) => {
                    const next = new Set(s);
                    next.delete(id);
                    return next;
                  });
                  setData((d) => ({
                    ...d,
                    properties: d.properties.filter((x) => x.id !== id),
                  }));
                }}
              />
            ))}
          </ul>
        </section>
      )}

      {data.batches.filter((b) => b.id !== shownBatch?.id).length > 0 && (
        <details className="mt-5 text-[14px]">
          <summary className="cursor-pointer font-semibold text-foreground">
            Analyses groupées précédentes
          </summary>
          {data.batches
            .filter((b) => b.id !== shownBatch?.id)
            .map((b) => (
              <BatchPanel
                key={b.id}
                batch={b}
                names={names}
                platformLabels={platformLabels}
                running={false}
                onResume={() => {}}
                onCancel={() => {}}
              />
            ))}
        </details>
      )}

      {selected.size > 0 && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:px-5"
          data-selection-bar
        >
          <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px] text-foreground">
              <strong>{selected.size}</strong> logement
              {selected.size > 1 ? "s" : ""} sélectionné
              {selected.size > 1 ? "s" : ""}· {data.plan.startable} analyse
              {data.plan.startable > 1 ? "s" : ""} disponible
              {data.plan.startable > 1 ? "s" : ""}
            </p>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={busy || data.plan.startable === 0}
              className="btn-sheen inline-flex items-center justify-center rounded-full bg-accent px-6 py-3 text-[15px] font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {busy
                ? "Analyse groupée en cours…"
                : `Analyser la sélection (${selected.size})`}
            </button>
          </div>
        </div>
      )}
      {confirming && (
        <LaunchDialog
          properties={selectedProps}
          startable={data.plan.startable}
          onConfirm={() => void startSelection()}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
