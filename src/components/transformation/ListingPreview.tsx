"use client";

import { useState } from "react";

import { BedDouble, Bath, Check, DoorOpen, Lock, MapPin, Star, Users } from "lucide-react";
import type { Transformation, TxChangeKind, TxPhoto } from "@/lib/transformation";

// A traveller's view of the listing -- GuestMirror's own layout, never a copy
// of a booking platform's interface. `side` picks the listing as it is
// ("before") or as the report would publish it ("after"). Change markers
// (numbered dots) sit on what changed and open the explanation.

export type Side = "before" | "after";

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

function Photo({ p, className, alt, onOpen }: { p: TxPhoto; className?: string; alt: string; onOpen?: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={`group relative block overflow-hidden bg-background-alt ${className ?? ""}`} aria-label={`Agrandir : ${alt}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={p.url} alt={alt} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
    </button>
  );
}

export function ListingPreview({
  tx,
  side,
  reveal,
  onChange,
  onPhoto,
  onUnlock,
  compact = false,
}: {
  tx: Transformation;
  side: Side;
  /** Play the before -> after wipe on the cover once (first view). */
  reveal: boolean;
  onChange: (kind: TxChangeKind) => void;
  onPhoto: (p: TxPhoto, side: Side) => void;
  onUnlock?: () => void;
  /** Side-by-side column: tighter type, stacked gallery. */
  compact?: boolean;
}) {
  const data = side === "after" ? tx.after : tx.before;
  const showDescription = Boolean(data.description || side === "before" || tx.before.description);
  const after = side === "after";
  const cover = data.cover;
  const rest = data.gallery.filter((p) => p.n !== cover?.n).slice(0, 4);
  const marker = (kind: TxChangeKind, label: string) => {
    const n = after ? changeNumber(tx, kind) : null;
    return n ? <Marker n={n} label={label} onClick={() => onChange(kind)} /> : null;
  };
  const orderBlurred = after && tx.after.orderLocked;
  const [expanded, setExpanded] = useState(false);
  const [wiped, setWiped] = useState(false);
  const wipeFrom = reveal && after && tx.before.cover && cover && tx.before.cover.n !== cover.n ? tx.before.cover : null;
  const [slide, setSlide] = useState(0);

  const f = tx.facts;
  const factItems = [
    f.guests && { icon: Users, text: `${f.guests} voyageur${f.guests === "1" ? "" : "s"}` },
    f.bedrooms !== null && { icon: DoorOpen, text: `${f.bedrooms} chambre${f.bedrooms > 1 ? "s" : ""}` },
    f.beds !== null && { icon: BedDouble, text: `${f.beds} lit${f.beds > 1 ? "s" : ""}` },
    f.baths !== null && { icon: Bath, text: `${f.baths} salle${f.baths > 1 ? "s" : ""} de bain` },
  ].filter(Boolean) as { icon: typeof Users; text: string }[];

  const gallery = [cover, ...rest].filter(Boolean) as TxPhoto[];
  const altFor = (p: TxPhoto, i: number) => `${after ? "Annonce optimisée" : "Annonce actuelle"}, photo ${i + 1} (ta photo ${p.n})`;

  return (
    <article className="overflow-hidden rounded-[28px] border border-border bg-card shadow-[0_30px_80px_-50px_rgba(28,26,23,0.45)]" aria-label={after ? "Ton annonce optimisée" : "Ton annonce actuelle"}>
      {/* ---------------- Photos ---------------- */}
      {gallery.length > 0 && (
        <div className="relative">
          {/* Mobile and side-by-side: one photo at a time, swipe. */}
          <div className={compact ? "" : "sm:hidden"}>
            <div
              onScroll={(e) => {
                const el = e.currentTarget;
                setSlide(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
              }}
              className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {gallery.map((p, i) => (
                <div key={`${side}-${p.n}`} className="relative aspect-[4/3] w-full shrink-0 snap-center">
                  <Photo p={p} alt={altFor(p, i)} className={`h-full w-full ${i > 0 && orderBlurred ? "[&_img]:blur-md [&_img]:scale-110" : ""}`} onOpen={() => onPhoto(p, side)} />
                  {i === 0 && wipeFrom && !wiped && (
                    <div
                      className="gm-cover-wipe pointer-events-none absolute inset-0"
                      onAnimationEnd={() => setWiped(true)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={wipeFrom.url} alt="" className="h-full w-full object-cover" />
                    </div>
                  )}
                  {i > 0 && orderBlurred && i === 1 && (
                    <span className="absolute inset-x-0 bottom-3 mx-auto flex w-fit items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur">
                      <Lock size={12} /> Nouvel ordre à débloquer
                    </span>
                  )}
                </div>
              ))}
            </div>
            {gallery.length > 1 && (
              <span className="absolute right-3 bottom-3 rounded-full bg-black/55 px-2.5 py-1 text-[12px] font-semibold text-white tabular-nums backdrop-blur">
                {slide + 1} / {gallery.length}
              </span>
            )}
          </div>

          {/* Desktop: mosaic, cover first (layout adapts to 1-5 photos). */}
          {!compact && (
            <div
              className={`hidden h-[420px] gap-2 p-2 sm:grid ${
                gallery.length >= 5 ? "grid-cols-4 grid-rows-2" : gallery.length >= 3 ? "grid-cols-3 grid-rows-2" : gallery.length === 2 ? "grid-cols-3 grid-rows-1" : "grid-cols-1"
              }`}
            >
              {gallery.slice(0, gallery.length >= 5 ? 5 : gallery.length >= 3 ? 3 : gallery.length).map((p, i, shown) => {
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
                  <div key={`${side}-m-${p.n}`} className={`relative overflow-hidden ${cls}`}>
                    <Photo p={p} alt={altFor(p, i)} className={`h-full w-full ${i > 0 && orderBlurred ? "[&_img]:blur-md [&_img]:scale-110" : ""}`} onOpen={() => onPhoto(p, side)} />
                    {i === 0 && wipeFrom && !wiped && (
                      <div
                        className="gm-cover-wipe pointer-events-none absolute inset-0"
                        onAnimationEnd={() => setWiped(true)}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={wipeFrom.url} alt="" className="h-full w-full object-cover" />
                      </div>
                    )}
                    {i === 1 && orderBlurred && (
                      <button type="button" onClick={onUnlock} className="absolute inset-0 z-10 flex items-end justify-start p-3" aria-label="Débloquer le nouvel ordre de tes photos">
                        <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur">
                          <Lock size={12} /> Nouvel ordre à débloquer
                        </span>
                      </button>
                    )}
                    {i === n - 1 && gallery.length > n && (
                      <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-semibold text-foreground">
                        +{gallery.length - n} photo{gallery.length - n > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className={`absolute top-4 left-4 flex items-center gap-2 ${compact ? "" : "sm:top-6 sm:left-6"}`}>
            {marker("cover", "nouvelle couverture")}
            {after && changeNumber(tx, "cover") && (
              <span className="rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-semibold text-foreground backdrop-blur">Nouvelle couverture</span>
            )}
          </div>
          {after && changeNumber(tx, "order") && !compact && (
            <div className="absolute top-4 right-4 hidden sm:block">{marker("order", "photos réordonnées")}</div>
          )}
        </div>
      )}

      {/* ---------------- Text ---------------- */}
      <div className={compact ? "p-5" : "p-5 sm:p-8"}>
        <div className="flex items-start gap-3">
          <h2 className={`font-display font-semibold tracking-tight text-foreground ${compact ? "text-[20px] leading-snug" : "text-[24px] leading-[1.2] sm:text-[30px]"}`}>
            {data.title ?? <span className="text-muted">Titre non lu sur l&apos;annonce</span>}
          </h2>
          <span className="mt-1">{marker("title", "titre optimisé")}</span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-muted">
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
              <div
                className={`whitespace-pre-line text-[15.5px] leading-[1.7] text-foreground/90 ${!after || tx.after.descriptionIsExcerpt || expanded ? "" : "line-clamp-[8]"}`}
              >
                {data.description}
              </div>
              {after && tx.after.descriptionIsExcerpt && (
                <div className="relative mt-1">
                  <div aria-hidden className="space-y-2 select-none">
                    <div className="h-3 w-[92%] rounded-full bg-background-alt" />
                    <div className="h-3 w-[86%] rounded-full bg-background-alt" />
                    <div className="h-3 w-[64%] rounded-full bg-background-alt" />
                  </div>
                  <button type="button" onClick={onUnlock} className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-semibold text-accent-hover hover:underline">
                    <Lock size={13} /> La suite de ta description est prête
                  </button>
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
              <p className="mt-2 text-[12.5px] text-muted-2">Ta description actuelle, conservée : ce rapport ne propose pas de réécriture.</p>
            </>
          ) : (
            <p className="text-[14.5px] text-muted">Ta description actuelle n&apos;a pas été conservée pour cette analyse.</p>
          )}
        </div>
        )}

        <p className="mt-8 border-t border-border pt-4 text-[12px] leading-relaxed text-muted-2">
          {after ? "Prévisualisation générée par GuestMirror à partir de ton annonce et de tes propres photos." : "Ton annonce telle que GuestMirror l'a lue."} Rien
          n&apos;est publié. GuestMirror n&apos;est pas affilié à Airbnb.
        </p>
      </div>
    </article>
  );
}
