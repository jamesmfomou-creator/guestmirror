"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, Home, Loader2, Sparkles } from "lucide-react";
import { BRAND_NAME } from "@/lib/brand";
import { AnalysisValueMessages } from "./AnalysisValueMessages";
import { BenefitBubbles } from "./BenefitBubbles";
import { loaderImageUrl, type ListingPreview } from "@/lib/listingPreview";
import {
  DESCRIPTION_LINE_MS,
  MAX_GALLERY_PHOTOS,
  PHOTO_MS,
  nextPosition,
  phaseAt,
  phaseDurationMs,
  type ImmersivePhase,
  type SequenceInput,
  type SequencePosition,
} from "@/lib/immersiveSequence";

// "immersive" arm of the analysis loader experiment (lib/loaderExperiment.ts).
// A separate component on purpose: the control loaders (StepAnalyzing,
// AnalysisAhaFlow) stay untouched, so the control arm is exactly what ran
// before the experiment.
//
// Honesty rules this component follows:
//  - Only the visitor's own content is shown: photos from their listing on
//    Airbnb's CDN (or their own screenshots), their real title, lines from
//    their real description. Nothing is generated, rewritten or "improved".
//  - No percentage. The analysis is one request with no intermediate
//    progress, so steps that cannot be observed stay "en cours" until the
//    request really ends. Only what the browser itself can verify (listing
//    data received, photos loaded) is ever marked done earlier.
//  - Nothing holds the visitor back: the moment the analysis is done, a
//    short success beat plays and the caller redirects.
//  - No result content: nothing from the paid (or free) report is known here.

export type ListingPreviewState =
  | { status: "idle" } // no listing link (screenshots only)
  | { status: "loading" }
  | { status: "ready"; preview: ListingPreview }
  | { status: "unavailable" };

export interface VisualStartedInfo {
  first_element: "photo" | "title" | "description";
}

const FINALIZING_AT_MS = 53_000; // same threshold as StepAnalyzing, so analysis_progress_90 stays comparable
const REASSURANCE_AT_MS = 75_000;
const SUCCESS_BEAT_MS = 900;
const SUCCESS_BEAT_REDUCED_MS = 500;

interface Photo {
  key: string;
  src: string;
  fallback: string | null;
}

type StepStatus = "done" | "active" | "pending";

