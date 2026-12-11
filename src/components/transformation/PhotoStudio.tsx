"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Lock, Sparkles } from "lucide-react";
import { track } from "@/lib/analytics";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";
import { setStudioCounts } from "@/lib/transformationStore";
import type { Transformation, TxPhoto } from "@/lib/transformation";
import { BeforeAfterSlider } from "./BeforeAfterSlider";

// Photo studio (PHOTO_STUDIO=1): the analysed photos, original vs retouched
// (lib/photoStudio.ts -- light, colour, contrast, perspective; nothing added
// or removed).
//
// Locked report (iteration 4, owner's brief 2026-12-11): ONE full
// before/after -- the showcase photo chosen by the server
// (lib/studioShowcase.ts), the only one it serves full size -- then the other
// photos as compact locked thumbnails, and one secondary button to the same
// purchase. Unlocked report: every comparison, downloads and the ZIP.
//
// Photos are always named by their ORIGINAL number ("Photo 5"), the number
// the host sees on their listing today; a new place is said as such
// ("Photo 5 · position 1"). Measurements (?meta=1) are made on the small size.

export function studioUrl(analysisId: string, p: TxPhoto, opts: { full?: boolean; download?: boolean; meta?: boolean; small?: boolean } = {}): string {
  const q = new URLSearchParams();
  if (opts.full) q.set("size", "full");
  else if (opts.small || opts.meta) q.set("size", "small");
  if (opts.download) q.set("download", "1");
  if (opts.meta) q.set("meta", "1");
  const s = q.toString();
  return `/api/photo-studio/${analysisId}/${p.n}${s ? `?${s}` : ""}`;
}

interface StudioMeta {
  notes: string[];
  changed: boolean;
  impact: number;
}

function DownloadButton({ analysisId, p }: { analysisId: string; p: TxPhoto }) {
  return (
    <a
      href={studioUrl(analysisId, p, { download: true })}
      onClick={() => track("photo_studio_download_clicked", { analysisId, photo: p.n })}
      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[13px] font-semibold text-foreground hover:border-foreground/30"
    >
      <Download size={14} /> Télécharger
    </a>
  );
}

function Notes({ notes }: { notes: string[] }) {
  return (
    <>
      {notes.map((n) => (
        <span key={n} className="rounded-full bg-background px-2.5 py-1 text-[12px] text-muted">
          {n}
        </span>
      ))}
    </>
  );
}

/** "Photo 5", plus its new place when it moves ("· position 1", "· nouvelle couverture"). */
function PhotoLabel({ p, position, cover }: { p: TxPhoto; position: number | null; cover: boolean }) {
  return (
    <span className="text-[13px] font-semibold text-foreground">
      Photo {p.n}
      {cover ? <span className="font-normal text-muted"> · nouvelle couverture</span> : position !== null && position !== p.n ? <span className="font-normal text-muted"> · position {position}</span> : null}
    </span>
  );
}

