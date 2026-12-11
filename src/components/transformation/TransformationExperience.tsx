"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preload as preloadResource } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, ChevronRight, Columns2, FastForward, Image as ImageIcon, Loader2, Lock, Maximize2, PenLine, RotateCcw, Rows3, Sparkles, Type, X } from "lucide-react";
import { track } from "@/lib/analytics";
import { setHeaderAction, useStudioCounts } from "@/lib/transformationStore";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";
import { TRANSFORMATION_LAYOUT, type Transformation, type TxChange, type TxChangeKind, type TxPhoto } from "@/lib/transformation";
import { ListingPreview, changeNumber, reached, type RevealPhase, type Side } from "./ListingPreview";
import { ContentStudio } from "./ContentStudio";
import { PhotoStudio, studioUrl } from "./PhotoStudio";
import { TransformationUnlockStrip } from "./TransformationPaywall";

// GuestMirror 3.0 result (result_version transformation_v1). Order of the
// page, owner's brief: 1. discover the optimised listing, 2. see the
// differences, 3. understand why, 4. unlock, 5. apply. The diagnostic is
// rendered after this block by the server page, as the reasons.
// Receives only what lib/transformation.ts built for this viewer (locked:
// the free boundary is applied there, not here).

const KIND_ICON: Record<TxChangeKind, typeof ImageIcon> = { cover: ImageIcon, order: Rows3, title: Type, description: PenLine };
const UNLOCK_TARGET = "tx-unlock";
const AUTOPLAY_KEY = "gm_tx_autoplay";

/**
 * Resolves true once every image is loaded AND decoded (ready to paint: no half-drawn beige tile when a step
 * starts), false after `timeoutMs`. A failed image resolves too: its tile falls back to the original.
 */
function preload(urls: string[], timeoutMs: number): Promise<boolean> {
  const all = Promise.all(
    urls.map(
      (u) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (typeof img.decode === "function") img.decode().then(resolve, resolve);
            else resolve();
          };
          img.onerror = () => resolve();
          img.src = u;
        })
    )
  ).then(() => true);
  return Promise.race([all, new Promise<boolean>((r) => window.setTimeout(() => r(false), timeoutMs))]);
}

