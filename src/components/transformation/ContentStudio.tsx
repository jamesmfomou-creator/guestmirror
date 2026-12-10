"use client";

import { AlertTriangle, ArrowDown, ArrowUp, Lock } from "lucide-react";
import { track } from "@/lib/analytics";
import { CopyButton } from "@/components/ui/CopyButton";
import type { Transformation } from "@/lib/transformation";

// "Tes contenus prêts à publier": what GuestMirror has already done for the
// host -- title(s), full description, photo order -- each with a copy
// button. Locked page: the same blocks as placeholders (grey bars, never
// fake text) and real counts, with one way to unlock.

function Block({ title, kicker, children, action }: { title: string; kicker?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-[22px] border border-border bg-card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          {kicker && <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-2">{kicker}</p>}
          <h3 className="text-[17px] font-semibold text-foreground">{title}</h3>
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function LockedBlock({ title, detail, onUnlock }: { title: string; detail: string; onUnlock?: () => void }) {
  return (
    <div className="relative overflow-hidden rounded-[22px] border border-border bg-card p-5 sm:p-6">
      <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-2">
        <Lock size={12} /> Prêt, à débloquer
      </div>
      <h3 className="mt-1 text-[17px] font-semibold text-foreground">{title}</h3>
      <p className="mt-1 text-[14px] text-muted">{detail}</p>
      <div aria-hidden className="mt-4 space-y-2">
        <div className="h-3 w-[90%] rounded-full bg-background-alt" />
        <div className="h-3 w-[75%] rounded-full bg-background-alt" />
      </div>
      {onUnlock && (
        <button type="button" onClick={onUnlock} className="mt-4 text-[14px] font-semibold text-accent-hover hover:underline">
          Débloquer
        </button>
      )}
    </div>
  );
}

export function ContentStudio({ tx, analysisId, pro, onUnlock }: { tx: Transformation; analysisId: string; pro: boolean; onUnlock?: () => void }) {
  const copied = (what: string) => () => track("transformation_copy_clicked", { analysisId, what, pro });

  if (tx.locked) {
    return (
      <div className="mx-auto mt-14 max-w-3xl">
        <h2 className="font-display text-[22px] font-semibold tracking-tight text-foreground sm:text-[26px]">Tes contenus prêts à publier</h2>
        <p className="mt-2 text-[15px] text-muted">GuestMirror a déjà fait le travail. Il ne reste qu&apos;à copier-coller dans ton annonce.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {tx.titleVariantCount > 0 && (
            <LockedBlock
              title={tx.titleVariantCount > 1 ? `${tx.titleVariantCount} titres prêts à copier` : "Ton titre prêt à copier"}
              detail="Tous dans la limite de 50 caractères d'Airbnb."
              onUnlock={onUnlock}
            />
          )}
          {tx.after.description && <LockedBlock title="Ta description complète" detail="Réécrite pour ton logement, prête à publier." onUnlock={onUnlock} />}
          {tx.photosAnalysed > 1 && (
            <LockedBlock title="L'ordre de tes photos" detail={`Tes ${tx.photosAnalysed} photos classées, avec la raison de chaque place.`} onUnlock={onUnlock} />
          )}
          {tx.actionCount > 0 && <LockedBlock title="Ton plan d'action" detail={`${tx.actionCount} étapes dans l'ordre où les faire.`} onUnlock={onUnlock} />}
        </div>
      </div>
    );
  }

  let step = 0;
  const nextStep = () => `Étape ${++step}`;
  const orderText = tx.after.gallery.map((p, i) => `${i + 1}. Photo ${p.n}${p.galleryPosition ? ` (aujourd'hui en position ${p.galleryPosition})` : ""}`).join("\n");

  return (
    <div className="mx-auto mt-14 max-w-3xl" id="tx-studio">
      <h2 className="font-display text-[22px] font-semibold tracking-tight text-foreground sm:text-[26px]">Tes contenus prêts à publier</h2>
      <p className="mt-2 text-[15px] text-muted">Copie-les dans {pro ? "l'annonce" : "ton annonce"}. Rien n&apos;est modifié automatiquement sur Airbnb.</p>

      <div className="mt-5 space-y-4">
        {tx.titleVariants.length > 0 && (
          <Block title="Titres" kicker={nextStep()}>
            <ul className="space-y-2.5">
              {tx.titleVariants.map((t, i) => (
                <li key={t} className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 ${i === 0 ? "bg-accent-soft/50 ring-1 ring-accent/30" : "bg-background"}`}>
                  <span className="min-w-0">
                    {i === 0 && <span className="mb-0.5 block text-[11.5px] font-bold uppercase tracking-[0.08em] text-accent-hover">Recommandé</span>}
                    <span className="text-[15.5px] font-semibold text-foreground">{t}</span>
                    <span className="ml-2 text-[12.5px] text-muted-2 tabular-nums">{[...t].length}/50</span>
                  </span>
                  <CopyButton text={t} onCopied={copied(i === 0 ? "title_main" : "title_variant")} />
                </li>
              ))}
            </ul>
          </Block>
        )}

        {tx.after.description && (
          <Block title="Description" kicker={nextStep()} action={<CopyButton text={tx.after.description} label="Copier la description" onCopied={copied("description")} />}>
            <div className="max-h-[340px] overflow-y-auto whitespace-pre-line rounded-2xl bg-background p-4 text-[14.5px] leading-[1.7] text-foreground/90">{tx.after.description}</div>
            {tx.after.descriptionToFill.length > 0 && (
              <div className="mt-3 rounded-2xl border border-[#94531a]/30 bg-[#fbeee0] p-4 text-[14px] leading-relaxed text-[#94531a]">
                <p className="font-semibold">Avant de publier, remplace ce passage par tes vraies informations :</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5">
                  {tx.after.descriptionToFill.map((t) => (
                    <li key={t}>« {t} »</li>
                  ))}
                </ul>
              </div>
            )}
            {tx.after.descriptionToCheck.length > 0 && (
              <div className="mt-3 rounded-2xl border border-[#94531a]/30 bg-[#fbeee0] p-4 text-[14px] leading-relaxed text-[#94531a]">
                <p className="font-semibold">À vérifier avant de publier : ces éléments n&apos;apparaissent ni dans ton annonce actuelle ni sur tes photos.</p>
                <p className="mt-1">{tx.after.descriptionToCheck.join(", ")}. Garde-les seulement s&apos;ils sont exacts, sinon retire-les.</p>
              </div>
            )}
            {tx.missingInformation.length > 0 && (
              <div className="mt-4 rounded-2xl border border-score-mid/30 bg-score-mid/5 p-4">
                <p className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                  <AlertTriangle size={14} className="text-score-mid" /> À compléter toi-même avant de publier
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] text-muted">
                  {tx.missingInformation.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            )}
          </Block>
        )}

        {tx.after.gallery.length > 1 && (
          <Block title="Ordre de publication des photos" kicker={nextStep()} action={<CopyButton text={orderText} label="Copier l'ordre" onCopied={copied("photo_order")} />}>
            <ol className="grid gap-3 sm:grid-cols-2">
              {tx.after.gallery.map((p, i) => {
                const was = tx.before.gallery.findIndex((b) => b.n === p.n);
                const move = was === -1 ? 0 : was - i;
                return (
                  <li key={p.n} className="flex gap-3 rounded-2xl bg-background p-3">
                    <div className="relative shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={`Ta photo ${p.n}`} className="h-20 w-24 rounded-xl object-cover" loading="lazy" />
                      <span className="absolute -top-2 -left-2 flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[12px] font-bold text-white">{i + 1}</span>
                    </div>
                    <div className="min-w-0 text-[13.5px]">
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                        Photo {p.n}
                        {i === 0 && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-bold text-accent-hover">Couverture</span>}
                        {move > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-score-high">
                            <ArrowUp size={12} /> {move}
                          </span>
                        )}
                        {move < 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-muted">
                            <ArrowDown size={12} /> {-move}
                          </span>
                        )}
                        {p.score !== null && <span className={`text-[12px] font-semibold ${p.weak ? "text-score-low" : "text-muted"}`}>{p.score}/100</span>}
                      </p>
                      {p.note && <p className="mt-1 line-clamp-3 leading-snug text-muted">{p.note}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
            {tx.galleryTotal !== null && tx.galleryTotal > tx.after.gallery.length && (
              <p className="mt-3 text-[12.5px] text-muted-2">
                Classement des {tx.after.gallery.length} premières photos, celles que les voyageurs voient d&apos;abord. Les suivantes restent à leur place.
              </p>
            )}
          </Block>
        )}
      </div>
    </div>
  );
}
