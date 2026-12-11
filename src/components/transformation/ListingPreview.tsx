"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { BedDouble, Bath, Check, DoorOpen, Lock, MapPin, Star, Users } from "lucide-react";
import type { Transformation, TxChangeKind, TxPhoto } from "@/lib/transformation";
import { BeforeAfterSlider } from "./BeforeAfterSlider";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";

// A traveller's view of the listing -- GuestMirror's own layout, never a copy
// of a booking platform's interface. `side` picks the listing as it is
// ("before") or as the report would publish it ("after"). Change markers
// (numbered dots) sit on what changed and open the explanation.
//
// Reveal (iteration 3): the "after" side can play the transformation itself.
// `phase` walks it from the current listing to the optimised one: the
// photos are retouched (a light sweep across each tile, when the photo
// studio is on), they glide to their new places, the title is struck out
// and rewritten, the new description's opening is written over the photos
// (so it is seen on a phone without scrolling), then the cover becomes a
// before/after slider. 9 to 11 seconds end to end, one step at a time:
// designed to be filmed vertically.

export type Side = "before" | "after";
export type RevealPhase = "before" | "retouch" | "photos" | "title" | "description" | "done";
export const REVEAL_PHASES: RevealPhase[] = ["before", "retouch", "photos", "title", "description", "done"];
export const reached = (phase: RevealPhase, step: RevealPhase) => REVEAL_PHASES.indexOf(phase) >= REVEAL_PHASES.indexOf(step);

/** What the state pill says at each step of the reveal (also the caption of a filmed reveal). */
const PHASE_LABEL: Record<RevealPhase, string> = {
  before: "Annonce actuelle",
  retouch: "Retouche des photos…",
  photos: "Nouvel ordre des photos…",
  title: "Nouveau titre…",
  description: "Nouvelle description…",
  done: "Annonce optimisée",
};

const MARKER_ORDER: TxChangeKind[] = ["cover", "title", "description", "order"];

export function changeNumber(tx: Transformation, kind: TxChangeKind): number | null {
  const kinds = MARKER_ORDER.filter((k) => tx.changes.some((c) => c.kind === k));
  const i = kinds.indexOf(kind);
  return i === -1 ? null : i + 1;
}

function Marker({ n, onClick, label }: { n: number; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={`Modification ${n} : ${label}. Voir pourquoi`}
      className="tx-marker inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-accent px-2 text-[13px] font-bold text-white shadow-[0_4px_14px_-4px_rgba(217,103,63,0.8)] ring-4 ring-accent/20 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {n}
    </button>
  );
}

/** A block that reports its first time on screen (half visible), e.g. the protected gallery. */
function SeenOnce({ onSeen, className, children }: { onSeen?: () => void; className: string; children: React.ReactNode }) {
  const ref = useInViewOnce<HTMLDivElement>(() => onSeen?.(), 0.5);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

function Photo({
  src,
  className,
  alt,
  onOpen,
  wipeFrom,
  wipeDelay = 0,
  original,
}: {
  src: string;
  className?: string;
  alt: string;
  onOpen?: () => void;
  /** Reveal: the original, wiped away left to right by `src` (the retouched photo). */
  wipeFrom?: string;
  wipeDelay?: number;
  /** The original photo: shown instead of a retouched file that fails to load (never a broken tile). */
  original?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const broken = failed === src && Boolean(original);
  const onError = () => setFailed(src);
  return (
    // A soft pulse behind the photo while it loads (never an empty beige block that reads as broken).
    <button type="button" onClick={onOpen} className={`group relative block overflow-hidden bg-background-alt ${className ?? ""}`} aria-label={`Agrandir : ${alt}`}>
      <span aria-hidden className="absolute inset-0 animate-pulse bg-gradient-to-br from-background-alt via-border/60 to-background-alt" />
      {wipeFrom && !broken ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wipeFrom} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" draggable={false} decoding="sync" />
          <motion.span
            className="absolute inset-0 block"
            initial={{ clipPath: "inset(0 100% 0 0)" }}
            animate={{ clipPath: "inset(0 0% 0 0)" }}
            transition={{ duration: 1.0, delay: wipeDelay, ease: [0.65, 0, 0.35, 1] }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt} onError={onError} className="h-full w-full object-cover" draggable={false} />
          </motion.span>
          {/* The light that does the retouching: a soft bar travelling with the wipe. */}
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-10 -translate-x-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent"
            initial={{ left: "0%", opacity: 0 }}
            animate={{ left: "100%", opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.0, delay: wipeDelay, ease: [0.65, 0, 0.35, 1] }}
          />
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={broken ? original : src} alt={alt} onError={onError} className="relative h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" draggable={false} />
      )}
    </button>
  );
}

