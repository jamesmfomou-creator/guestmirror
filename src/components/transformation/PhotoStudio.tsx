"use client";

import { useEffect, useState } from "react";
import { Download, Lock, Sparkles } from "lucide-react";
import { track } from "@/lib/analytics";
import { useInViewOnce } from "@/lib/tracking/useInViewOnce";
import type { Transformation, TxPhoto } from "@/lib/transformation";
import { BeforeAfterSlider } from "./BeforeAfterSlider";

// Photo studio (prototype, PHOTO_STUDIO=1): every analysed photo, original
// vs retouched (lib/photoStudio.ts -- light, colour, contrast, levelling;
// nothing added or removed). The comparison is free; the full-quality files
// are part of the paid report.

export function studioUrl(analysisId: string, p: TxPhoto, opts: { full?: boolean; download?: boolean; meta?: boolean } = {}): string {
  const q = new URLSearchParams();
  if (opts.full) q.set("size", "full");
  if (opts.download) q.set("download", "1");
  if (opts.meta) q.set("meta", "1");
  const s = q.toString();
  return `/api/photo-studio/${analysisId}/${p.n}${s ? `?${s}` : ""}`;
}

function StudioCard({ analysisId, p, index, locked, onUnlock }: { analysisId: string; p: TxPhoto; index: number; locked: boolean; onUnlock?: () => void }) {
  const [notes, setNotes] = useState<string[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(studioUrl(analysisId, p, { meta: true }))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && setNotes(Array.isArray(j?.notes) ? j.notes : []))
      .catch(() => alive && setNotes([]));
    return () => {
      alive = false;
    };
  }, [analysisId, p]);

  return (
    <figure className="overflow-hidden rounded-[22px] border border-border bg-card">
      <BeforeAfterSlider
        before={p.url}
        after={studioUrl(analysisId, p)}
        beforeLabel="Originale"
        afterLabel="Retouchée"
        alt={`Ta photo ${p.n}`}
        className="aspect-[4/3] w-full"
        onUsed={() => track("photo_studio_slider_used", { analysisId, photo: p.n, position: index + 1 })}
      />
      <figcaption className="flex flex-wrap items-center gap-2 p-4">
        <span className="text-[13px] font-semibold text-foreground">Photo {index + 1}</span>
        {(notes ?? []).slice(0, 3).map((n) => (
          <span key={n} className="rounded-full bg-background px-2.5 py-1 text-[12px] text-muted">
            {n}
          </span>
        ))}
        <span className="ml-auto">
          {locked ? (
            onUnlock && (
              <button type="button" onClick={onUnlock} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-hover hover:underline">
                <Lock size={13} /> Fichier HD
              </button>
            )
          ) : (
            <a
              href={studioUrl(analysisId, p, { download: true })}
              onClick={() => track("photo_studio_download_clicked", { analysisId, photo: p.n })}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[13px] font-semibold text-foreground hover:border-foreground/30"
            >
              <Download size={14} /> Télécharger
            </a>
          )}
        </span>
      </figcaption>
    </figure>
  );
}

export function PhotoStudio({ tx, analysisId, onUnlock }: { tx: Transformation; analysisId: string; onUnlock?: () => void }) {
  const photos = tx.after.gallery;
  const ref = useInViewOnce<HTMLElement>(() => track("photo_studio_viewed", { analysisId, photos: photos.length, locked: tx.locked }), 0.25);
  if (photos.length === 0) return null;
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
          Lumière, couleurs, contraste et redressement corrigés automatiquement. Rien n&apos;est ajouté ni retiré : c&apos;est ton logement, tel qu&apos;il est,
          mieux photographié. Fais glisser pour comparer.
        </p>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {photos.map((p, i) => (
          <StudioCard key={p.n} analysisId={analysisId} p={p} index={i} locked={tx.locked} onUnlock={onUnlock} />
        ))}
      </div>
    </section>
  );
}
