"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Lock, Sparkles } from "lucide-react";
import { track } from "@/lib/analytics";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";
import type { Transformation, TxPhoto } from "@/lib/transformation";
import { BeforeAfterSlider } from "./BeforeAfterSlider";

// Photo studio (prototype, PHOTO_STUDIO=1): every analysed photo, original
// vs retouched (lib/photoStudio.ts -- light, colour, contrast, perspective;
// nothing added or removed). The most visible retouch leads, measured on the
// pixels; a photo that needed nothing is said so. The comparison is free;
// the full-quality files are part of the paid report.

export function studioUrl(analysisId: string, p: TxPhoto, opts: { full?: boolean; download?: boolean; meta?: boolean; small?: boolean } = {}): string {
  const q = new URLSearchParams();
  if (opts.full) q.set("size", "full");
  else if (opts.small) q.set("size", "small");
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

function DownloadOrLock({ analysisId, p, locked, onUnlock }: { analysisId: string; p: TxPhoto; locked: boolean; onUnlock?: () => void }) {
  return locked ? (
    onUnlock ? (
      <button type="button" onClick={onUnlock} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-hover hover:underline">
        <Lock size={13} /> Fichier HD
      </button>
    ) : null
  ) : (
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

function StudioCard({
  analysisId,
  p,
  index,
  meta,
  locked,
  onUnlock,
}: {
  analysisId: string;
  p: TxPhoto;
  index: number;
  meta: StudioMeta | null;
  locked: boolean;
  onUnlock?: () => void;
}) {
  // A photo the studio found nothing to improve on is said so, and shown as it is: no fake before/after.
  const unchanged = meta !== null && !meta.changed;
  return (
    <figure className="overflow-hidden rounded-[22px] border border-border bg-card">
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
          onUsed={() => track("photo_studio_slider_used", { analysisId, photo: p.n, position: index + 1 })}
        />
      )}
      <figcaption className="flex flex-wrap items-center gap-2 p-4">
        <span className="text-[13px] font-semibold text-foreground">Photo {index + 1}</span>
        {unchanged ? (
          <span className="rounded-full bg-score-high/10 px-2.5 py-1 text-[12px] font-semibold text-score-high">Déjà bien exposée : laissée telle quelle</span>
        ) : (
          <Notes notes={(meta?.notes ?? []).slice(0, 3)} />
        )}
        {!unchanged && (
          <span className="ml-auto">
            <DownloadOrLock analysisId={analysisId} p={p} locked={locked} onUnlock={onUnlock} />
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function PhotoStudio({ tx, analysisId, onUnlock }: { tx: Transformation; analysisId: string; onUnlock?: () => void }) {
  const photos = tx.after.gallery;
  const ref = useInViewOnce<HTMLElement>(() => track("photo_studio_viewed", { analysisId, photos: photos.length, locked: tx.locked }), 0.25);
  // What the studio did to each photo (computed server-side on the pixels), keyed by photo number.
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
  // The most striking retouch leads the studio (only once every photo is measured, so it does not jump around).
  const hero = allIn
    ? photos.reduce<TxPhoto | null>((best, p) => {
        const m = metas[p.n];
        if (!m?.changed) return best;
        return !best || m.impact > (metas[best.n]?.impact ?? 0) ? p : best;
      }, null)
    : null;
  const heroMeta = hero ? metas[hero.n] : null;
  const heroIndex = hero ? photos.findIndex((p) => p.n === hero.n) : -1;
  const shownHero = useRef<number | null>(null);
  useEffect(() => {
    if (!hero || shownHero.current === hero.n) return;
    shownHero.current = hero.n;
    track("photo_studio_hero_shown", { analysisId, photo: hero.n, impact: heroMeta?.impact ?? 0 });
  }, [hero, heroMeta, analysisId]);

  if (photos.length === 0) return null;
  const rest = hero ? photos.filter((p) => p.n !== hero.n) : photos;
  return (
    <section ref={ref} className="mx-auto mt-14 max-w-5xl" aria-labelledby="studio-heading">
      <div className="mx-auto max-w-3xl">
        <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-[0.12em] text-accent-hover">
          <Sparkles size={14} /> Studio photo
        </p>
        <h2 id="studio-heading" className="mt-2 font-display text-[24px] font-semibold tracking-tight text-foreground sm:text-[30px]">
          Tes vraies photos, en version pro.
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          Lumière, couleurs, contraste et perspective corrigés photo par photo. Rien n&apos;est ajouté ni retiré : c&apos;est ton logement, tel qu&apos;il est,
          mieux photographié. Fais glisser pour comparer.
        </p>
        {!tx.locked && (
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

      {hero && heroMeta && (
        <figure className="mt-6 overflow-hidden rounded-[26px] border border-accent/30 bg-card shadow-[0_30px_80px_-50px_rgba(28,26,23,0.45)]">
          <BeforeAfterSlider
            before={hero.url}
            after={studioUrl(analysisId, hero)}
            beforeLabel="Originale"
            afterLabel="Retouchée"
            alt={`Ta photo ${hero.n}`}
            sweep="inView"
            className="aspect-[4/3] w-full sm:aspect-[16/9]"
            onUsed={() => track("photo_studio_slider_used", { analysisId, photo: hero.n, position: heroIndex + 1, hero: true })}
          />
          <figcaption className="flex flex-wrap items-center gap-2 p-4 sm:p-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[12.5px] font-semibold text-white">
              <Sparkles size={13} /> La retouche la plus visible
            </span>
            <span className="text-[13px] font-semibold text-foreground">Photo {heroIndex + 1}</span>
            <Notes notes={heroMeta.notes.filter((n) => !n.startsWith("Photo déjà soignée")).slice(0, 4)} />
            <span className="ml-auto">
              <DownloadOrLock analysisId={analysisId} p={hero} locked={tx.locked} onUnlock={onUnlock} />
            </span>
          </figcaption>
        </figure>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {rest.map((p) => {
          const i = photos.findIndex((x) => x.n === p.n);
          return <StudioCard key={p.n} analysisId={analysisId} p={p} index={i} meta={metas[p.n] ?? null} locked={tx.locked} onUnlock={onUnlock} />;
        })}
      </div>
    </section>
  );
}