/** Old title struck out, then the new one typed in. */
function TitleRewrite({ from, to, className, suffix }: { from: string | null; to: string; className: string; suffix?: React.ReactNode }) {
  const [typed, setTyped] = useState(0);
  const [struck, setStruck] = useState(!from);
  useEffect(() => {
    const t1 = setTimeout(() => setStruck(true), from ? 650 : 0);
    return () => clearTimeout(t1);
  }, [from]);
  useEffect(() => {
    if (!struck) return;
    const step = Math.max(14, Math.min(32, 900 / Math.max(1, to.length)));
    const id = setInterval(() => setTyped((v) => (v >= to.length ? v : v + 1)), step);
    return () => clearInterval(id);
  }, [struck, to]);
  return (
    <span className={`relative block ${className}`}>
      <AnimatePresence mode="wait" initial={false}>
        {!struck && from ? (
          <motion.span key="from" className="relative inline" exit={{ opacity: 0, y: -6, transition: { duration: 0.18 } }}>
            {from}
            <motion.span
              aria-hidden
              className="absolute top-1/2 left-0 h-[3px] w-full origin-left rounded-full bg-accent"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.5, ease: [0.65, 0, 0.35, 1] }}
            />
          </motion.span>
        ) : (
          <motion.span key="to" initial={{ opacity: 1 }} className="inline">
            {to.slice(0, typed)}
            {typed < to.length ? <span className="ml-0.5 inline-block h-[0.9em] w-[3px] translate-y-[0.1em] animate-pulse bg-accent" /> : suffix}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

/** A short text typed in (reveal step "description"). */
function TypedText({ text, className }: { text: string; className: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const step = Math.max(10, Math.min(24, 1100 / Math.max(1, text.length)));
    const id = setInterval(() => setN((v) => (v >= text.length ? v : v + 1)), step);
    return () => clearInterval(id);
  }, [text]);
  return (
    <span className={className}>
      {text.slice(0, n)}
      {n < text.length ? <span className="ml-0.5 inline-block h-[0.9em] w-[2px] translate-y-[0.1em] animate-pulse bg-accent" /> : "…"}
    </span>
  );
}

export function ListingPreview({
  tx,
  side,
  phase = "done",
  onChange,
  onPhoto,
  onUnlock,
  onGalleryLockSeen,
  enhanced,
  sweep = false,
  onSliderUsed,
  compact = false,
  comparable = () => true,
  blurUrl,
}: {
  tx: Transformation;
  side: Side;
  /** Reveal progress of the "after" side ("done" = static optimised listing). */
  phase?: RevealPhase;
  onChange: (kind: TxChangeKind) => void;
  onPhoto: (p: TxPhoto, side: Side) => void;
  /** A locked element was clicked ("title_lock", "description_lock", "gallery_lock"): leads to the purchase. */
  onUnlock?: (from: string) => void;
  /** The protected gallery came on screen (tracked once per page by the caller). */
  onGalleryLockSeen?: () => void;
  /** Retouched version of a photo (photo studio), or null when the studio is off. */
  enhanced?: (p: TxPhoto, small?: boolean) => string | null;
  /** Play the automatic before/after pass on the cover slider (reveal). */
  sweep?: boolean;
  onSliderUsed?: () => void;
  /** Side-by-side column: tighter type, cover + strip gallery. */
  compact?: boolean;
  /** Whether this photo may be compared full size (locked report: its showcase photo only). */
  comparable?: (p: TxPhoto) => boolean;
  /** Locked report: the server-degraded tile of a photo (protected gallery). */
  blurUrl?: (p: TxPhoto) => string;
}) {
  const reduce = useReducedMotion();
  const after = side === "after";
  const done = !after || phase === "done";
  // What the "after" side shows at this point of the reveal.
  const showsNewTitle = after && reached(phase, "title");
  const showsNewOrder = after && reached(phase, "photos");
  const retouched = after && reached(phase, "retouch");
  const data = after ? tx.after : tx.before;
  const gallery = (showsNewOrder ? tx.after.gallery : tx.before.gallery).slice(0, 8);
  // Locked report, once the photos moved: the new cover, and the rest of the optimised gallery as ONE locked panel
  // (the order of the other photos is paid; no stand-in order is shown).
  const lockedGallery = after && showsNewOrder && tx.after.orderLocked;
  // The protected gallery: the other photos as server-degraded 24 px tiles (api/tx-preview), in their CURRENT order
  // (by photo number: the new order is never hinted at), under one discreet lock and a way to get the listing.
  const others = tx.before.gallery.filter((p) => p.n !== tx.after.cover?.n).slice(0, 4);
  const protectedGallery = (cls: string, row = false) => (
    <SeenOnce key="gallery-protected" onSeen={onGalleryLockSeen} className={`relative overflow-hidden bg-background-alt ${cls}`}>
      <div className={`grid h-full w-full gap-1 ${others.length > 1 ? "grid-cols-2" : "grid-cols-1"} ${others.length > 2 ? "grid-rows-2" : ""}`}>
        {others.map((p, i) => (
          <motion.span
            key={p.n}
            className={`relative block overflow-hidden ${others.length === 3 && i === 2 ? "col-span-2" : ""}`}
            initial={reduce ? false : { opacity: 0, scale: 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.1 + i * 0.12 }}
          >
            {blurUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={blurUrl(p)} alt="" aria-hidden className="h-full w-full scale-125 object-cover blur-xl" draggable={false} />
            )}
          </motion.span>
        ))}
      </div>
      <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-white/10 via-white/25 to-white/40" />
      <motion.button
        type="button"
        onClick={() => onUnlock?.("gallery_lock")}
        disabled={!onUnlock}
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.5 }}
        className={`absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center rounded-2xl bg-white/92 text-center shadow-[0_18px_40px_-20px_rgba(28,26,23,0.55)] backdrop-blur ${
          row ? "w-[min(17rem,calc(100%-2rem))] flex-col gap-1 px-4 py-3" : "w-[min(20rem,calc(100%-2rem))] flex-col gap-1 px-5 py-4"
        }`}
      >
        <Lock size={row ? 16 : 20} className="shrink-0 text-accent" />
        <span className="min-w-0">
          <span className={`block font-semibold text-foreground ${row ? "text-[14px]" : "text-[16.5px]"}`}>Ta nouvelle galerie est prête</span>
          {onUnlock && <span className={`block font-semibold text-accent-hover ${row ? "text-[13px]" : "mt-0.5 text-[14px]"}`}>Récupérer mon annonce</span>}
        </span>
      </motion.button>
    </SeenOnce>
  );
  const cover = gallery[0] ?? null;
  // `small`: gallery tiles, a lighter retouched file (faster on a cold server, sharp at tile size).
  const srcOf = (p: TxPhoto, small = false) => (retouched && enhanced ? (enhanced(p, small) ?? p.url) : p.url);
  // During the retouch step each tile wipes from the original to the retouched photo, one after the other.
  const wipe = (p: TxPhoto, i: number) => (after && phase === "retouch" && enhanced && enhanced(p) ? { wipeFrom: p.url, wipeDelay: 0.15 + i * 0.22 } : {});
  const showDescription = Boolean(data.description || !after || tx.before.description);
  const marker = (kind: TxChangeKind, label: string) => {
    const n = after && done ? changeNumber(tx, kind) : null;
    return n ? <Marker n={n} label={label} onClick={() => onChange(kind)} /> : null;
  };
  const [expanded, setExpanded] = useState(false);

  // The cover becomes a before/after slider only to compare the SAME photo, original vs retouched (photo
  // studio). A new cover is a different photo: it is labelled as such, never presented as a "before/after" of
  // one photo.
  const beforeCover = tx.before.cover;
  const coverChanged = Boolean(after && cover && beforeCover && beforeCover.n !== cover.n);
  const retouchedCover = after && done && cover && enhanced && comparable(cover) ? enhanced(cover) : null;
  const coverSlider = retouchedCover && cover ? { before: cover.url, after: retouchedCover } : null;
  const newCoverTag = (pos: string) =>
    coverChanged && done && cover ? (
      <span className={`pointer-events-none absolute z-10 rounded-full ${pos} bg-white/95 px-3 py-1.5 text-[12.5px] font-semibold text-foreground shadow-sm`}>
        Nouvelle couverture · ta photo {cover.n}
        {beforeCover ? <span className="font-normal text-muted"> (avant : photo {beforeCover.n})</span> : null}
      </span>
    ) : null;

  const f = tx.facts;
  const factItems = [
    f.guests && { icon: Users, text: `${f.guests} voyageur${f.guests === "1" ? "" : "s"}` },
    f.bedrooms !== null && { icon: DoorOpen, text: `${f.bedrooms} chambre${f.bedrooms > 1 ? "s" : ""}` },
    f.beds !== null && { icon: BedDouble, text: `${f.beds} lit${f.beds > 1 ? "s" : ""}` },
    f.baths !== null && { icon: Bath, text: `${f.baths} salle${f.baths > 1 ? "s" : ""} de bain` },
  ].filter(Boolean) as { icon: typeof Users; text: string }[];

  const altFor = (p: TxPhoto, i: number) => `${after ? "Annonce optimisée" : "Annonce actuelle"}, photo ${i + 1} (ta photo ${p.n})`;
  const layoutTransition = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 170, damping: 24, mass: 0.9 };
  const reorderBadge = (p: TxPhoto, i: number) =>
    after && phase === "photos" && tx.before.gallery.findIndex((b) => b.n === p.n) !== i ? (
      <motion.span
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        className="absolute top-2 left-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-accent px-1.5 text-[12px] font-bold text-white shadow"
      >
        {i + 1}
      </motion.span>
    ) : null;

  const coverBlock = (cls: string, rounded: string) =>
    cover ? (
      coverSlider ? (
        <BeforeAfterSlider
          before={coverSlider.before}
          after={coverSlider.after}
          beforeLabel="Originale"
          afterLabel="Retouchée"
          alt="Couverture de l'annonce"
          sweep={sweep}
          className={`${cls} ${rounded}`}
          onUsed={onSliderUsed}
        />
      ) : (
        <Photo src={srcOf(cover)} original={cover.url} alt={altFor(cover, 0)} className={`h-full w-full ${rounded}`} onOpen={() => onPhoto(cover, side)} {...wipe(cover, 0)} />
      )
    ) : null;

  // ---- Cover + strip (mobile, and the side-by-side columns).
  const strip = (
    <div>
      <motion.div layout="position" className="relative aspect-[4/3] w-full overflow-hidden">
        <motion.div key={`cover-${cover?.n}`} layoutId={`${side}-tile-${cover?.n}`} transition={layoutTransition} className="h-full w-full">
          {coverBlock("h-full w-full", "")}
          {newCoverTag("top-14 left-4")}
        </motion.div>
      </motion.div>
      {lockedGallery && others.length > 0 && <div className="px-2 pt-2">{protectedGallery("aspect-[16/10] w-full rounded-xl", true)}</div>}
      {gallery.length > 1 && (
        <div className="grid grid-cols-5 gap-1.5 px-2 pt-2">
          {gallery.slice(1, 6).map((p, i) => (
            <motion.div key={p.n} layoutId={`${side}-tile-${p.n}`} transition={layoutTransition} className="relative aspect-square overflow-hidden rounded-lg">
              <Photo src={srcOf(p, true)} original={p.url} alt={altFor(p, i + 1)} className="h-full w-full" onOpen={() => onPhoto(p, side)} {...wipe(p, i + 1)} />
              {reorderBadge(p, i + 1)}
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );

  // ---- Desktop mosaic (cover + up to 4), same tiles so they glide too.
  const shown = gallery.slice(0, gallery.length >= 5 ? 5 : gallery.length >= 3 ? 3 : gallery.length);
  const mosaic = lockedGallery && others.length > 0 && cover ? (
    <div className="hidden h-[400px] grid-cols-4 grid-rows-1 gap-2 p-2 sm:grid">
      <motion.div key={cover.n} layoutId={`${side}-m-${cover.n}`} transition={layoutTransition} className="relative col-span-2 overflow-hidden rounded-l-[22px]">
        {coverBlock("h-full w-full", "")}
        {newCoverTag("top-3 left-3")}
      </motion.div>
      {protectedGallery("col-span-2 rounded-r-[22px]")}
    </div>
  ) : (
    <div
      className={`hidden h-[400px] gap-2 p-2 sm:grid ${
        shown.length >= 5 ? "grid-cols-4 grid-rows-2" : shown.length >= 3 ? "grid-cols-3 grid-rows-2" : shown.length === 2 ? "grid-cols-3 grid-rows-1" : "grid-cols-1"
      }`}
    >
      {shown.map((p, i) => {
        const n = shown.length;
        const cls =
          i === 0
            ? n === 1
              ? "rounded-[22px]"
              : n === 2
                ? "col-span-2 rounded-l-[22px]"
                : "col-span-2 row-span-2 rounded-l-[22px]"
            : n === 2
              ? "rounded-r-[22px]"
              : n === 3
                ? i === 1
                  ? "rounded-tr-[22px]"
                  : "rounded-br-[22px]"
                : i === 2
                  ? "rounded-tr-[22px]"
                  : i === 4
                    ? "rounded-br-[22px]"
                    : "";
        return (
          <motion.div key={p.n} layoutId={`${side}-m-${p.n}`} transition={layoutTransition} className={`relative overflow-hidden ${cls}`}>
            {i === 0 ? coverBlock("h-full w-full", "") : <Photo src={srcOf(p, true)} original={p.url} alt={altFor(p, i)} className="h-full w-full" onOpen={() => onPhoto(p, side)} {...wipe(p, i)} />}
            {i === 0 && newCoverTag("top-3 left-3")}
            {i > 0 && reorderBadge(p, i)}
            {i === n - 1 && gallery.length > n && (
              <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-semibold text-foreground">
                +{gallery.length - n} photo{gallery.length - n > 1 ? "s" : ""}
              </span>
            )}
          </motion.div>
        );
      })}
    </div>
  );

  const titleClass = `font-display font-semibold tracking-tight text-foreground ${compact ? "text-[20px] leading-snug" : "text-[24px] leading-[1.2] sm:text-[30px]"}`;
  const newTitle = tx.after.title;
  // Locked report: only the opening of the new title is on the page; the rest is shown as a mask, never as text.
  const titleMask =
    after && showsNewTitle && tx.after.titleIsExcerpt ? (
      <span aria-hidden className="ml-2 inline-flex translate-y-[-0.12em] items-center gap-1 align-middle">
        <span className="inline-block h-[0.55em] w-16 rounded-full bg-foreground/12 sm:w-24" />
        <span className="inline-block h-[0.55em] w-10 rounded-full bg-foreground/12 sm:w-14" />
      </span>
    ) : null;
  const titleNode =
    after && showsNewTitle && phase !== "done" && newTitle && newTitle !== tx.before.title ? (
      <TitleRewrite key="rewrite" from={tx.before.title} to={newTitle} className={titleClass} suffix={titleMask} />
    ) : (
      <h2 className={titleClass}>
        {(showsNewTitle ? newTitle : tx.before.title) ?? <span className="text-muted">Titre non lu sur l&apos;annonce</span>}
        {titleMask}
      </h2>
    );
  const titleLock =
    after && done && tx.after.titleIsExcerpt ? (
      onUnlock ? (
        <button type="button" onClick={() => onUnlock("title_lock")} className="mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-accent-hover hover:underline">
          <Lock size={13} /> Ton nouveau titre est prêt.
        </button>
      ) : (
        <p className="mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-muted">
          <Lock size={13} /> Ton nouveau titre est prêt.
        </p>
      )
    ) : null;
  // Step "description": the opening of the new description, written over the photos (on screen on a phone).
  const descriptionTeaser = after && phase === "description" && tx.after.description ? tx.after.description.replace(/\s+/g, " ").slice(0, 130) : null;

  return (
    <article
      className="relative overflow-hidden rounded-[28px] border border-border bg-card shadow-[0_30px_80px_-50px_rgba(28,26,23,0.45)]"
      aria-label={after ? "Ton annonce optimisée" : "Ton annonce actuelle"}
    >
      {/* State pill: says which listing is on screen (the reveal starts from the current one). */}
      <div className="pointer-events-none absolute top-4 left-4 z-20 flex items-center gap-2 sm:top-5 sm:left-5">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={after ? phase : "before"}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold shadow-sm backdrop-blur ${
              after && phase !== "before" ? "bg-accent text-white" : "bg-white/90 text-foreground"
            }`}
          >
            {after && phase === "done" && <Check size={13} strokeWidth={3} />}
            {after ? PHASE_LABEL[phase] : PHASE_LABEL.before}
          </motion.span>
        </AnimatePresence>
        <span className="pointer-events-auto">{marker("cover", "nouvelle couverture")}</span>
      </div>
      {/* Photo order: top right (over the cover on mobile), on every screen size: the numbering never skips a number. */}
      {after && done && changeNumber(tx, "order") && (
        <div className={`absolute right-4 z-20 ${compact ? "top-4" : "top-4 sm:top-5 sm:right-5"}`}>{marker("order", "photos réordonnées")}</div>
      )}

      {/* Title above the photos on every screen, so its rewrite is seen without scrolling (phones included). */}
      {!compact && (
        <div className="flex items-start gap-3 px-5 pt-14 pb-3 sm:px-8 sm:pt-16">
          <div className="min-w-0 flex-1">
            {titleNode}
            {titleLock}
          </div>
          <span className="mt-1">{marker("title", "titre optimisé")}</span>
        </div>
      )}

      {/* ---------------- Photos ---------------- */}
      {gallery.length > 0 && (
        <div className="relative">
          <LayoutGroup id={`gallery-${side}`}>
            <div className={compact ? "" : "sm:hidden"}>{strip}</div>
            {!compact && mosaic}
          </LayoutGroup>
          <AnimatePresence>
            {descriptionTeaser && (
              <motion.div
                key="desc-teaser"
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: 8 }}
                className="absolute inset-x-3 bottom-3 z-20 rounded-2xl bg-white/95 p-3.5 shadow-lg backdrop-blur sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-md sm:p-4"
              >
                <p className="text-[11.5px] font-bold uppercase tracking-[0.1em] text-accent-hover">Nouvelle description</p>
                <TypedText text={descriptionTeaser} className="mt-1 block text-[14px] leading-snug text-foreground" />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* ---------------- Text ---------------- */}
      <div className={compact ? "p-5" : "p-5 sm:p-8"}>
        {compact && (
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {titleNode}
              {titleLock}
            </div>
            <span className="mt-1">{marker("title", "titre optimisé")}</span>
          </div>
        )}

        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-muted ${compact ? "mt-3" : ""}`}>
          {f.city && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={14} /> {f.city}
            </span>
          )}
          {factItems.map(({ icon: Icon, text }) => (
            <span key={text} className="inline-flex items-center gap-1.5">
              <Icon size={14} /> {text}
            </span>
          ))}
          {f.rating && (
            <span className="inline-flex items-center gap-1 font-semibold text-foreground">
              <Star size={14} className="fill-foreground" /> {f.rating}
            </span>
          )}
        </div>

        <motion.div initial={false} animate={{ opacity: done ? 1 : 0.35 }} transition={{ duration: 0.4 }}>
          {after && tx.highlights.length > 0 && (
            <ul className={`mt-6 grid gap-2.5 border-t border-border py-5 sm:grid-cols-2 ${showDescription ? "border-b" : ""}`}>
              {tx.highlights.map((h) => (
                <li key={h} className="flex items-start gap-2.5 text-[14.5px] leading-snug text-foreground">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-score-high/12 text-score-high">
                    <Check size={12} strokeWidth={3} />
                  </span>
                  {h}
                </li>
              ))}
            </ul>
          )}

          {/* After side without a usable rewrite (none, or the model's refusal): the current text is kept, said as such; nothing at all if none. */}
          {showDescription && (
            <div className={`relative ${after && tx.highlights.length > 0 ? "mt-5" : "mt-6"}`}>
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-2">À propos de ce logement</h3>
                {marker("description", "description réécrite")}
              </div>
              {data.description ? (
                <>
                  <div className={`whitespace-pre-line text-[15.5px] leading-[1.7] text-foreground/90 ${!after || tx.after.descriptionIsExcerpt || expanded ? "" : "line-clamp-[8]"}`}>
                    {data.description}
                  </div>
                  {after && tx.after.descriptionIsExcerpt && (
                    <div className="relative mt-1">
                      <div aria-hidden className="space-y-2 select-none">
                        <div className="h-3 w-[92%] rounded-full bg-background-alt" />
                        <div className="h-3 w-[86%] rounded-full bg-background-alt" />
                        <div className="h-3 w-[64%] rounded-full bg-background-alt" />
                      </div>
                      {onUnlock && (
                        <button type="button" onClick={() => onUnlock("description_lock")} className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-semibold text-accent-hover hover:underline">
                          <Lock size={13} /> Ta description complète est prête à publier.
                        </button>
                      )}
                    </div>
                  )}
                  {after && !tx.after.descriptionIsExcerpt && (data.description.length > 600 || data.description.split("\n").length > 6) && (
                    <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-2 text-[14px] font-semibold text-foreground underline underline-offset-4">
                      {expanded ? "Réduire" : "Lire toute la description"}
                    </button>
                  )}
                  {!after && <p className="mt-2 text-[12.5px] text-muted-2">Début de ta description actuelle, telle que lue sur l&apos;annonce.</p>}
                </>
              ) : after && tx.before.description ? (
                <>
                  <p className="whitespace-pre-line text-[15.5px] leading-[1.7] text-foreground/90">{tx.before.description}</p>
                  <p className="mt-2 text-[12.5px] text-muted-2">Ta description actuelle, conservée : l&apos;analyse ne relève rien à y corriger.</p>
                </>
              ) : (
                <p className="text-[14.5px] text-muted">Ta description actuelle n&apos;a pas été conservée pour cette analyse.</p>
              )}
            </div>
          )}
        </motion.div>

        <p className="mt-6 border-t border-border pt-4 text-[12px] leading-relaxed text-muted-2">
          {after
            ? `Prévisualisation générée par GuestMirror à partir de ton annonce et de tes propres photos${enhanced ? " (retouches de lumière et de couleurs uniquement, rien n'est ajouté)" : ""}.`
            : "Ton annonce telle que GuestMirror l'a lue."}{" "}
          Rien n&apos;est publié. GuestMirror n&apos;est pas affilié à Airbnb.
        </p>
      </div>
    </article>
  );
}