export function AnalysisImmersive({
  done,
  preview,
  screenshotUrls,
  onVisualStarted,
  onFinalizing,
  onTransitionEnd,
  startedAtMs,
  embedded = false,
  question,
  holdHandOff = false,
}: {
  /**
   * Onboarding single_profile_v3: the optional profile question, shown next to
   * the steps while it runs (and under the reveal while still unanswered).
   */
  question?: ReactNode;
  /**
   * The question is still open when the transformation ends: the reveal waits
   * for the visitor's click (or their answer) instead of handing off by
   * itself, so nobody is pulled away mid-answer. Never delays anything else.
   */
  holdHandOff?: boolean;
  /**
   * Background onboarding: shown next to the questions instead of full page
   * (no page-height block, the title is not the page heading). Same content,
   * same sequence, same honesty rules. Defaults to the full-page loader.
   */
  embedded?: boolean;
  /** When the analysis really started (background onboarding: before this loader appeared). Defaults to mount time. */
  startedAtMs?: number;
  done: boolean;
  preview: ListingPreviewState;
  /** Local object URLs of the visitor's uploaded screenshots, if any. */
  screenshotUrls: string[];
  onVisualStarted?: (info: VisualStartedInfo) => void;
  /** Fires once at the same elapsed threshold as the control loaders. */
  onFinalizing?: () => void;
  /** Fires once, after the short success beat that follows `done` ("auto") or on the reveal's button ("cta"). */
  onTransitionEnd?: (trigger: "auto" | "cta") => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const [elapsedMs, setElapsedMs] = useState(0);
  const firedFinalizing = useRef(false);
  const firedVisual = useRef(false);

  // ---- What is available to show ----------------------------------------
  const listing = preview.status === "ready" ? preview.preview : null;
  const photos: Photo[] = useMemo(() => {
    if (listing && listing.imageUrls.length > 0) {
      return listing.imageUrls.map((raw) => ({ key: raw, src: loaderImageUrl(raw), fallback: raw }));
    }
    return screenshotUrls.map((u) => ({ key: u, src: u, fallback: null }));
  }, [listing, screenshotUrls]);

  // Per-photo load state. A CDN-resized URL that fails falls back once to the
  // original; a photo that fails twice is skipped, never replaced.
  const [failures, setFailures] = useState<Record<string, "retry" | "dead">>({});
  const [loadedKeys, setLoadedKeys] = useState<Record<string, true>>({});
  // Only photos the browser has actually loaded are ever displayed, so a
  // broken frame never appears and nothing is requested twice.
  const livePhotos = photos.filter((p) => failures[p.key] !== "dead" && loadedKeys[p.key]);
  const allPhotosFailed = photos.length > 0 && photos.every((p) => failures[p.key] === "dead");
  const srcOf = (p: Photo) => (failures[p.key] === "retry" && p.fallback ? p.fallback : p.src);

  function handlePhotoLoad(p: Photo) {
    setLoadedKeys((prev) => (prev[p.key] ? prev : { ...prev, [p.key]: true }));
    if (!firedVisual.current) {
      firedVisual.current = true;
      onVisualStarted?.({ first_element: "photo" });
    }
  }

  function handlePhotoError(p: Photo) {
    setFailures((prev) => ({
      ...prev,
      [p.key]: !prev[p.key] && p.fallback && p.fallback !== p.src ? "retry" : "dead",
    }));
  }

  const title = listing?.title ?? null;
  const descriptionLines = listing?.descriptionLines ?? [];
  const fetching = preview.status === "loading" && photos.length === 0;

  // ---- Sequence ------------------------------------------------------------
  // Keyed on what was available when it started, so a photo failing later
  // does not restart the sequence (its turn shows another loaded photo). Only
  // if every photo fails does it restart, without the gallery.
  const input: SequenceInput = {
    photoCount: allPhotosFailed ? 0 : photos.length,
    hasTitle: title !== null,
    descriptionLineCount: descriptionLines.length,
  };
  const sequenceKey = `${preview.status}|${input.photoCount}|${input.hasTitle}|${input.descriptionLineCount}`;
  const [stored, setStored] = useState<SequencePosition & { key: string }>({ key: sequenceKey, cycle: 0, index: 0 });
  const position: SequencePosition = stored.key === sequenceKey ? stored : { cycle: 0, index: 0 };
  const phase = phaseAt(position, input);

  useEffect(() => {
    if (done || fetching) return;
    const t = setTimeout(
      () => setStored({ key: sequenceKey, ...nextPosition(position, input) }),
      phaseDurationMs(phase, input)
    );
    return () => clearTimeout(t);
    // position/input/phase are derived from these primitives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, fetching, sequenceKey, position.cycle, position.index]);

  // A title or description shown before any photo loaded is the first real element.
  useEffect(() => {
    if (firedVisual.current || done) return;
    if (phase.kind === "title" || phase.kind === "description") {
      firedVisual.current = true;
      onVisualStarted?.({ first_element: phase.kind });
    }
  }, [phase.kind, done, onVisualStarted]);

  // ---- Clock (reassurance + the finalizing event only) --------------------
  useEffect(() => {
    const start = startedAtMs ?? Date.now();
    const t = setInterval(() => setElapsedMs(Date.now() - start), 1000);
    return () => clearInterval(t);
  }, [startedAtMs]);

  useEffect(() => {
    if (!done && elapsedMs >= FINALIZING_AT_MS && !firedFinalizing.current) {
      firedFinalizing.current = true;
      onFinalizing?.();
    }
  }, [done, elapsedMs, onFinalizing]);

  // ---- Real completion: short success beat, then hand off -----------------
  // The reveal's button hands off at once; otherwise the same short beat as before (no added wait).
  const handedOff = useRef(false);
  const handOff = (trigger: "auto" | "cta") => {
    if (handedOff.current) return;
    handedOff.current = true;
    onTransitionEnd?.(trigger);
  };
  useEffect(() => {
    if (!done || holdHandOff) return;
    const t = setTimeout(() => handOff("auto"), reduceMotion ? SUCCESS_BEAT_REDUCED_MS : SUCCESS_BEAT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, holdHandOff]);

  // ---- Steps: only what the browser can verify is ever "done" early -------
  const steps: { label: string; detail: string; status: StepStatus }[] = [];
  if (preview.status === "idle") {
    steps.push({ label: "Captures prêtes", detail: "Tes captures sont prêtes.", status: "done" });
  } else if (preview.status === "ready") {
    steps.push({ label: "Récupération de ton annonce", detail: "Les informations de ton logement sont récupérées.", status: "done" });
  } else {
    steps.push({ label: "Récupération de ton annonce", detail: "Lecture des informations de ton logement…", status: done ? "done" : "active" });
  }
  if (photos.length > 0) {
    const anyLoaded = Object.keys(loadedKeys).length > 0;
    steps.push({
      label: "Découverte de tes photos",
      detail: anyLoaded || done ? "Les photos de ton logement sont chargées." : "Chargement de tes photos…",
      status: anyLoaded || done ? "done" : "active",
    });
  }
  // One AI request writes the new title, the new description and the photo order: it stays "en cours" until it
  // really ends (no intermediate progress exists).
  steps.push({
    label: "Optimisation de ton annonce",
    detail: done ? "Titre, description et ordre des photos optimisés." : "GuestMirror travaille sur ton titre, ta description et l'ordre de tes photos.",
    status: done ? "done" : "active",
  });
  steps.push({ label: "Préparation de ton avant / après", detail: done ? "Ta nouvelle annonce est prête." : "Découvre bientôt ta nouvelle annonce.", status: done ? "done" : "pending" });
  // The bar shows the share of steps really finished -- never a time-based estimate.
  const progress = steps.filter((x) => x.status === "done").length / steps.length;

  const showReassurance = !done && elapsedMs >= REASSURANCE_AT_MS;

  // Full page: start at the top when it appears and when the reveal replaces it (after the questions, the page was
  // scrolled down; the reveal's title must be on screen).
  useEffect(() => {
    if (embedded) return;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }, [embedded, done, reduceMotion]);

  if (!embedded) {
    const photosPending = photos.length > 0 && livePhotos.length === 0 && !allPhotosFailed;
    return (
      <div className="animate-fade-up mx-auto w-full max-w-[72rem]">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-balance text-[1.6rem] leading-tight font-semibold tracking-tight text-foreground sm:text-[2.15rem]">
            {done ? "Ton annonce optimisée est prête !" : "Ton annonce se transforme…"}
          </h1>
          <p className="mt-2 text-[14.5px] text-muted sm:text-base">
            {done
              ? `Découvre comment ${BRAND_NAME} a transformé ton annonce Airbnb.`
              : `${BRAND_NAME} prépare une version plus attractive de ton annonce Airbnb.`}
          </p>
          {/* An honest expectation instead of a time-based percentage: measured runs take about a minute. */}
          {!done && <p className="mt-1 text-[13px] text-muted-2">Cela prend environ une minute.</p>}
        </div>

        <ProgressBar value={done ? 1 : progress} running={!done} reduceMotion={reduceMotion} />

        {/* Photos load once here, hidden, so a broken frame never shows. */}
        <div className="hidden" aria-hidden>
          {photos
            .filter((p) => failures[p.key] !== "dead")
            .map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={`${p.key}-${srcOf(p)}`} src={srcOf(p)} alt="" referrerPolicy="no-referrer" onLoad={() => handlePhotoLoad(p)} onError={() => handlePhotoError(p)} />
            ))}
        </div>

        {done ? (
          <>
            <Reveal photo={livePhotos[0] ? srcOf(livePhotos[0]) : null} title={title} reduceMotion={reduceMotion} onOpen={() => handOff("cta")} />
            {question && holdHandOff && <div className="mx-auto mt-6 max-w-md">{question}</div>}
          </>
        ) : (
          // Phones: one column (before, question while it is open, steps, after, tips). Desktop: two columns --
          // the visitor's listing and what is being prepared | the real steps, the question, the tips.
          <div className="mt-5 flex flex-col gap-4 sm:mt-6 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start lg:gap-6">
            <div className="contents lg:flex lg:flex-col lg:gap-4">
              <div className="order-1 lg:order-none">
                <ListingPanel
                  livePhotos={livePhotos}
                  srcOf={srcOf}
                  title={title}
                  fetching={fetching || (preview.status === "loading" && livePhotos.length === 0)}
                  photosPending={photosPending}
                  unavailable={(preview.status === "unavailable" && photos.length === 0) || allPhotosFailed}
                  fromScreenshots={preview.status === "idle"}
                  reduceMotion={reduceMotion}
                />
              </div>
              <div className="order-4 lg:order-none">
                <AfterTeaser reduceMotion={reduceMotion} />
              </div>
            </div>
            <div className="contents lg:flex lg:flex-col lg:gap-4">
              <section className="order-3 rounded-[var(--radius-lg)] border border-border bg-card p-5 text-left shadow-[0_24px_50px_-40px_rgba(21,18,14,0.45)] sm:p-6 lg:order-none">
                <h2 className="text-[17px] font-semibold text-foreground sm:text-lg">Transformation en cours</h2>
                <ol className="mt-4 space-y-4" aria-label="Étapes de la transformation">
                  {steps.map((st) => (
                    <li key={st.label} className="flex items-start gap-3">
                      <span className="mt-0.5 flex shrink-0"><StepIcon status={st.status} /></span>
                      <span className="min-w-0 flex-1">
                        <span className={`flex items-center gap-2 text-[14.5px] font-semibold ${st.status === "pending" ? "text-muted-2" : "text-foreground"}`}>
                          {st.label}
                          {st.status === "active" && <span className="ml-auto text-xs font-normal text-muted">en cours</span>}
                        </span>
                        <span className="mt-0.5 block text-[13px] leading-snug text-muted">{st.detail}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
              {question && <div className="order-2 lg:order-none">{question}</div>}
              <div className="order-5 lg:order-none">
                <AnalysisValueMessages tips />
              </div>
            </div>
          </div>
        )}

        {!done && (
          <div className="mt-4 flex flex-col items-center gap-1.5 rounded-[var(--radius-lg)] bg-accent-soft px-5 py-4 text-center sm:mt-6 sm:flex-row sm:justify-center sm:gap-2.5">
            <Sparkles aria-hidden size={18} className="shrink-0 text-accent" />
            <p className="text-[14.5px] font-semibold text-foreground sm:text-base">Ton logement reste le même. Ton annonce devient plus attractive.</p>
          </div>
        )}
        {showReassurance && (
          <p className="animate-fade-up mx-auto mt-3 max-w-sm text-center text-sm text-muted-2" role="status">
            La transformation prend un peu plus de temps que d&apos;habitude, mais elle est toujours en cours.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={`animate-fade-up flex flex-col items-center text-center ${embedded ? "" : "min-h-[70vh] pt-2"}`}>
      {embedded ? (
        <p className="text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {BRAND_NAME} transforme ton annonce…
        </p>
      ) : (
        <h1 className="text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {BRAND_NAME} transforme ton annonce…
        </h1>
      )}
      <p className="mt-2 max-w-sm text-sm text-muted sm:text-base">
        Nous préparons une version optimisée de ton annonce Airbnb.
      </p>
      {/* An honest expectation instead of a progress percentage: measured
          analyses take about a minute (server total ~56-61 s). */}
      {!done && <p className="mt-1.5 text-xs text-muted-2">Ça prend environ une minute.</p>}

      <div className={`${done ? "mt-7" : "mt-3"} w-full`}>
        {done ? (
          <SuccessBeat
            photo={livePhotos[0] ? srcOf(livePhotos[0]) : null}
            reduceMotion={reduceMotion}
            label="Ton annonce optimisée est prête !"
          />
        ) : (
          // Benefit reminders above / below the card while the analysis runs
          // (one at a time, fixed bands: nothing covered). Gone once done.
          <BenefitBubbles>
            {fetching ? (
              <FetchingCard reduceMotion={reduceMotion} />
            ) : (
              <Stage
                phase={phase}
                photos={photos}
                livePhotos={livePhotos}
                srcOf={srcOf}
                title={title}
                descriptionLines={descriptionLines}
                fromScreenshots={preview.status === "idle"}
                unavailable={(preview.status === "unavailable" && photos.length === 0) || allPhotosFailed}
                photosPending={photos.length > 0 && livePhotos.length === 0 && !allPhotosFailed}
                loadingPhotos={photos.filter((p) => failures[p.key] !== "dead")}
                reduceMotion={reduceMotion}
                onPhotoLoad={handlePhotoLoad}
                onPhotoError={handlePhotoError}
              />
            )}
          </BenefitBubbles>
        )}
      </div>

      <ol className={`${done ? "mt-7" : "mt-3"} w-full max-w-sm space-y-2 text-left`} aria-label="Étapes de la transformation">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-3 text-sm">
            <StepIcon status={s.status} />
            <span className={s.status === "pending" ? "text-muted-2" : s.status === "done" ? "text-foreground" : "text-foreground"}>
              {s.label}
            </span>
            {s.status === "active" && <span className="ml-auto text-xs text-muted">en cours</span>}
          </li>
        ))}
      </ol>

      {/* Journey goal_value_v1: what is being looked at and why -- an
          explanation, not progress (no check, no "terminé"). Gone once done. */}
      {!done && <AnalysisValueMessages className="mt-6" />}

      {showReassurance && (
        <p className="animate-fade-up mt-6 max-w-xs text-sm text-muted-2" role="status">
          La transformation prend un peu plus de temps que d&apos;habitude, mais elle est toujours en cours.
        </p>
      )}
    </div>
  );
}

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "done") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-score-high/15">
        <Check size={12} className="text-score-high" />
      </span>
    );
  }
  if (status === "active") return <Loader2 size={18} className="shrink-0 animate-spin text-accent" aria-hidden />;
  return <span className="h-5 w-5 shrink-0 rounded-full border border-border" aria-hidden />;
}

// ---- Stage ------------------------------------------------------------------

function PhaseLabel({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-hover"
      aria-live="polite"
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
      {children}
    </span>
  );
}

export function ScanLine({ reduceMotion, durationS }: { reduceMotion: boolean; durationS: number }) {
  if (reduceMotion) return null;
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-accent/25 to-transparent"
      initial={{ top: "-15%" }}
      animate={{ top: "100%" }}
      transition={{ duration: durationS, ease: "easeInOut" }}
    >
      <div className="absolute inset-x-0 top-1/2 h-px bg-accent/70" />
    </motion.div>
  );
}