export function scrollToUnlock() {
  const el = document.getElementById(UNLOCK_TARGET) ?? document.getElementById("verify-access");
  if (!el) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

export function TransformationExperience({
  tx,
  analysisId,
  pro = false,
  canUnlock,
  studio = false,
  unlockPrice,
  score,
  unlockStrip,
}: {
  tx: Transformation;
  analysisId: string;
  pro?: boolean;
  /** A purchase is possible on this page (no Conciergerie credit, not unlocked). */
  canUnlock: boolean;
  /** Photo studio prototype on (PHOTO_STUDIO=1): retouched photos on the optimised side. */
  studio?: boolean;
  /** Price of the purchase ("7,90 €"), for the secondary buttons (same offer as the paywall). */
  unlockPrice?: string;
  /** Today's score of the CURRENT listing and how many points need attention (never a projected score). */
  score?: { value: number; attention: number | null } | null;
  /** Locked report: the first purchase button, right under the listing preview (same purchase as the paywall). */
  unlockStrip?: { summary: string; inputMethod?: string } | null;
}) {
  const studioCounts = useStudioCounts();
  const [side, setSide] = useState<Side>("after");
  const [split, setSplit] = useState(false);
  const [active, setActive] = useState<TxChange | null>(null);
  const [photo, setPhoto] = useState<{ p: TxPhoto; side: Side } | null>(null);
  const [present, setPresent] = useState(false);
  const reduce = useReducedMotion();
  // Reveal (iteration 3), 8 to 10 s, one step at a time: current listing -> photos retouched (studio on) -> new
  // order and cover -> title rewritten -> optimised listing, the cover slider sweeping before/after. Plays once per
  // report and browser session; "Passer" skips it, "Rejouer" plays it again (what a host films), and automatic play
  // can be switched off (remembered on this device). Reduced motion: static page. `run` counts plays.
  // Server render starts on the current listing (a first visit plays the reveal: no flash of the end state); the
  // browser jumps straight to the optimised listing when the reveal is not played.
  const [phase, setPhase] = useState<RevealPhase>("before");
  // The host's own photos are decoded: until then the card is veiled ("Chargement de ton annonce…") and nothing
  // moves, never a reveal starting on empty photo slots (slow phone network, cold cache).
  const [photosReady, setPhotosReady] = useState(false);
  const [run, setRun] = useState(0);
  const [autoplay, setAutoplay] = useState(true);
  const token = useRef(0);
  const hasCoverOrOrder = tx.changes.some((c) => c.kind === "cover" || c.kind === "order");
  const hasTitle = tx.changes.some((c) => c.kind === "title") && Boolean(tx.after.title) && tx.after.title !== tx.before.title;
  const hasDescription = tx.changes.some((c) => c.kind === "description") && Boolean(tx.after.description);
  // Locked report: the one photo the server serves full size (lib/studioShowcase.ts); the others only as small
  // tiles. undefined = not known yet, null = none. Unlocked: every photo.
  const [showcase, setShowcase] = useState<number | null | undefined>(tx.locked ? undefined : null);
  const showcaseReady = useRef<Promise<number | null> | null>(null);
  const loadShowcase = useCallback(() => {
    if (!tx.locked || !studio) return Promise.resolve(null);
    showcaseReady.current ??= fetch(`/api/photo-studio/${analysisId}/showcase`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (typeof j?.n === "number" ? (j.n as number) : null))
      .catch(() => null)
      .then((n) => {
        setShowcase(n);
        return n;
      });
    return showcaseReady.current;
  }, [tx.locked, studio, analysisId]);
  // Locked report: ONE interactive comparator, in the photo studio (its showcase photo). The cover of the preview is
  // never a second copy of it. Unlocked: the cover compares itself, the studio shows every photo.
  const comparable = useCallback(() => !tx.locked, [tx.locked]);
  // The retouched file of a photo on the listing. Locked: the new cover at screen size, every other photo as a
  // 400 px thumbnail (what the API serves before payment). The showcase photo is shown large in the studio only,
  // so the listing never waits for it.
  const retouchedUrl = useCallback(
    (p: TxPhoto, small?: boolean) =>
      tx.locked && p.n !== tx.after.cover?.n ? studioUrl(analysisId, p, { thumb: true }) : studioUrl(analysisId, p, { small }),
    [analysisId, tx.locked, tx.after.cover?.n]
  );
  // What the retouch step shows: both covers (current, then new), the other tiles small.
  const revealImages = useCallback(() => {
    const covers = [tx.before.gallery[0], tx.after.gallery[0]].filter(Boolean) as TxPhoto[];
    const tiles = [...tx.before.gallery.slice(1, 6), ...tx.after.gallery.slice(1, 6)];
    const urls = [...covers.map((p) => retouchedUrl(p, false)), ...tiles.map((p) => retouchedUrl(p, true))];
    return [...new Set(urls)];
  }, [tx, retouchedUrl]);
  // Locked report: the protected gallery's degraded tiles (same selection as ListingPreview), fetched up front.
  const blurUrl = useCallback((p: TxPhoto) => `/api/tx-preview/${analysisId}/${p.n}`, [analysisId]);
  const blurImages = useMemo(
    () => (tx.after.orderLocked ? tx.before.gallery.filter((p) => p.n !== tx.after.cover?.n).slice(0, 4).map(blurUrl) : []),
    [tx, blurUrl]
  );
  const play = useCallback(async () => {
    const me = ++token.current;
    setSide("after");
    setSplit(false);
    setPhase("before");
    setRun((r) => r + 1);
    track("transformation_reveal_started", { analysisId, locked: tx.locked });
    const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
    const alive = () => token.current === me;
    // Never stuck on a step (a tab in the background, a slow network): the end state after 25 s whatever happens.
    window.setTimeout(() => {
      if (alive()) setPhase("done");
    }, 25000);
    // The retouched photos are fetched now, in parallel (not after the showcase answer: the listing's retouched
    // files do not depend on it); the retouch step is skipped if they are still not there.
    const ready = studio ? preload(revealImages(), 5000) : Promise.resolve(false);
    // The protected gallery's tiles (server-made) are only needed at the "photos" step.
    const tilesReady = blurImages.length ? preload(blurImages, 6000) : Promise.resolve(true);
    // The host's own photos (the current listing, the new cover) are decoded before anything moves: the clock of
    // the reveal starts when they are on screen (at most 6 s of veil).
    const originals = [...new Set([...tx.before.gallery.slice(0, 6), ...tx.after.gallery.slice(0, 1)].map((p) => p.url))];
    await preload(originals, 6000);
    if (!alive()) return;
    setPhotosReady(true);
    // The current listing, photos on screen, for 1.2 s at least.
    const [loaded] = await Promise.all([ready, wait(1200)]);
    if (!alive()) return;
    if (loaded) {
      setPhase("retouch");
      await wait(1800);
      if (!alive()) return;
    }
    if (hasCoverOrOrder) {
      await tilesReady;
      if (!alive()) return;
      setPhase("photos");
      await wait(1500);
      if (!alive()) return;
    }
    if (hasTitle) {
      setPhase("title");
      await wait(1700);
      if (!alive()) return;
    }
    if (hasDescription) {
      setPhase("description");
      await wait(1500);
      if (!alive()) return;
    }
    setPhase("done");
    track("transformation_reveal_completed", { analysisId, locked: tx.locked });
  }, [studio, revealImages, blurImages, hasCoverOrOrder, hasTitle, hasDescription, analysisId, tx]);
  // The visitor acted before the reveal started (Passer, a side chosen): it must not start after that.
  const tookOver = useRef(false);
  const skip = () => {
    tookOver.current = true;
    token.current++;
    setPhase("done");
    track("transformation_reveal_skipped", { analysisId });
  };
  // The showcase is also needed when the reveal does not play (seen, switched off, reduced motion).
  useEffect(() => {
    void loadShowcase();
  }, [loadShowcase]);
  // The latest play() without re-running the start effect: data arriving during the reveal (the showcase photo,
  // the reduced-motion preference) used to re-run it, which cancelled the reveal in flight and jumped to the end.
  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  }, [play]);
  useEffect(() => {
    // Storage only exists in the browser: decided after hydration, on the next frame. Once per report.
    const key = `gm_tx_revealed_${analysisId}`;
    let seen = false;
    let off = false;
    try {
      seen = Boolean(sessionStorage.getItem(key));
      off = localStorage.getItem(AUTOPLAY_KEY) === "off";
    } catch {}
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const frame = requestAnimationFrame(() => {
      if (off) setAutoplay(false);
      if (seen || off || reducedMotion || tookOver.current) {
        setPhase("done");
        return;
      }
      void playRef.current();
      try {
        sessionStorage.setItem(key, "1");
      } catch {}
    });
    return () => {
      cancelAnimationFrame(frame);
      // Invalidates a reveal in flight (the token is a counter, not a DOM node).
      // eslint-disable-next-line react-hooks/exhaustive-deps
      token.current++;
    };
  }, [analysisId]);
  const toggleAutoplay = () => {
    const next = !autoplay;
    setAutoplay(next);
    try {
      if (next) localStorage.removeItem(AUTOPLAY_KEY);
      else localStorage.setItem(AUTOPLAY_KEY, "off");
    } catch {}
    track("transformation_autoplay_changed", { analysisId, autoplay: next });
  };
  const playing = phase !== "done";
  const steps: RevealPhase[] = [
    "before",
    ...(studio ? (["retouch"] as const) : []),
    ...(hasCoverOrOrder ? (["photos"] as const) : []),
    ...(hasTitle ? (["title"] as const) : []),
    ...(hasDescription ? (["description"] as const) : []),
    "done",
  ];
  const enhanced = studio ? (p: TxPhoto, small?: boolean) => retouchedUrl(p, small) : undefined;
  // Small retouched tiles requested from the HTML itself (<link rel="preload">), before the page is even
  // interactive: on a cold server they take 1 to 3 s, and the retouch step of the reveal needs them. (Full-size
  // previews wait for the showcase answer on a locked report.)
  // Normal priority: the host's own photos (in the HTML) come first, they open the reveal.
  if (studio) for (const u of revealImages()) preloadResource(u, { as: "image" });
  for (const u of blurImages) preloadResource(u, { as: "image" });

  // Locked report: the header's main button leads to THIS report's paywall ("Récupérer mon annonce").
  useEffect(() => {
    if (!canUnlock) return;
    setHeaderAction({
      label: "Récupérer mon annonce",
      shortLabel: "Récupérer",
      onClick: () => {
        track("transformation_unlock_clicked", { analysisId, from: "header" });
        scrollToUnlock();
      },
    });
    return () => setHeaderAction(null);
  }, [canUnlock, analysisId]);

  const ref = useInViewOnce<HTMLElement>(() => {
    track("transformation_viewed", {
      analysisId,
      layout: TRANSFORMATION_LAYOUT,
      locked: tx.locked,
      pro,
      changes: tx.changes.map((c) => c.kind).join(","),
      photos: tx.photosAnalysed,
      has_before_description: tx.before.description !== null,
      has_facts: Object.values(tx.facts).filter((v) => v !== null).length,
    });
  }, 0.2);

  // The toggle shows what the card shows: "Actuelle" while the reveal starts from the current listing.
  const shownSide: Side = playing && phase === "before" ? "before" : side;
  const choose = (next: Side, via: string) => {
    if (playing) {
      // Choosing a side during the reveal ends it on that side, never a toggle out of step with the card.
      tookOver.current = true;
      token.current++;
      setPhase("done");
      track("transformation_reveal_skipped", { analysisId, via: "toggle" });
    } else if (next === side) return;
    setSide(next);
    track("transformation_side_toggled", { analysisId, to: next, via });
  };
  const listingRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const replay = () => {
    // Played where it can be seen: the card is brought back on screen only if it is not already there.
    const el = listingRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > window.innerHeight * 0.6) {
        const header = 90;
        window.scrollTo({ top: window.scrollY + r.top - header - 70, behavior: reduce ? "auto" : "smooth" });
      }
    }
    void play();
    track("transformation_replayed", { analysisId });
  };
  const openChange = useCallback(
    (kind: TxChangeKind, via: string) => {
      const c = tx.changes.find((x) => x.kind === kind) ?? null;
      setActive(c);
      if (c) track("transformation_change_opened", { analysisId, kind, via, locked: tx.locked });
    },
    [tx, analysisId]
  );
  const openPhoto = (p: TxPhoto, s: Side) => {
    setPhoto({ p, side: s });
    track("transformation_photo_opened", { analysisId, side: s, photo: p.n });
  };
  // The protected gallery on screen, once per page (the preview remounts when the side changes).
  const galleryLockTracked = useRef(false);
  const galleryLockSeen = () => {
    if (galleryLockTracked.current) return;
    galleryLockTracked.current = true;
    track("transformation_gallery_lock_viewed", { analysisId, during_reveal: phase !== "done" });
  };
  const unlock = (from: string) => {
    track("transformation_unlock_clicked", { analysisId, from });
    setActive(null);
    scrollToUnlock();
  };

  // Keyboard: arrows switch sides, Esc closes sheets.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setActive(null);
        setPhoto(null);
        setPresent(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = (
    <div role="tablist" aria-label="Choisir la version de l'annonce" className="relative inline-flex rounded-full border border-border bg-card p-1 shadow-sm">
      {(["before", "after"] as const).map((s) => (
        <button
          key={s}
          role="tab"
          aria-selected={shownSide === s}
          onClick={() => choose(s, "toggle")}
          className={`relative z-10 rounded-full px-4 py-2 text-[14px] font-semibold transition-colors sm:px-5 ${shownSide === s ? "text-white" : "text-muted hover:text-foreground"}`}
        >
          {shownSide === s && (
            <motion.span
              layoutId="tx-toggle"
              className={`absolute inset-0 -z-10 rounded-full ${s === "after" ? "bg-accent" : "bg-foreground"}`}
              transition={{ type: "spring", stiffness: 500, damping: 40 }}
            />
          )}
          <span className="sm:hidden">{s === "before" ? "Actuelle" : "Optimisée"}</span>
          <span className="hidden sm:inline">{s === "before" ? "Mon annonce actuelle" : "Mon annonce optimisée"}</span>
        </button>
      ))}
    </div>
  );

  const preview = (s: Side, compact = false) => (
    <ListingPreview
      tx={tx}
      side={s}
      phase={s === "after" && !compact ? phase : "done"}
      sweep={s === "after" && !compact && run > 0}
      enhanced={enhanced}
      compact={compact}
      onChange={(k) => openChange(k, "marker")}
      onPhoto={openPhoto}
      onUnlock={canUnlock ? (from) => unlock(from) : undefined}
      onGalleryLockSeen={galleryLockSeen}
      onSliderUsed={() => track("photo_studio_slider_used", { analysisId, photo: tx.after.cover?.n ?? null, from: "cover" })}
      comparable={comparable}
      blurUrl={blurUrl}
    />
  );

  // What changed, as chips that light up while the reveal runs, in its order.
  const chips: { key: string; label: string; at: RevealPhase }[] = [
    ...(studio ? [{ key: "studio", label: "Photos retouchées", at: "retouch" as const }] : []),
    ...(tx.changes.some((c) => c.kind === "cover") ? [{ key: "cover", label: "Nouvelle couverture", at: "photos" as const }] : []),
    ...(tx.changes.some((c) => c.kind === "order") ? [{ key: "order", label: "Photos réordonnées", at: "photos" as const }] : []),
    ...(tx.changes.some((c) => c.kind === "title") ? [{ key: "title", label: "Titre réécrit", at: "title" as const }] : []),
    ...(tx.changes.some((c) => c.kind === "description") ? [{ key: "description", label: "Description réécrite", at: (hasDescription ? "description" : "done") as RevealPhase }] : []),
  ];
  const lit = (at: RevealPhase) => reached(phase, at);

  return (
    <section ref={ref} className="mx-auto max-w-5xl" aria-labelledby="tx-heading" data-transformation>
      {/* ---------------- Reveal heading (compact: the listing is the show) ---------------- */}
      <div className="text-center">
        <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-accent-hover">{pro ? "Annonce transformée par GuestMirror" : "Ton annonce, transformée par GuestMirror"}</p>
        <h1 id="tx-heading" className="mx-auto mt-2 max-w-2xl font-display text-[27px] font-semibold leading-[1.1] tracking-tight text-foreground sm:text-[38px]">
          {pro ? "Voici cette annonce, optimisée." : "Voici ton annonce, optimisée."}
        </h1>
        {score && (
          // Today's score of the listing as it is (the diagnostic below explains it). Never an "after" score.
          <p className="mx-auto mt-3 inline-flex items-center gap-2.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-left text-[13px] leading-tight text-muted sm:mt-4">
            <span className={`font-display text-[19px] font-semibold ${score.value >= 70 ? "text-score-high" : score.value >= 50 ? "text-score-mid" : "text-score-low"}`}>
              {score.value}
              <span className="text-[12px] font-normal text-muted">/100</span>
            </span>
            <span>
              <span className="font-semibold text-foreground">Score de ton annonce actuelle</span>
              {score.attention ? (
                <span className="block">
                  {score.attention} point{score.attention > 1 ? "s méritent" : " mérite"} ton attention
                </span>
              ) : null}
            </span>
          </p>
        )}
        <ul className="mx-auto mt-3 flex max-w-2xl flex-wrap justify-center gap-1.5 sm:mt-4 sm:gap-2" aria-label="Améliorations">
          {chips.map((c) => (
            <motion.li
              key={c.key}
              initial={false}
              animate={lit(c.at) ? { opacity: 1, scale: 1 } : { opacity: 0.35, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 420, damping: 26 }}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-semibold sm:px-3 sm:py-1.5 sm:text-[13px] ${
                lit(c.at) ? "bg-accent-soft text-accent-hover" : "bg-background-alt text-muted"
              }`}
            >
              {c.key === "studio" ? <Sparkles size={13} /> : <Check size={13} strokeWidth={3} />} {c.label}
            </motion.li>
          ))}
        </ul>
      </div>

      {/* ---------------- Controls ---------------- */}
      {/* Controls stay with the preview (not sticky: they used to float over the site header, the studio and the paywall). */}
      <div className="mt-4 flex items-center justify-center gap-2 sm:mt-5">
        {!split && toggle}
        {playing ? (
          <button
            type="button"
            onClick={skip}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2.5 text-[13.5px] font-semibold text-foreground shadow-sm hover:border-foreground/30"
            aria-label="Passer l'animation"
          >
            <FastForward size={15} /> Passer
          </button>
        ) : (
          <button
            type="button"
            onClick={replay}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2.5 text-[13.5px] font-semibold text-foreground shadow-sm hover:border-foreground/30"
            aria-label="Rejouer la transformation"
          >
            <RotateCcw size={15} /> <span className="hidden sm:inline">Rejouer</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setSplit((v) => !v);
            track("transformation_layout_changed", { analysisId, layout: split ? "single" : "split" });
          }}
          className="hidden items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-[13.5px] font-semibold text-foreground shadow-sm hover:border-foreground/30 lg:inline-flex"
          aria-pressed={split}
        >
          <Columns2 size={15} /> {split ? "Vue unique" : "Côte à côte"}
        </button>
        {pro && (
          <button
            type="button"
            onClick={() => {
              setPresent(true);
              track("transformation_presentation_opened", { analysisId });
            }}
            className="hidden items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-[13.5px] font-semibold text-foreground shadow-sm hover:border-foreground/30 sm:inline-flex"
          >
            <Maximize2 size={15} /> Mode présentation
          </button>
        )}
      </div>

      {/* ---------------- The listing ---------------- */}
      <div ref={listingRef} className="relative mt-5 sm:mt-6">
        {/* Steps of the reveal (a filmed reveal shows where it is going). */}
        {playing && run > 0 && photosReady && !split && (
          <div className="absolute -top-3 right-6 left-6 z-30 flex gap-1.5" aria-hidden>
            {steps.map((st) => (
              <span key={st} className="h-1 flex-1 overflow-hidden rounded-full bg-border">
                <motion.span
                  className="block h-full rounded-full bg-accent"
                  initial={false}
                  animate={{ width: reached(phase, st) ? "100%" : "0%" }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                />
              </span>
            ))}
          </div>
        )}
        {split ? (
          <div className="grid grid-cols-2 gap-6">
            <div>
              <p className="mb-3 text-center text-[13px] font-semibold uppercase tracking-[0.1em] text-muted">Mon annonce actuelle</p>
              {preview("before", true)}
            </div>
            <div>
              <p className="mb-3 text-center text-[13px] font-semibold uppercase tracking-[0.1em] text-accent-hover">Mon annonce optimisée</p>
              {preview("after", true)}
            </div>
          </div>
        ) : (
          <div
            onTouchStart={(e) => ((e.currentTarget as HTMLElement).dataset.x = String(e.touches[0]?.clientX ?? ""))}
            onTouchEnd={(e) => {
              const start = Number((e.currentTarget as HTMLElement).dataset.x);
              const end = e.changedTouches[0]?.clientX;
              // Swipe on the text part only (the photo strip scrolls itself).
              if (!Number.isFinite(start) || end == null || Math.abs(end - start) < 70) return;
              if ((e.target as HTMLElement).closest(".snap-x")) return;
              choose(end < start ? "after" : "before", "swipe");
            }}
          >
            <AnimatePresence>
              {playing && !photosReady && (
                <motion.div
                  key="tx-loading"
                  initial={false}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduce ? 0 : 0.35 }}
                  role="status"
                  className="absolute inset-0 z-20 flex items-start justify-center rounded-[28px] bg-background/70 pt-28 backdrop-blur-md sm:pt-40"
                >
                  <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-[13.5px] font-semibold text-foreground shadow-sm">
                    <Loader2 size={15} className="animate-spin text-accent" /> Chargement de ton annonce…
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={side}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
              >
                {preview(side)}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </div>

      <p className="mt-2.5 text-center text-[12.5px] text-muted-2">
        <button type="button" onClick={toggleAutoplay} className="underline underline-offset-4 hover:text-foreground" aria-pressed={!autoplay}>
          {autoplay ? "Désactiver l'animation automatique" : "Réactiver l'animation automatique"}
        </button>
      </p>

      {unlockStrip && (
        // Comes forward once the transformation is shown (dimmed while it plays, never hidden: it stays usable).
        <motion.div ref={stripRef} initial={false} animate={playing ? { opacity: 0.4, y: 6 } : { opacity: 1, y: 0 }} transition={{ duration: reduce ? 0 : 0.5, ease: "easeOut" }}>
          <TransformationUnlockStrip analysisId={analysisId} summary={unlockStrip.summary} inputMethod={unlockStrip.inputMethod} />
        </motion.div>
      )}
      {unlockStrip && unlockPrice && !playing && <StickyUnlock stripRef={stripRef} price={unlockPrice} onClick={() => unlock("sticky_mobile")} />}

      {/* ---------------- Photo studio (prototype) ---------------- */}
      {studio && <PhotoStudio tx={tx} analysisId={analysisId} showcase={showcase} onUnlock={canUnlock ? (from) => unlock(from) : undefined} unlockLabel={unlockPrice} />}

      {/* ---------------- What changed ---------------- */}
      <div className="mx-auto mt-10 max-w-3xl sm:mt-12">
        <h2 className="font-display text-[22px] font-semibold tracking-tight text-foreground sm:text-[26px]">Ce que GuestMirror a changé</h2>
        <ol className="mt-5 divide-y divide-border overflow-hidden rounded-[22px] border border-border bg-card">
          {tx.changes.map((c) => {
            const Icon = KIND_ICON[c.kind];
            const n = changeNumber(tx, c.kind);
            return (
              <li key={c.kind}>
                <button
                  type="button"
                  onClick={() => openChange(c.kind, "list")}
                  className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-background sm:px-6"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-bold text-white">{n}</span>
                  <Icon size={18} className="hidden shrink-0 text-muted sm:block" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15.5px] font-semibold text-foreground">{c.label}</span>
                    <span className="mt-0.5 block text-[14px] leading-snug text-muted">{c.summary}</span>
                  </span>
                  <span className="hidden shrink-0 text-[13px] font-semibold text-accent-hover sm:inline">Pourquoi ?</span>
                  <ChevronRight size={18} className="shrink-0 text-muted-2" />
                </button>
              </li>
            );
          })}
          {studio && (studioCounts === null || studioCounts.retouched > 0) && (
            <li>
              <button
                type="button"
                onClick={() => {
                  track("transformation_change_opened", { analysisId, kind: "retouch", via: "list", locked: tx.locked });
                  document.getElementById("tx-studio")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
                }}
                className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-background sm:px-6"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-bold text-white">{tx.changes.length + 1}</span>
                <Sparkles size={18} className="hidden shrink-0 text-muted sm:block" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15.5px] font-semibold text-foreground">Photos retouchées</span>
                  <span className="mt-0.5 block text-[14px] leading-snug text-muted">
                    {studioCounts
                      ? `${studioCounts.retouched === studioCounts.total ? `Tes ${studioCounts.total} photos` : `${studioCounts.retouched} de tes ${studioCounts.total} photos`} : lumière, couleurs et netteté corrigées. Rien n'est ajouté.`
                      : "Lumière, couleurs et netteté corrigées sur tes propres photos. Rien n'est ajouté."}
                  </span>
                </span>
                <span className="hidden shrink-0 text-[13px] font-semibold text-accent-hover sm:inline">Voir</span>
                <ChevronRight size={18} className="shrink-0 text-muted-2" />
              </button>
            </li>
          )}
        </ol>
      </div>

      {/* ---------------- Ready-to-publish content ---------------- */}
      {/* Locked: no repeated "to unlock" cards -- the paywall lists what the report contains. */}
      {!tx.locked && <ContentStudio tx={tx} analysisId={analysisId} pro={pro} onUnlock={canUnlock ? () => unlock("studio") : undefined} />}

      {/* ---------------- Change sheet ---------------- */}
      <AnimatePresence>
        {active && (
          <Sheet onClose={() => setActive(null)} label={active.label}>
            <ChangeDetail tx={tx} change={active} canUnlock={canUnlock} onUnlock={() => unlock("change_sheet")} />
          </Sheet>
        )}
        {photo && (
          <Sheet onClose={() => setPhoto(null)} label={`Photo ${photo.p.n}`} wide>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.p.url} alt={`Ta photo ${photo.p.n}`} className="max-h-[70vh] w-full rounded-2xl object-contain" />
            <div className="mt-4 flex flex-wrap items-center gap-3 text-[14px]">
              <span className="font-semibold text-foreground">Ta photo {photo.p.n}</span>
              {photo.p.galleryPosition && <span className="text-muted">aujourd&apos;hui en position {photo.p.galleryPosition} de ta galerie</span>}
              {photo.p.score !== null && (
                <span className={`rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${photo.p.weak ? "bg-score-low/10 text-score-low" : "bg-score-high/10 text-score-high"}`}>
                  {photo.p.score}/100
                </span>
              )}
            </div>
            {photo.p.note && <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{photo.p.note}</p>}
          </Sheet>
        )}
      </AnimatePresence>

      {/* ---------------- Presentation mode (Pro) ---------------- */}
      {present && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-background px-4 py-6 sm:px-10" role="dialog" aria-modal="true" aria-label="Mode présentation">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
            <p className="font-display text-[18px] font-semibold text-foreground">Avant / après</p>
            {toggle}
            <button type="button" onClick={() => setPresent(false)} className="rounded-full border border-border bg-card p-2.5" aria-label="Quitter le mode présentation">
              <X size={18} />
            </button>
          </div>
          <div className="mx-auto mt-6 max-w-6xl">
            <div className="hidden grid-cols-2 gap-6 lg:grid">
              {preview("before", true)}
              {preview("after", true)}
            </div>
            <div className="lg:hidden">{preview(side)}</div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Phones only: a discreet bar at the bottom once the first purchase button has scrolled away, hidden again when the
 * paywall itself is on screen (never two purchase buttons at once, never over the paywall). Leads to the paywall.
 */
function StickyUnlock({ stripRef, price, onClick }: { stripRef: React.RefObject<HTMLDivElement | null>; price: string; onClick: () => void }) {
  const [stripAbove, setStripAbove] = useState(false);
  const [paywallSeen, setPaywallSeen] = useState(false);
  useEffect(() => {
    // A scroll listener, not an IntersectionObserver: a fast fling can jump over the strip without it ever
    // intersecting, and the bar would then never show.
    let frame = 0;
    const measure = () => {
      frame = 0;
      const strip = stripRef.current?.getBoundingClientRect();
      const paywall = document.getElementById(UNLOCK_TARGET)?.getBoundingClientRect();
      setStripAbove(Boolean(strip && strip.bottom < 0));
      // Hidden from the paywall on, and while another purchase button of the page is on screen (one at a time).
      const otherOnScreen = [...document.querySelectorAll("[data-unlock-cta]")].some((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      });
      setPaywallSeen(Boolean(paywall && paywall.top < window.innerHeight) || otherOnScreen);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [stripRef]);
  const show = stripAbove && !paywallSeen;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: 80 }}
          animate={{ y: 0 }}
          exit={{ y: 80 }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:hidden"
        >
          <button type="button" onClick={onClick} className="flex w-full items-center justify-center rounded-full bg-accent px-5 py-3 text-[15px] font-semibold text-white">
            Récupérer mon annonce <span className="ml-1 whitespace-nowrap">— {price}</span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Sheet({ children, onClose, label, wide = false }: { children: React.ReactNode; onClose: () => void; label: string; wide?: boolean }) {
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <motion.div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-foreground/40 backdrop-blur-[2px] sm:items-center sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        initial={reduce ? false : { y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={reduce ? undefined : { y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 38 }}
        className={`relative max-h-[90vh] w-full overflow-y-auto rounded-t-[26px] bg-card p-6 shadow-2xl outline-none sm:rounded-[26px] sm:p-8 ${wide ? "sm:max-w-3xl" : "sm:max-w-xl"}`}
      >
        <button type="button" onClick={onClose} className="absolute top-4 right-4 rounded-full p-2 text-muted hover:bg-background" aria-label="Fermer">
          <X size={18} />
        </button>
        {children}
      </motion.div>
    </motion.div>
  );
}

function ChangeDetail({ tx, change, canUnlock, onUnlock }: { tx: Transformation; change: TxChange; canUnlock: boolean; onUnlock: () => void }) {
  const n = changeNumber(tx, change.kind);
  return (
    <div>
      <p className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-accent-hover">Modification {n}</p>
      <h3 className="mt-1 pr-8 font-display text-[24px] font-semibold tracking-tight text-foreground">{change.label}</h3>

      {/* Before / after of this element, side by side. */}
      <div className="mt-5 grid grid-cols-2 gap-3">
        {(["before", "after"] as const).map((s) => {
          const d = s === "after" ? tx.after : tx.before;
          return (
            <div key={s} className={`rounded-2xl border p-3 ${s === "after" ? "border-accent/40 bg-accent-soft/40" : "border-border bg-background"}`}>
              <p className={`text-[11.5px] font-bold uppercase tracking-[0.1em] ${s === "after" ? "text-accent-hover" : "text-muted-2"}`}>
                {change.kind === "cover" ? (s === "after" ? `Nouvelle couverture · photo ${d.cover?.n ?? ""}` : `Couverture actuelle · photo ${d.cover?.n ?? ""}`) : s === "after" ? "Après" : "Avant"}
              </p>
              {change.kind === "cover" && d.cover && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.cover.url} alt={`${s === "after" ? "Nouvelle" : "Ancienne"} couverture`} className="mt-2 aspect-[4/3] w-full rounded-xl object-cover" />
              )}
              {change.kind === "title" && (
                <p className="mt-2 text-[15px] font-semibold leading-snug text-foreground">
                  {d.title ?? "—"}
                  {s === "after" && tx.after.titleIsExcerpt && <span className="font-normal text-muted"> … (suite dans l&apos;annonce complète)</span>}
                </p>
              )}
              {change.kind === "description" && (
                <p className="mt-2 line-clamp-6 text-[13.5px] leading-relaxed text-foreground/85">{d.description ?? "Non conservée pour cette analyse."}</p>
              )}
              {change.kind === "order" && (
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {/* Locked: the new cover, then locked places (the order of the other photos is paid). */}
                  {(s === "after" && tx.after.orderLocked
                    ? [d.gallery[0], ...Array.from({ length: Math.min(5, tx.photosAnalysed - 1) }, () => null)]
                    : d.gallery.slice(0, 6)
                  ).map((p, i) =>
                    p === null ? (
                      <div key={`lock-${i}`} className="flex aspect-square w-full items-center justify-center rounded-lg bg-background-alt text-muted-2">
                        <Lock size={14} />
                      </div>
                    ) : p === undefined ? null : (
                      <div key={p.n} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt="" className="aspect-square w-full rounded-lg object-cover" />
                        <span className="absolute top-1 left-1 rounded-full bg-black/60 px-1.5 text-[10.5px] font-semibold text-white">
                          {i + 1}
                          {s === "after" ? ` · ph. ${p.n}` : ""}
                        </span>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {change.kind === "cover" && (
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          Ce sont deux photos différentes de ton annonce : GuestMirror en choisit une autre pour la couverture. Les retouches de lumière et de couleurs
          sont présentées à part, photo par photo, dans le studio photo.
        </p>
      )}
      <p className="mt-5 text-[15px] leading-relaxed text-foreground">{change.summary}</p>
      {change.reasons.length > 0 && (
        <div className="mt-4">
          <p className="text-[13px] font-semibold text-muted">Pourquoi, d&apos;après l&apos;analyse de ton annonce actuelle</p>
          <ul className="mt-2 space-y-2">
            {change.reasons.map((r) => (
              <li key={r} className="flex gap-2.5 text-[14.5px] leading-relaxed text-foreground/90">
                <ArrowRight size={15} className="mt-1 shrink-0 text-accent" />
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
      {change.moreLocked && canUnlock && (
        <button
          type="button"
          onClick={onUnlock}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-foreground px-5 py-3.5 text-[15px] font-semibold text-white hover:bg-foreground/90"
        >
          <Lock size={15} /> Débloquer toutes les explications
        </button>
      )}
    </div>
  );
}
