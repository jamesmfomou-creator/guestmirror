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
import { PRIORITY_BELOW, PRO, scoreTone } from "./tone";

// Professional dashboard (B2B v1). A grouped analysis is queued on the
// server and processed there (Vercel Cron + after(), lib/b2b/worker.ts):
// the owner may close the page or the computer. The page shows progress.

/** Progress refresh while an analysis is pending (tab visible only). */
const POLL_MS = 4000;

const selectClass =
  "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-[16px] text-foreground focus:border-foreground/30 focus:outline-none sm:text-[14px]";

type SortKey = "priority" | "score_desc" | "recent" | "never" | "added";
type StatusFilter = "all" | "priority" | "ready" | "analysing" | "never" | "todo" | "not_ready";

const SORTS: { id: SortKey; label: string }[] = [
  { id: "priority", label: "Score croissant" },
  { id: "score_desc", label: "Score décroissant" },
  { id: "recent", label: "Dernière analyse" },
  { id: "never", label: "Jamais analysés d'abord" },
  { id: "added", label: "Ordre d'ajout" },
];
const STATUSES: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "Tous statuts" },
  { id: "priority", label: `À optimiser (moins de ${PRIORITY_BELOW})` },
  { id: "ready", label: "Prêts à analyser" },
  { id: "analysing", label: "Analyse en cours" },
  { id: "never", label: "Jamais analysés" },
  { id: "todo", label: "Import manuel requis" },
  { id: "not_ready", label: "Bientôt disponibles" },
];

function matches(p: PropertyView, f: StatusFilter, analysing: boolean): boolean {
  switch (f) {
    case "all":
      return true;
    case "priority":
      return p.last !== null && p.last.score < PRIORITY_BELOW;
    case "ready":
      return p.readiness === "ready" && !analysing;
    case "analysing":
      return analysing;
    case "never":
      return p.last === null;
    case "todo":
      return p.readiness === "manual_import_required";
    case "not_ready":
      return p.readiness === "platform_not_ready";
  }
}

function sortProperties(list: PropertyView[], key: SortKey): PropertyView[] {
  const score = (p: PropertyView) => p.last?.score ?? null;
  const time = (p: PropertyView) => (p.last ? Date.parse(p.last.createdAt) : 0);
  const byScoreAsc = (a: PropertyView, b: PropertyView) => {
    const x = score(a), y = score(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return x - y;
  };
  const out = [...list];
  if (key === "priority") out.sort(byScoreAsc);
  if (key === "score_desc") out.sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1));
  if (key === "recent") out.sort((a, b) => time(b) - time(a));
  if (key === "never") out.sort((a, b) => (a.last === null ? 0 : 1) - (b.last === null ? 0 : 1) || byScoreAsc(a, b));
  return out;
}

/**
 * Scores at a glance. A GuestMirror score rates how a listing is presented
 * to a traveller (same 0-100 scale on every platform); each platform has its
 * own criteria, so comparisons are most meaningful within one platform.
 */
function PortfolioOverview({ properties, onFilter }: { properties: PropertyView[]; onFilter: (f: StatusFilter) => void }) {
  const scored = properties.filter((p) => p.last);
  if (properties.length < 2 || scored.length === 0) return null;
  const avg = Math.round(scored.reduce((s, p) => s + (p.last?.score ?? 0), 0) / scored.length);
  const weak = scored.filter((p) => (p.last?.score ?? 100) < PRIORITY_BELOW).length;
  const never = properties.length - scored.length;
  const byPlatform = new Map<string, number[]>();
  for (const p of scored) byPlatform.set(p.platformLabel, [...(byPlatform.get(p.platformLabel) ?? []), p.last!.score]);
  const multi = byPlatform.size > 1;
  const tile = "rounded-2xl bg-background-alt px-3 py-2.5 text-left";
  return (
    <div className="mt-3" data-portfolio-overview>
      <div className="grid grid-cols-3 gap-2">
        <div className={tile}>
          <p className="text-[12px] leading-tight text-muted">Score moyen</p>
          <p className={`mt-0.5 text-[19px] font-bold tabular-nums ${scoreTone(avg).ink}`}>{avg}<span className="text-[12px] font-medium text-muted">/100</span></p>
        </div>
        <button type="button" onClick={() => onFilter("priority")} className={`${tile} ring-[#a83a3a]/30 transition hover:ring-2 focus-visible:ring-2 focus-visible:outline-none`} disabled={!weak}>
          <p className="text-[12px] leading-tight text-muted">À optimiser en priorité</p>
          <p className={`mt-0.5 text-[19px] font-bold tabular-nums ${weak ? "text-[#a83a3a]" : "text-foreground"}`}>{weak}</p>
        </button>
        <button type="button" onClick={() => onFilter("never")} className={`${tile} ring-border transition hover:ring-2 focus-visible:ring-2 focus-visible:outline-none`} disabled={!never}>
          <p className="text-[12px] leading-tight text-muted">Jamais analysés</p>
          <p className="mt-0.5 text-[19px] font-bold tabular-nums text-foreground">{never}</p>
        </button>
      </div>
      {multi && (
        <p className="mt-2 text-[12.5px] text-muted" data-platform-averages>
          Moyenne par plateforme :{" "}
          {[...byPlatform].map(([label, list], i) => (
            <span key={label}>
              {i > 0 ? " · " : ""}
              {label} <strong className="font-semibold text-foreground">{Math.round(list.reduce((a, b) => a + b, 0) / list.length)}</strong>
            </span>
          ))}
          . Chaque plateforme a ses propres critères : compare surtout les annonces d&apos;une même plateforme.
        </p>
      )}
      <p className="mt-1.5 text-[12px] text-muted">Le score GuestMirror évalue la présentation de l&apos;annonce vue par un voyageur ; il ne prédit pas les réservations.</p>
    </div>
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
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13.5px] font-semibold text-[#a94e2b]">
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
        className="btn-sheen mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#b8522d] px-6 py-3 text-[15px] font-semibold text-white hover:bg-[#a3482a] sm:w-auto"
      >
        <Plus size={16} aria-hidden /> Ajouter mon premier logement
      </button>
    </section>
  );
}

