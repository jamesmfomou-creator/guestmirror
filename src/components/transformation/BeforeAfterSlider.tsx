"use client";

import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from "framer-motion";
import { ChevronsLeftRight, RotateCcw } from "lucide-react";

// Before/after photo comparison: the "after" image fills the frame, the
// "before" image is clipped to the left of the handle. Drag (mouse, finger),
// or arrow keys. `sweep` plays a short automatic pass (reveal, filmable):
// all "before" -> all "after" -> rest in the middle.
//
// Loading (iteration 4): the frame keeps its size, a shimmer says the
// retouch is on its way, and the handle, the labels and the sweep only appear
// once BOTH images are there -- an empty half was read as "no retouch". A
// retouch that really fails says so (and can be retried); the original is
// never labelled as retouched.

type LoadState = "loading" | "ready" | "error";

/** Load state of an <img>: [ref, state, onLoad, onError]. */
function useImageState(src: string) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<{ src: string; s: LoadState }>({ src, s: "loading" });
  const current: LoadState = state.src === src ? state.s : "loading";
  useEffect(() => {
    // Loaded before hydration (cache, preload): onLoad already fired.
    const img = imgRef.current;
    if (img && img.complete) setState({ src, s: img.naturalWidth > 0 ? "ready" : "error" });
  }, [src]);
  const onLoad = () => setState({ src, s: "ready" });
  const onError = () => setState({ src, s: "error" });
  return [imgRef, current, onLoad, onError] as const;
}

export function BeforeAfterSlider({
  before,
  after,
  beforeLabel = "Avant",
  afterLabel = "Après",
  alt,
  sweep = false,
  rest = 50,
  className = "",
  onUsed,
  onAfterError,
}: {
  before: string;
  after: string;
  beforeLabel?: string;
  afterLabel?: string;
  alt: string;
  /** true: on mount (reveal). "inView": the first time the slider is half visible. */
  sweep?: boolean | "inView";
  /** Resting position of the handle, in % from the left. */
  rest?: number;
  className?: string;
  /** First manual use (analytics). */
  onUsed?: () => void;
  /** The retouched image failed to load (analytics). */
  onAfterError?: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const afterSrc = attempt === 0 ? after : `${after}${after.includes("?") ? "&" : "?"}retry=${attempt}`;
  const [afterRef, afterState, afterLoaded, afterFailed] = useImageState(afterSrc);
  const [beforeRef, beforeState, beforeLoaded, beforeFailed] = useImageState(before);
  const ready = afterState === "ready" && beforeState === "ready";
  const failed = afterState === "error";
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (failed && reported.current !== afterSrc) {
      reported.current = afterSrc;
      onAfterError?.();
    }
  }, [failed, afterSrc, onAfterError]);
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const pos = useMotionValue(sweep && !reduce ? 100 : rest);
  const clip = useTransform(pos, (v) => `inset(0 ${100 - v}% 0 0)`);
  const left = useTransform(pos, (v) => `${v}%`);
  const [value, setValue] = useState(Math.round(pos.get()));
  const used = useRef(false);
  useMotionValueEvent(pos, "change", (v) => setValue(Math.round(v)));

  useEffect(() => {
    if (!sweep || reduce || !ready) return;
    let controls: ReturnType<typeof animate> | null = null;
    const run = () => {
      controls = animate(pos, [100, 100, 0, rest], { duration: 2.6, times: [0, 0.15, 0.6, 1], ease: [0.65, 0, 0.35, 1] });
    };
    if (sweep === true) {
      run();
      return () => controls?.stop();
    }
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !used.current) {
          io.disconnect();
          run();
        }
      },
      { threshold: 0.5 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      controls?.stop();
    };
  }, [sweep, reduce, pos, rest, ready]);

  const markUsed = () => {
    if (used.current) return;
    used.current = true;
    onUsed?.();
  };
  const setFromClientX = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    pos.stop();
    pos.set(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };

  if (failed) {
    return (
      <div className={`relative overflow-hidden bg-background-alt ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt={`${alt} (${beforeLabel.toLowerCase()})`} className="absolute inset-0 h-full w-full object-cover opacity-60" draggable={false} />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/35 p-4 text-center text-white">
          <p className="text-[14px] font-semibold">Retouche indisponible pour cette photo pour le moment.</p>
          <button
            type="button"
            onClick={() => setAttempt((v) => v + 1)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[13.5px] font-semibold text-foreground"
          >
            <RotateCcw size={14} /> Réessayer
          </button>
        </div>
        <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-[0.08em] text-white backdrop-blur">
          {beforeLabel}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={box}
      className={`relative select-none overflow-hidden bg-background-alt [touch-action:pan-y] ${className}`}
      onPointerDown={(e) => {
        if (!ready) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setFromClientX(e.clientX);
        markUsed();
      }}
      onPointerMove={(e) => {
        if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) setFromClientX(e.clientX);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={afterRef}
        src={afterSrc}
        alt={`${alt} (${afterLabel.toLowerCase()})`}
        onLoad={afterLoaded}
        onError={afterFailed}
        className="absolute inset-0 h-full w-full object-cover"
        draggable={false}
      />
      <motion.div className="absolute inset-0" style={{ clipPath: ready ? clip : undefined }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={beforeRef} src={before} alt={`${alt} (${beforeLabel.toLowerCase()})`} onLoad={beforeLoaded} onError={beforeFailed} className="h-full w-full object-cover" draggable={false} />
      </motion.div>
      {!ready && (
        // While the retouch is computed (1 to 3 s on a cold server): the original stays fully visible, never half empty.
        <div className="pointer-events-none absolute inset-0" role="status" aria-live="polite">
          <div className="absolute inset-0 animate-pulse bg-gradient-to-r from-transparent via-white/25 to-transparent" />
          <span className="absolute right-3 bottom-3 rounded-full bg-black/60 px-2.5 py-1 text-[11.5px] font-semibold text-white backdrop-blur">
            Retouche en cours…
          </span>
        </div>
      )}

      {ready && (
        <>
          <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-[0.08em] text-white backdrop-blur">
            {beforeLabel}
          </span>
          <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-accent px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-[0.08em] text-white">
            {afterLabel}
          </span>
        </>
      )}

      <motion.div className={`pointer-events-none absolute inset-y-0 w-0 ${ready ? "" : "hidden"}`} style={{ left }}>
        <div className="absolute inset-y-0 -left-px w-0.5 bg-white shadow-[0_0_12px_rgba(0,0,0,0.35)]" />
        <div
          role="slider"
          tabIndex={0}
          aria-label={`Comparer ${beforeLabel.toLowerCase()} et ${afterLabel.toLowerCase()}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={value}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            pos.stop();
            pos.set(Math.min(100, Math.max(0, pos.get() + (e.key === "ArrowLeft" ? -5 : 5))));
            markUsed();
          }}
          className="pointer-events-auto absolute top-1/2 -left-5 flex h-10 w-10 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full bg-white text-foreground shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ChevronsLeftRight size={18} />
        </div>
      </motion.div>
    </div>
  );
}