export function PhotoStudio({
  tx,
  analysisId,
  showcase,
  onUnlock,
  unlockLabel,
}: {
  tx: Transformation;
  analysisId: string;
  /** Locked report: the photo the server shows full size (undefined: not known yet). */
  showcase?: number | null;
  onUnlock?: (from: string) => void;
  /** Price of the purchase, for the secondary button ("7,90 €"). */
  unlockLabel?: string;
}) {
  // Every analysed photo. Locked report with a new order: in their CURRENT order (the new order is paid; the
  // optimised gallery itself only carries the new cover).
  const photos = tx.after.orderLocked ? tx.before.gallery : tx.after.gallery;
  const locked = tx.locked;
  const ref = useInViewOnce<HTMLElement>(() => track("photo_studio_viewed", { analysisId, photos: photos.length, locked }), 0.25);
  // What the studio did to each photo (measured server-side on the pixels), keyed by photo number.
  const [metas, setMetas] = useState<Record<number, StudioMeta | null>>({});
  useEffect(() => {
    let alive = true;
    for (const p of photos) {
      fetch(studioUrl(analysisId, p, { meta: true }))
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!alive) return;
          const meta = j && Array.isArray(j.notes) ? { notes: j.notes as string[], changed: Boolean(j.changed), impact: Number(j.impact) || 0 } : null;
          setMetas((m) => ({ ...m, [p.n]: meta }));
        })
        .catch(() => alive && setMetas((m) => ({ ...m, [p.n]: null })));
    }
    return () => {
      alive = false;
    };
  }, [analysisId, photos]);

  const allIn = photos.every((p) => p.n in metas);
  const retouched = photos.filter((p) => metas[p.n]?.changed).length;
  useEffect(() => {
    if (allIn) setStudioCounts({ total: photos.length, retouched });
  }, [allIn, photos.length, retouched]);
  useEffect(() => () => setStudioCounts(null), []);

  // Unlocked: the most striking retouch leads (once every photo is measured, so it does not jump around).
  // Locked: the server's showcase photo.
  const hero = locked
    ? (photos.find((p) => p.n === showcase) ?? null)
    : allIn
      ? photos.reduce<TxPhoto | null>((best, p) => {
          const m = metas[p.n];
          if (!m?.changed) return best;
          return !best || m.impact > (metas[best.n]?.impact ?? 0) ? p : best;
        }, null)
      : null;
  const heroMeta = hero ? (metas[hero.n] ?? null) : null;
  const shownHero = useRef<number | null>(null);
  useEffect(() => {
    if (!hero || shownHero.current === hero.n) return;
    shownHero.current = hero.n;
    track("photo_studio_hero_shown", { analysisId, photo: hero.n, impact: heroMeta?.impact ?? 0, locked });
  }, [hero, heroMeta, analysisId, locked]);

  if (photos.length === 0) return null;
  const coverN = tx.after.cover?.n ?? null;
  const coverChanged = coverN !== null && tx.before.cover?.n !== coverN;
  // Positions are only said on an unlocked report (the full order is paid).
  const positionOf = (p: TxPhoto) => (locked ? null : photos.findIndex((x) => x.n === p.n) + 1);
  const rest = hero ? photos.filter((p) => p.n !== hero.n) : photos;
  const imageError = (p: TxPhoto) => () => track("photo_studio_image_error", { analysisId, photo: p.n, locked });
  const count = allIn ? retouched : null;

  return (
    <section ref={ref} id="tx-studio" className="mx-auto mt-10 max-w-5xl scroll-mt-24 sm:mt-14" aria-labelledby="studio-heading">
      <div className="mx-auto max-w-3xl">
        <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-[0.12em] text-accent-hover">
          <Sparkles size={14} /> Studio photo
        </p>
        <h2 id="studio-heading" className="mt-2 font-display text-[24px] font-semibold tracking-tight text-foreground sm:text-[30px]">
          Tes vraies photos, en version pro.
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          Lumière, couleurs et contraste corrigés photo par photo. Rien n&apos;est ajouté ni retiré : c&apos;est ton logement, tel qu&apos;il est, mieux
          photographié.
        </p>
        {!locked && (
          <a
            href={`/api/photo-studio/${analysisId}/zip`}
            onClick={() => track("photo_studio_zip_clicked", { analysisId, photos: photos.length })}
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-foreground px-5 py-3 text-[14.5px] font-semibold text-white hover:bg-foreground/90"
          >
            <Download size={16} /> Télécharger toutes les photos (ZIP)
            <span className="font-normal text-white/70">· dans l&apos;ordre recommandé</span>
          </a>
        )}
      </div>

      {/* ---------------- The one full comparison (locked) / the most visible retouch (unlocked) ---------------- */}
      {locked && showcase === undefined ? (
        <div className="mt-5 aspect-[4/3] w-full animate-pulse rounded-[26px] bg-background-alt sm:aspect-[16/9]" aria-hidden />
      ) : (
        hero && (
          <figure className="mt-5 overflow-hidden rounded-[26px] border border-accent/30 bg-card shadow-[0_30px_80px_-50px_rgba(28,26,23,0.45)]">
            {heroMeta && !heroMeta.changed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hero.url} alt={`Ta photo ${hero.n}`} className="aspect-[4/3] w-full object-cover sm:aspect-[16/9]" />
            ) : (
              <BeforeAfterSlider
                before={hero.url}
                after={studioUrl(analysisId, hero)}
                beforeLabel="Originale"
                afterLabel="Retouchée"
                alt={`Ta photo ${hero.n}`}
                sweep="inView"
                className="aspect-[4/3] w-full sm:aspect-[16/9]"
                onUsed={() => track("photo_studio_slider_used", { analysisId, photo: hero.n, hero: true, locked })}
                onAfterError={imageError(hero)}
              />
            )}
            <figcaption className="flex flex-wrap items-center gap-2 p-4 sm:p-5">
              {heroMeta?.changed !== false && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[12.5px] font-semibold text-white">
                  <Sparkles size={13} /> {locked ? "Glisse pour comparer" : "La retouche la plus visible"}
                </span>
              )}
              <PhotoLabel p={hero} position={positionOf(hero)} cover={coverChanged && hero.n === coverN} />
              {heroMeta && (heroMeta.changed ? <Notes notes={heroMeta.notes.filter((n) => !n.startsWith("Photo déjà soignée")).slice(0, 3)} /> : <Notes notes={["Déjà bien exposée : laissée telle quelle"]} />)}
              {!locked && heroMeta?.changed && (
                <span className="ml-auto">
                  <DownloadButton analysisId={analysisId} p={hero} />
                </span>
              )}
            </figcaption>
          </figure>
        )
      )}

      {/* ---------------- The other photos ---------------- */}
      {locked ? (
        rest.length > 0 && (
          <div className="mt-4 rounded-[22px] border border-border bg-card p-4 sm:p-5">
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
              {rest.slice(0, 8).map((p) => {
                const m = metas[p.n];
                return (
                  <button
                    key={p.n}
                    type="button"
                    onClick={() => {
                      track("photo_studio_locked_photo_clicked", { analysisId, photo: p.n });
                      onUnlock?.("studio_locked_photo");
                    }}
                    className="group relative aspect-square overflow-hidden rounded-xl bg-background-alt"
                    aria-label={`Photo ${p.n} : version retouchée dans l'annonce complète`}
                  >
                    {/* The small tile only (640 px): the full-size retouch is part of the paid listing. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={m?.changed ? studioUrl(analysisId, p, { small: true }) : p.url}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        // A tile that cannot be retouched falls back to the original, without the "retouchée" claim.
                        const img = e.currentTarget;
                        if (img.src !== p.url && !img.src.endsWith(p.url)) img.src = p.url;
                      }}
                    />
                    <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
                    <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-foreground shadow-sm">
                      <Lock size={12} />
                    </span>
                    <span className="absolute bottom-1.5 left-2 text-[11.5px] font-semibold text-white">Photo {p.n}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[13.5px] leading-snug text-muted">
              {allIn && retouched > 0
                ? `${retouched} photo${retouched > 1 ? "s" : ""} retouchée${retouched > 1 ? "s" : ""} au total. Toutes les versions retouchées, à télécharger, sont dans ton annonce complète.`
                : "Les versions retouchées de tes autres photos sont dans ton annonce complète."}
            </p>
            {onUnlock && unlockLabel && (
              <button
                type="button"
                onClick={() => {
                  track("transformation_cta_clicked", { analysisId, from: "studio_secondary" });
                  onUnlock("studio_secondary");
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border border-foreground/15 bg-background px-5 py-3 text-[14.5px] font-semibold text-foreground hover:border-foreground/40 sm:w-auto"
              >
                <span>
                  {count === 1 ? "Récupérer ma photo retouchée" : count !== null && count > 1 ? `Récupérer mes ${count} photos retouchées` : "Récupérer mes photos retouchées"}{" "}
                  <span className="whitespace-nowrap">— {unlockLabel}</span>
                </span>
              </button>
            )}
          </div>
        )
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {rest.map((p) => {
            const m = metas[p.n] ?? null;
            const unchanged = m !== null && !m.changed;
            return (
              <figure key={p.n} className="overflow-hidden rounded-[22px] border border-border bg-card">
                {unchanged ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt={`Ta photo ${p.n}`} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                ) : (
                  <BeforeAfterSlider
                    before={p.url}
                    after={studioUrl(analysisId, p)}
                    beforeLabel="Originale"
                    afterLabel="Retouchée"
                    alt={`Ta photo ${p.n}`}
                    className="aspect-[4/3] w-full"
                    onUsed={() => track("photo_studio_slider_used", { analysisId, photo: p.n })}
                    onAfterError={imageError(p)}
                  />
                )}
                <figcaption className="flex flex-wrap items-center gap-2 p-4">
                  <PhotoLabel p={p} position={positionOf(p)} cover={coverChanged && p.n === coverN} />
                  {unchanged ? (
                    <span className="rounded-full bg-score-high/10 px-2.5 py-1 text-[12px] font-semibold text-score-high">Déjà bien exposée : laissée telle quelle</span>
                  ) : (
                    <Notes notes={(m?.notes ?? []).slice(0, 3)} />
                  )}
                  {!unchanged && (
                    <span className="ml-auto">
                      <DownloadButton analysisId={analysisId} p={p} />
                    </span>
                  )}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </section>
  );
}