export function PortfolioDashboard({ initial }: { initial: PortfolioView }) {
  const [data, setData] = useState(initial);
  const [adding, setAdding] = useState<false | "link" | "bulk" | "manual">(false);
  const [sortKey, setSortKey] = useState<SortKey>("priority");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [confirming, setConfirming] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  // The batch started in this visit stays on screen once finished (its
  // results and report links), until the next one.
  const [focusBatchId, setFocusBatchId] = useState<string | null>(null);

  const names = useMemo(
    () => Object.fromEntries(data.properties.map((p) => [p.id, p.name])),
    [data.properties],
  );
  const platformLabels = useMemo(
    () =>
      Object.fromEntries(data.properties.map((p) => [p.id, p.platformLabel])),
    [data.properties],
  );

  useEffect(() => {
    track("b2b_dashboard_viewed", {
      properties: initial.properties.length,
      plan: initial.plan.kind,
      startable: initial.plan.startable,
    });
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

  // Analyses run on the server (lib/b2b/worker.ts). This page only shows
  // their progress: it reads the state every few seconds while something is
  // pending and the tab is visible. Closing it changes nothing.
  const pendingBatch = data.batches.find((b) =>
    b.items.some((i) => i.status === "queued" || i.status === "running"),
  );
  const shownBatch =
    pendingBatch ?? data.batches.find((b) => b.id === focusBatchId);
  const pendingId = pendingBatch?.id ?? null;
  const inProgress = useMemo(
    () =>
      new Set(
        data.batches.flatMap((b) =>
          b.items
            .filter((i) => i.status === "queued" || i.status === "running")
            .map((i) => i.propertyId),
        ),
      ),
    [data.batches],
  );

  // Selectable: ready, and not already queued or running.
  const readyIds = data.properties
    .filter((p) => p.readiness === "ready" && !inProgress.has(p.id))
    .map((p) => p.id);

  const platformsInUse = useMemo(() => [...new Map(data.properties.map((p) => [p.platform, p.platformLabel])).entries()], [data.properties]);
  const visible = useMemo(
    () =>
      sortProperties(
        data.properties.filter((p) => (platformFilter === "all" || p.platform === platformFilter) && matches(p, statusFilter, inProgress.has(p.id))),
        sortKey,
      ),
    [data.properties, platformFilter, statusFilter, sortKey, inProgress],
  );
  const filtered = platformFilter !== "all" || statusFilter !== "all";
  // "Sélectionner les logements prêts" picks the ready ones on screen, in the shown order.
  const visibleReady = visible.filter((p) => readyIds.includes(p.id)).map((p) => p.id);

  // The header's "Ajouter des logements" (#ajouter) opens the multi-link import.
  useEffect(() => {
    const open = () => {
      if (window.location.hash === "#ajouter") {
        setAdding("bulk");
        history.replaceState(null, "", window.location.pathname);
      }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  // The fixed selection bar must never hide content (last rows, footer,
  // iPhone home indicator): the page gets a bottom padding of its real height.
  const barRef = useRef<HTMLDivElement>(null);
  const barShown = selected.size > 0;
  useEffect(() => {
    const bar = barRef.current;
    if (!barShown || !bar) return;
    const apply = () => {
      document.body.style.paddingBottom = `${bar.offsetHeight}px`;
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(bar);
    return () => {
      ro.disconnect();
      document.body.style.paddingBottom = "";
    };
  }, [barShown]);

  const wasPending = useRef<string | null>(null);
  useEffect(() => {
    if (wasPending.current && !pendingId) track("b2b_batch_finished", { batch_id: wasPending.current });
    wasPending.current = pendingId;
    if (!pendingId) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pendingId, refresh]);

  async function startSelection() {
    const ids = [...selected];
    if (!ids.length) return;
    setNotice(null);
    try {
      const res = await proFetch<{
        batch: BatchRun;
        notQueued: { propertyId: string; reason: string }[];
        plan: PortfolioView["plan"];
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
      setData((d) => ({ ...d, plan: res.plan }));
      setFocusBatchId(res.batch.id);
      track("b2b_batch_started", {
        batch_id: res.batch.id,
        queued: res.batch.total,
        not_queued: res.notQueued.length,
      });
      void refresh();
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

  const selectedProps = data.properties.filter((p) => selected.has(p.id));
  const empty = data.properties.length === 0;

  return (
    <div className="mt-8">
      <CreditsPanel plan={data.plan} />

      {!data.airbnbAutoFetch && (
        <p className="mt-4 rounded-2xl bg-score-mid/10 px-4 py-3 text-[13.5px] text-[#94531a]">
          La lecture automatique des annonces Airbnb est désactivée pour le
          moment : ajoute les photos de chaque logement (import manuel).
        </p>
      )}

      {empty && !adding && <EmptyState onAdd={() => setAdding("bulk")} />}

      {adding && (
        <AddPropertyPanel
          key={adding}
          initialTab={adding}
          existingUrls={data.properties.map((p) => p.listingUrl).filter((u): u is string => !!u)}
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
                onClick={() => setAdding("bulk")}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-2 text-[14px] font-semibold text-foreground transition-colors hover:border-accent hover:text-[#a94e2b]"
              >
                <Plus size={15} aria-hidden /> Ajouter des logements
              </button>
            )}
          </div>
          <PortfolioOverview
            properties={data.properties}
            onFilter={(f) => {
              setStatusFilter(f);
              setSortKey(f === "priority" ? "priority" : sortKey);
            }}
          />
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" data-toolbar>
            <label className="col-span-2 block sm:col-span-1">
              <span className="sr-only">Trier</span>
              <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} className={selectClass} aria-label="Trier les logements" data-sort>
                {SORTS.map((o) => (
                  <option key={o.id} value={o.id}>
                    Trier : {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Plateforme</span>
              <select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className={selectClass} aria-label="Filtrer par plateforme" data-filter-platform>
                <option value="all">Toutes plateformes</option>
                {platformsInUse.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Statut</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className={selectClass} aria-label="Filtrer par statut" data-filter-status>
                {STATUSES.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {filtered && (
            <p className="mt-2 text-[13px] text-muted">
              {visible.length} logement{visible.length > 1 ? "s" : ""} sur {data.properties.length} ·{" "}
              <button type="button" className={`${PRO.link} font-semibold underline-offset-4 hover:underline`} onClick={() => { setPlatformFilter("all"); setStatusFilter("all"); }}>
                Effacer les filtres
              </button>
            </p>
          )}
          {visibleReady.length > 1 && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() =>
                  setSelected((s) =>
                    s.size ===
                    Math.min(visibleReady.length, data.limits.maxBatchSize)
                      ? new Set()
                      : new Set(visibleReady.slice(0, data.limits.maxBatchSize)),
                  )
                }
                className="text-[13.5px] font-semibold text-[#a94e2b] underline-offset-4 hover:underline disabled:opacity-50"
              >
                {selected.size
                  ? "Tout désélectionner"
                  : "Sélectionner les logements prêts"}
              </button>
            </div>
          )}
          {visible.length === 0 && <p className="mt-4 rounded-2xl bg-background-alt px-4 py-3 text-[14px] text-muted">Aucun logement ne correspond à ces filtres.</p>}
          <ul className="mt-1 divide-y divide-border">
            {visible.map((p) => (
              <PropertyRow
                key={p.id}
                property={p}
                selected={selected.has(p.id)}
                disabled={inProgress.has(p.id)}
                analysing={inProgress.has(p.id)}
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
                onCancel={() => void cancel(b.id)}
              />
            ))}
        </details>
      )}

      {selected.size > 0 && (
        <div
          ref={barRef}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-5"
          data-selection-bar
        >
          <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px] text-foreground">
              <strong>{selected.size}</strong> logement
              {selected.size > 1 ? "s" : ""} sélectionné
              {selected.size > 1 ? "s" : ""} · {data.plan.startable} analyse
              {data.plan.startable > 1 ? "s" : ""} disponible
              {data.plan.startable > 1 ? "s" : ""}
            </p>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={data.plan.startable === 0}
              className="btn-sheen inline-flex items-center justify-center rounded-full bg-[#b8522d] px-6 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-[#a3482a] disabled:opacity-60"
            >
              {`Analyser la sélection (${selected.size})`}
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