export function Corners() {
  const c = "absolute h-5 w-5 border-accent";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-3">
      <span className={`${c} left-0 top-0 rounded-tl-md border-l-2 border-t-2`} />
      <span className={`${c} right-0 top-0 rounded-tr-md border-r-2 border-t-2`} />
      <span className={`${c} bottom-0 left-0 rounded-bl-md border-b-2 border-l-2`} />
      <span className={`${c} bottom-0 right-0 rounded-br-md border-b-2 border-r-2`} />
    </div>
  );
}

function Stage({
  phase,
  photos,
  livePhotos,
  srcOf,
  title,
  descriptionLines,
  fromScreenshots,
  unavailable,
  photosPending,
  loadingPhotos,
  reduceMotion,
  onPhotoLoad,
  onPhotoError,
}: {
  photosPending: boolean;
  /** Photos still worth loading: a photo that failed twice is never requested again. */
  loadingPhotos: Photo[];
  phase: ImmersivePhase;
  photos: Photo[];
  livePhotos: Photo[];
  srcOf: (p: Photo) => string;
  title: string | null;
  descriptionLines: string[];
  fromScreenshots: boolean;
  unavailable: boolean;
  reduceMotion: boolean;
  onPhotoLoad: (p: Photo) => void;
  onPhotoError: (p: Photo) => void;
}) {
  const fade = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -8 } };
  const stageKey = phase.kind === "photo" ? `photo-${phase.index}` : phase.kind;
  // Every photo stays mounted (hidden) so it loads once and its load/error is
  // known even before its turn: the gallery then never shows a broken frame.
  const galleryPhoto = phase.kind === "photo" ? photos[phase.index] : null;
  const galleryLive = galleryPhoto && livePhotos.includes(galleryPhoto) ? galleryPhoto : livePhotos[0] ?? null;

  return (
    <div className="relative mx-auto w-full max-w-md">
      <div className="hidden" aria-hidden>
        {loadingPhotos.map((p) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${p.key}-${srcOf(p)}`}
            src={srcOf(p)}
            alt=""
            referrerPolicy="no-referrer"
            onLoad={() => onPhotoLoad(p)}
            onError={() => onPhotoError(p)}
          />
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={stageKey} {...fade} transition={{ duration: reduceMotion ? 0.2 : 0.45 }}>
          {phase.kind === "photo" && galleryLive && (
            <div>
              <PhaseLabel>Lecture de tes photos</PhaseLabel>
              <div className="relative mt-4 overflow-hidden rounded-[var(--radius-lg)] border border-border bg-background-alt shadow-[0_20px_50px_-28px_rgba(28,26,23,0.45)]">
                <motion.img
                  src={srcOf(galleryLive)}
                  alt={`Photo ${photos.indexOf(galleryLive) + 1} de ton annonce`}
                  referrerPolicy="no-referrer"
                  className="aspect-[4/3] w-full object-cover"
                  initial={reduceMotion ? false : { scale: 1 }}
                  animate={reduceMotion ? undefined : { scale: 1.05 }}
                  transition={{ duration: PHOTO_MS / 1000, ease: "linear" }}
                />
                <Corners />
                <ScanLine reduceMotion={reduceMotion} durationS={(PHOTO_MS / 1000) * 0.8} />
              </div>
              <Thumbnails photos={photos} livePhotos={livePhotos} current={galleryLive} srcOf={srcOf} />
            </div>
          )}

          {phase.kind === "photo" && !galleryLive &&
            (photosPending ? (
              <FetchingCard reduceMotion={reduceMotion} label="Chargement des photos…" />
            ) : (
              <NoListingCard unavailable={unavailable} fromScreenshots={fromScreenshots} reduceMotion={reduceMotion} />
            ))}

          {phase.kind === "title" && title && (
            <div>
              <PhaseLabel>Lecture de ton titre…</PhaseLabel>
              <div className="card relative mt-4 overflow-hidden px-6 py-7 text-left">
                {/* Reading sweep, drawn behind the text so it never washes it out. */}
                {!reduceMotion && (
                  <motion.div
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-accent-soft to-transparent"
                    initial={{ left: "-35%" }}
                    animate={{ left: "110%" }}
                    transition={{ duration: 1.6, delay: 2.4, ease: "easeInOut" }}
                  />
                )}
                <div className="relative">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-2">Titre de ton annonce</p>
                  <TypedTitle title={title} reduceMotion={reduceMotion} />
                </div>
              </div>
            </div>
          )}

          {phase.kind === "description" && descriptionLines.length > 0 && (
            <div>
              <PhaseLabel>Lecture de ta description</PhaseLabel>
              <div className="card mt-4 space-y-2 px-5 py-6 text-left">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-2">Extrait de ta description</p>
                {descriptionLines.map((line, i) => (
                  <motion.p
                    key={i}
                    className="rounded-lg border-l-2 border-transparent px-3 py-1.5 text-sm leading-relaxed text-foreground"
                    initial={reduceMotion ? { opacity: 1 } : { opacity: 0.3 }}
                    animate={
                      reduceMotion
                        ? { opacity: 1 }
                        : {
                            opacity: [0.3, 1, 1],
                            backgroundColor: ["rgba(251,233,223,0)", "rgba(251,233,223,1)", "rgba(251,233,223,0)"],
                            borderLeftColor: ["rgba(217,103,63,0)", "rgba(217,103,63,1)", "rgba(217,103,63,0.25)"],
                          }
                    }
                    transition={{ duration: DESCRIPTION_LINE_MS / 1000 + 0.4, delay: (i * DESCRIPTION_LINE_MS) / 1000, times: [0, 0.35, 1] }}
                  >
                    {line}
                  </motion.p>
                ))}
              </div>
            </div>
          )}

          {phase.kind === "overview" && livePhotos.length > 0 && (
            <div>
              <PhaseLabel>Vue d&apos;ensemble de ton annonce</PhaseLabel>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {livePhotos.slice(0, MAX_GALLERY_PHOTOS).map((p, i) => (
                  <motion.div
                    key={p.key}
                    className="relative overflow-hidden rounded-[var(--radius-sm)] border-2 border-transparent"
                    animate={reduceMotion ? undefined : { borderColor: ["rgba(217,103,63,0)", "rgba(217,103,63,1)", "rgba(217,103,63,0)"] }}
                    transition={{ duration: 1.1, delay: i * 0.9 }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={srcOf(p)} alt="" referrerPolicy="no-referrer" className="aspect-square w-full object-cover" />
                  </motion.div>
                ))}
              </div>
              {title && <p className="mt-4 line-clamp-2 text-sm font-medium text-foreground">{title}</p>}
            </div>
          )}

          {(phase.kind === "ai" || (phase.kind === "overview" && livePhotos.length === 0)) && (
            <AiCard
              livePhotos={livePhotos}
              srcOf={srcOf}
              title={title}
              fromScreenshots={fromScreenshots}
              unavailable={unavailable}
              reduceMotion={reduceMotion}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Thumbnails({
  photos,
  livePhotos,
  current,
  srcOf,
}: {
  photos: Photo[];
  livePhotos: Photo[];
  current: Photo;
  srcOf: (p: Photo) => string;
}) {
  if (livePhotos.length < 2) return null;
  return (
    <div className="mt-3 flex justify-center gap-1.5" aria-hidden>
      {photos.slice(0, MAX_GALLERY_PHOTOS).map((p) =>
        livePhotos.includes(p) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={p.key}
            src={srcOf(p)}
            alt=""
            referrerPolicy="no-referrer"
            className={`h-10 w-12 rounded-md object-cover transition-all duration-300 ${
              p === current ? "opacity-100 ring-2 ring-accent ring-offset-2 ring-offset-background" : "opacity-45"
            }`}
          />
        ) : null
      )}
    </div>
  );
}

function TypedTitle({ title, reduceMotion }: { title: string; reduceMotion: boolean }) {
  if (reduceMotion) {
    return <p className="mt-2 line-clamp-3 text-xl font-semibold leading-snug text-foreground">{title}</p>;
  }
  // Typed in at most ~2.2 s whatever its length.
  const perChar = Math.min(0.035, 2.2 / Math.max(1, title.length));
  return (
    <p className="mt-2 line-clamp-3 text-xl font-semibold leading-snug text-foreground" aria-label={title}>
      {Array.from(title).map((ch, i) => (
        <motion.span key={i} aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * perChar, duration: 0.05 }}>
          {ch}
        </motion.span>
      ))}
      <motion.span
        aria-hidden
        className="ml-0.5 inline-block h-5 w-0.5 translate-y-0.5 bg-accent"
        animate={{ opacity: [1, 0, 1] }}
        transition={{ duration: 0.9, repeat: Infinity }}
      />
    </p>
  );
}

function AiCard({
  livePhotos,
  srcOf,
  title,
  fromScreenshots,
  unavailable,
  reduceMotion,
}: {
  livePhotos: Photo[];
  srcOf: (p: Photo) => string;
  title: string | null;
  fromScreenshots: boolean;
  unavailable: boolean;
  reduceMotion: boolean;
}) {
  if (livePhotos.length === 0 && !title) {
    return <NoListingCard unavailable={unavailable} fromScreenshots={fromScreenshots} reduceMotion={reduceMotion} />;
  }
  return (
    <div>
      <PhaseLabel>Optimisation en cours</PhaseLabel>
      <div className="card relative mt-4 overflow-hidden p-4 text-left">
        <div className="flex gap-4">
          {livePhotos[0] && (
            <div className="relative w-28 shrink-0 overflow-hidden rounded-[var(--radius-sm)] sm:w-36">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={srcOf(livePhotos[0])} alt="" referrerPolicy="no-referrer" className="aspect-[4/3] w-full object-cover" />
              {!reduceMotion && (
                <motion.div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                  initial={{ x: "-100%" }}
                  animate={{ x: "100%" }}
                  transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 0.8 }}
                />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1">
            {title && <p className="line-clamp-2 text-sm font-semibold text-foreground">{title}</p>}
            <div className="mt-3 space-y-2" aria-hidden>
              {[0.9, 0.7, 0.8].map((w, i) => (
                <motion.div
                  key={i}
                  className="h-2 rounded-full bg-background-alt"
                  style={{ width: `${w * 100}%` }}
                  animate={reduceMotion ? undefined : { opacity: [0.5, 1, 0.5] }}
                  transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.25 }}
                />
              ))}
            </div>
          </div>
        </div>
        {livePhotos.length > 1 && (
          <div className="mt-3 flex gap-1.5" aria-hidden>
            {livePhotos.slice(1, MAX_GALLERY_PHOTOS).map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p.key} src={srcOf(p)} alt="" referrerPolicy="no-referrer" className="h-9 w-11 rounded-md object-cover opacity-70" />
            ))}
          </div>
        )}
      </div>
      <p className="mx-auto mt-4 max-w-sm text-sm text-muted">
        {fromScreenshots
          ? "GuestMirror lit tes captures, réécrit ton titre et ta description et choisit l'ordre de tes photos."
          : "GuestMirror réécrit ton titre et ta description et choisit l'ordre de tes photos."}
      </p>
    </div>
  );
}

function NoListingCard({
  unavailable,
  fromScreenshots,
  reduceMotion,
}: {
  unavailable: boolean;
  fromScreenshots: boolean;
  reduceMotion: boolean;
}) {
  return (
    <div>
      <PhaseLabel>Optimisation en cours</PhaseLabel>
      <div className="card relative mt-4 flex h-44 items-center justify-center overflow-hidden">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-soft">
          <Home size={30} className="text-accent" aria-hidden />
        </span>
        <ScanLine reduceMotion={reduceMotion} durationS={2.4} />
      </div>
      <p className="mx-auto mt-4 max-w-sm text-sm text-muted">
        {unavailable
          ? "Ton annonce n'a pas pu être affichée ici, mais la transformation continue."
          : fromScreenshots
            ? "GuestMirror transforme ton annonce à partir de tes captures."
            : "GuestMirror transforme ton annonce."}
      </p>
    </div>
  );
}

function FetchingCard({ reduceMotion, label = "Récupération de ton annonce…" }: { reduceMotion: boolean; label?: string }) {
  return (
    <div>
      <PhaseLabel>{label}</PhaseLabel>
      <div className="card relative mt-4 overflow-hidden p-4 text-left" aria-hidden>
        <div className="aspect-[4/3] w-full rounded-[var(--radius-sm)] bg-background-alt" />
        <div className="mt-4 h-3 w-3/4 rounded-full bg-background-alt" />
        <div className="mt-2 h-3 w-1/2 rounded-full bg-background-alt" />
        {!reduceMotion && (
          <motion.div
            className="absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent"
            initial={{ x: "-100%" }}
            animate={{ x: "100%" }}
            transition={{ duration: 1.4, repeat: Infinity }}
          />
        )}
      </div>
    </div>
  );
}

function SuccessBeat({ photo, reduceMotion, label }: { photo: string | null; reduceMotion: boolean; label: string }) {
  return (
    <motion.div
      className="flex flex-col items-center"
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
      role="status"
    >
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt=""
          referrerPolicy="no-referrer"
          className="aspect-[4/3] w-full max-w-[220px] rounded-[var(--radius-md)] border border-border object-cover"
        />
      )}
      <span className="mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-score-high/10">
        <Check size={24} className="text-score-high" />
      </span>
      <p className="mt-3 text-lg font-semibold text-foreground">{label}</p>
    </motion.div>
  );
}

// ---- Full-page layout (transformation wording) -------------------------------

/** Share of the steps really finished (see `progress`); a soft sheen shows it is still running, never a fake value. */
function ProgressBar({ value, running, reduceMotion }: { value: number; running: boolean; reduceMotion: boolean }) {
  const pct = Math.round(value * 100);
  return (
    <div
      className="relative mx-auto mt-5 h-2 w-full overflow-hidden rounded-full bg-foreground/[0.07] sm:mt-6"
      role="progressbar"
      aria-label="Étapes terminées"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <div
        className="absolute inset-y-0 left-0 overflow-hidden rounded-full bg-gradient-to-r from-[#d0582f] to-[#e8875c] transition-[width] duration-700 ease-out"
        style={{ width: `${pct}%` }}
      >
        {running && !reduceMotion && (
          <motion.span
            aria-hidden
            className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent"
            initial={{ left: "-35%" }}
            animate={{ left: "110%" }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          />
        )}
      </div>
    </div>
  );
}

const PANEL = "rounded-[var(--radius-lg)] border border-border bg-card p-4 text-left shadow-[0_24px_50px_-40px_rgba(21,18,14,0.45)] sm:p-5";
const SHOWCASE_MS = 3200;

/** The visitor's real listing: their photos (one large, two small, the large one changing) and their real title. */
function ListingPanel({
  livePhotos,
  srcOf,
  title,
  fetching,
  photosPending,
  unavailable,
  fromScreenshots,
  reduceMotion,
}: {
  livePhotos: Photo[];
  srcOf: (p: Photo) => string;
  title: string | null;
  fetching: boolean;
  photosPending: boolean;
  unavailable: boolean;
  fromScreenshots: boolean;
  reduceMotion: boolean;
}) {
  const [turn, setTurn] = useState(0);
  const n = livePhotos.length;
  useEffect(() => {
    if (n < 2 || reduceMotion) return;
    const t = setInterval(() => setTurn((i) => i + 1), SHOWCASE_MS);
    return () => clearInterval(t);
  }, [n, reduceMotion]);

  const label = fromScreenshots ? "Avant · tes captures" : "Avant · ton annonce actuelle";
  if (n === 0) {
    return (
      <section className={PANEL} aria-label={label}>
        <p className="text-[13.5px] font-medium text-muted">{label}</p>
        {fetching || photosPending ? (
          <div className="relative mt-3 overflow-hidden" aria-hidden>
            <div className="aspect-[16/10] w-full rounded-[var(--radius-md)] bg-background-alt" />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="aspect-[4/3] rounded-[var(--radius-md)] bg-background-alt" />
              <div className="aspect-[4/3] rounded-[var(--radius-md)] bg-background-alt" />
            </div>
            {!reduceMotion && (
              <motion.div
                className="absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent"
                initial={{ x: "-100%" }}
                animate={{ x: "100%" }}
                transition={{ duration: 1.4, repeat: Infinity }}
              />
            )}
          </div>
        ) : (
          <div className="relative mt-3 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-[var(--radius-md)] bg-background-alt">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-soft">
              <Home size={30} className="text-accent" aria-hidden />
            </span>
            <ScanLine reduceMotion={reduceMotion} durationS={2.4} />
          </div>
        )}
        <p className="mt-3 text-[14px] text-muted">
          {fetching || photosPending
            ? "Récupération de ton annonce…"
            : unavailable
              ? "Ton annonce n'a pas pu être affichée ici, mais la transformation continue."
              : "GuestMirror transforme ton annonce à partir de tes captures."}
        </p>
      </section>
    );
  }

  const big = livePhotos[turn % n];
  const small = n > 1 ? [1, 2].map((k) => livePhotos[(turn + k) % n]).filter((p, i, a) => p !== big && a.indexOf(p) === i) : [];
  return (
    <section className={PANEL} aria-label={label}>
      <p className="text-[13.5px] font-medium text-muted">{label}</p>
      <div className="relative mt-3 aspect-[16/10] overflow-hidden rounded-[var(--radius-md)] bg-background-alt lg:aspect-[16/9]">
        <AnimatePresence initial={false}>
          <motion.img
            key={big.key}
            src={srcOf(big)}
            alt="Photo de ton annonce"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.2 : 0.6 }}
          />
        </AnimatePresence>
        <ScanLine key={`scan-${turn}`} reduceMotion={reduceMotion} durationS={(SHOWCASE_MS / 1000) * 0.85} />
      </div>
      {small.length > 0 && (
        <div className={`mt-2 grid gap-2 ${small.length > 1 ? "grid-cols-2" : "grid-cols-1"}`} aria-hidden>
          {small.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.key} src={srcOf(p)} alt="" referrerPolicy="no-referrer" className="aspect-[4/3] w-full rounded-[var(--radius-md)] object-cover lg:aspect-[16/9]" />
          ))}
        </div>
      )}
      {title && <p className="mt-3 line-clamp-2 text-[15px] font-medium leading-snug text-foreground">{title}</p>}
    </section>
  );
}

/**
 * What the reveal will show, before it exists: the three parts being written, as placeholders that say so. No
 * content, no fake "after" photo, no progress: they stay "en préparation" until the reveal replaces the page.
 */
function AfterTeaser({ reduceMotion }: { reduceMotion: boolean }) {
  const rows = [
    { label: "Nouveau titre", lines: ["w-4/5"] },
    { label: "Nouvelle description", lines: ["w-full", "w-11/12", "w-3/5"] },
    { label: "Nouvel ordre des photos", lines: [] as string[], tiles: true },
  ];
  return (
    <section className={`${PANEL} relative overflow-hidden`} aria-label="Ta nouvelle annonce, en préparation">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13.5px] font-medium text-accent-hover">Après · ta nouvelle annonce</p>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[11.5px] font-semibold text-accent-hover">
          <span className={`h-1.5 w-1.5 rounded-full bg-accent ${reduceMotion ? "" : "animate-pulse"}`} aria-hidden />
          en préparation
        </span>
      </div>
      <div className="mt-3 space-y-3.5" aria-hidden>
        {rows.map((r) => (
          <div key={r.label}>
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted-2">{r.label}</p>
            {r.tiles ? (
              <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="relative aspect-square overflow-hidden rounded-[var(--radius-sm)] bg-background-alt">
                    <span className="absolute left-1 top-1 text-[10px] font-semibold text-muted-2">{i + 1}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-1.5 space-y-1.5">
                {r.lines.map((w, i) => (
                  <div key={i} className={`h-2.5 rounded-full bg-background-alt ${w}`} />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {!reduceMotion && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent"
          initial={{ x: "-100%" }}
          animate={{ x: "100%" }}
          transition={{ duration: 2.2, repeat: Infinity, repeatDelay: 1.2, ease: "easeInOut" }}
        />
      )}
      <p className="relative mt-3 text-[13px] text-muted">Tu la découvriras dès la fin de la transformation, à côté de ton annonce actuelle.</p>
    </section>
  );
}

/** End of the transformation: the real cover photo and the way to the result (the same short beat hands off by itself). */
function Reveal({ photo, title, reduceMotion, onOpen }: { photo: string | null; title: string | null; reduceMotion: boolean; onOpen: () => void }) {
  return (
    <motion.div
      className="mx-auto mt-6 flex max-w-md flex-col items-center text-center"
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      role="status"
    >
      <div className="relative w-full">
        <div aria-hidden className="pointer-events-none absolute inset-[-12%] -z-10 bg-[radial-gradient(closest-side,rgba(255,160,120,0.4),transparent)]" />
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" referrerPolicy="no-referrer" className="aspect-[4/3] w-full rounded-[var(--radius-lg)] border border-accent/40 object-cover shadow-[0_30px_60px_-30px_rgba(217,103,63,0.6)]" />
        ) : (
          <div className="flex aspect-[4/3] w-full items-center justify-center rounded-[var(--radius-lg)] bg-accent-soft">
            <Sparkles size={34} className="text-accent" aria-hidden />
          </div>
        )}
        <span className="absolute -bottom-5 left-1/2 flex h-11 w-11 -translate-x-1/2 items-center justify-center rounded-full bg-score-high text-white shadow-lg">
          <Check size={22} strokeWidth={3} />
        </span>
      </div>
      {title && <p className="mt-8 line-clamp-1 text-[13.5px] text-muted">{title}</p>}
      <button
        type="button"
        onClick={onOpen}
        className={`btn-sheen ${title ? "mt-3" : "mt-8"} inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-6 py-3.5 text-[15px] font-semibold text-accent-foreground shadow-[0_14px_30px_-12px_rgba(217,103,63,0.8)] transition-colors hover:bg-accent-hover sm:w-auto`}
      >
        Découvrir ma nouvelle annonce <ArrowRight size={17} />
      </button>
    </motion.div>
  );
}
