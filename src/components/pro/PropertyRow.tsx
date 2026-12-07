"use client";

import { useState } from "react";
import Link from "next/link";
import { Home, Trash2, X } from "lucide-react";
import type { PropertyView } from "@/lib/b2b/portfolio";
import { proFetch, ProApiError } from "./api";
import { uploadPhotos } from "./AddPropertyPanel";
import { PARIS, READINESS } from "./labels";
import { PRIORITY_BELOW, PRO, scoreTone } from "./tone";

const TONE = {
  ok: "bg-[#e6f2ea] text-[#2c6b45]",
  todo: "bg-[#fbeee0] text-[#94531a]",
  wait: "bg-background-alt text-muted",
} as const;

const inputClass =
  "w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[15px] text-foreground focus:border-foreground/30 focus:outline-none";

export function PropertyRow({
  property: p,
  selected,
  onToggle,
  onChange,
  onRemoved,
  disabled,
  analysing = false,
}: {
  property: PropertyView;
  selected: boolean;
  onToggle: (checked: boolean) => void;
  onChange: (p: PropertyView) => void;
  onRemoved: (id: string) => void;
  disabled: boolean;
  /** Queued or running in a grouped analysis right now. */
  analysing?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const r = READINESS[p.readiness];
  const date = p.last ? new Date(p.last.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: PARIS }) : null;
  const priority = p.last !== null && p.last.score < PRIORITY_BELOW;
  const reportHref = p.last ? `/result/${p.last.analysisId}?from=logements` : null;

  async function remove() {
    if (!window.confirm(`Retirer « ${p.name} » de tes logements ? Ses rapports restent dans ton espace.`)) return;
    try {
      await proFetch(`/api/pro/properties/${p.id}`, { method: "DELETE" });
      onRemoved(p.id);
    } catch (err) {
      window.alert(err instanceof ProApiError ? err.message : "Le logement n'a pas pu être retiré.");
    }
  }

  return (
    <li className={`py-3.5 ${priority ? "-mx-3 rounded-2xl bg-[#f8e6e6]/45 px-3 sm:-mx-4 sm:px-4" : ""}`} data-property-row={p.id} data-priority={priority || undefined}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Sélectionner ${p.name}`}
          className="mt-3.5 h-5 w-5 shrink-0 accent-[#b8522d] sm:mt-5"
          checked={selected}
          disabled={disabled || p.readiness !== "ready"}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <Thumb src={p.thumbnail} name={p.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 truncate text-[15.5px] font-semibold text-foreground">{p.name}</p>
            <span className="rounded-full border border-border px-2 py-0.5 text-[11.5px] font-medium text-muted">{p.platformLabel}</span>
            {analysing ? (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-[#a94e2b]">Analyse en cours</span>
            ) : p.readiness !== "ready" ? (
              <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TONE[r.tone]}`}>{r.label}</span>
            ) : null}
            {priority && !analysing && <span className="rounded-full bg-[#a83a3a] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">Priorité</span>}
          </div>
          <p className="mt-1 text-[13px] text-muted">
            {p.source === "link" ? "Ajouté par lien" : "Import manuel"}
            {p.photos.length > 0 ? ` · ${p.photos.length} photo${p.photos.length > 1 ? "s" : ""}` : ""}
            {p.last ? ` · Analysé le ${date}` : " · Jamais analysé"}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] font-semibold">
            {reportHref && (
              <Link href={reportHref} className={`${PRO.link} underline-offset-4 hover:underline`}>
                {p.last?.unlocked ? "Voir le rapport" : "Voir le diagnostic"}
              </Link>
            )}
            <button type="button" onClick={() => setEditing((v) => !v)} className="text-foreground underline-offset-4 hover:underline">
              {p.readiness === "manual_import_required" ? "Ajouter les photos" : "Modifier"}
            </button>
            <button type="button" onClick={remove} className="inline-flex items-center gap-1 text-muted underline-offset-4 hover:text-[#a83a3a] hover:underline">
              <Trash2 size={13} aria-hidden /> Retirer
            </button>
          </div>
        </div>
        <ScoreBadge score={p.last?.score ?? null} href={reportHref} />
      </div>
      {editing && <EditPanel property={p} onSaved={onChange} onClose={() => setEditing(false)} />}
    </li>
  );
}

/** The owner's photo (imported, or stored with the last report), else a neutral placeholder. */
function Thumb({ src, name }: { src: string | null; name: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-background-alt text-muted sm:h-16 sm:w-24" aria-hidden data-thumb="placeholder">
        <Home size={20} strokeWidth={1.6} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={`Photo de ${name}`} loading="lazy" onError={() => setBroken(true)} className="h-12 w-12 shrink-0 rounded-xl border border-border object-cover sm:h-16 sm:w-24" data-thumb="photo" />
  );
}

/**
 * The last GuestMirror score, large and coloured by level. It rates how the
 * listing is presented to a traveller; it is not a booking forecast.
 */
function ScoreBadge({ score, href }: { score: number | null; href: string | null }) {
  if (score === null) {
    return (
      <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed sm:h-16 border-border text-center sm:w-20" data-score="none">
        <span className="text-[18px] font-semibold leading-none text-muted">—</span>
        <span className="mt-1 text-[10.5px] text-muted">Pas de score</span>
      </div>
    );
  }
  const t = scoreTone(score);
  const body = (
    <>
      <span className={`text-[21px] font-bold leading-none tabular-nums sm:text-[24px] ${t.ink}`}>{score}</span>
      <span className={`mt-1 text-[10.5px] font-semibold leading-tight ${t.ink}`}>{t.label}</span>
    </>
  );
  const cls = `flex h-14 w-14 shrink-0 sm:h-16 flex-col items-center justify-center rounded-2xl text-center ring-1 sm:w-20 ${t.bg} ${t.ring}`;
  return href ? (
    <Link href={href} className={cls} aria-label={`Score GuestMirror ${score} sur 100, ${t.label} : voir le rapport`} title="Score GuestMirror : qualité de la présentation vue par un voyageur, pas une prévision de réservations" data-score={score}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-score={score}>{body}</div>
  );
}

function EditPanel({ property: p, onSaved, onClose }: { property: PropertyView; onSaved: (p: PropertyView) => void; onClose: () => void }) {
  const [name, setName] = useState(p.name);
  const [title, setTitle] = useState(p.manualTitle ?? "");
  const [description, setDescription] = useState(p.manualDescription ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const room = 10 - p.photos.length;

  async function save() {
    setError(null);
    setBusy("Enregistrement…");
    try {
      let { property } = await proFetch<{ property: PropertyView }>(`/api/pro/properties/${p.id}`, {
        method: "PATCH",
        body: { name: name.trim() || p.name, title: title.trim() || null, description: description.trim() || null },
      });
      if (files.length) {
        const up = await uploadPhotos(p.id, files.slice(0, room), (n) => setBusy(`Photos ${n}/${Math.min(files.length, room)}…`));
        if (up) property = { ...up, last: property.last };
      }
      onSaved(property);
      onClose();
    } catch (err) {
      setError(err instanceof ProApiError ? err.message : "L'enregistrement n'a pas abouti.");
    } finally {
      setBusy(null);
    }
  }

  async function removePhoto(path: string) {
    try {
      const { property } = await proFetch<{ property: PropertyView | null }>(`/api/pro/properties/${p.id}/images`, { method: "DELETE", body: { path } });
      if (property) onSaved({ ...property, last: p.last });
    } catch (err) {
      setError(err instanceof ProApiError ? err.message : "La photo n'a pas pu être retirée.");
    }
  }

  return (
    <div className="mt-3 rounded-2xl border border-border bg-background p-4 sm:ml-7">
      <div className="space-y-3">
        <label className="block">
          <span className="text-[13px] font-medium text-foreground">Nom</span>
          <input className={`${inputClass} mt-1.5`} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="text-[13px] font-medium text-foreground">Titre de l&apos;annonce</span>
          <input className={`${inputClass} mt-1.5`} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="block">
          <span className="text-[13px] font-medium text-foreground">Description</span>
          <textarea className={`${inputClass} mt-1.5 min-h-24`} value={description} maxLength={8000} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {p.photos.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Photos importées">
            {p.photos.map((ph, i) => (
              <li key={ph.path} className="relative h-16 w-20 overflow-hidden rounded-lg border border-border bg-background-alt">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {ph.url && <img src={ph.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />}
                <button
                  type="button"
                  aria-label={`Retirer la photo ${i + 1}`}
                  onClick={() => removePhoto(ph.path)}
                  className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {room > 0 && (
          <label className="block">
            <span className="text-[13px] font-medium text-foreground">Ajouter des photos ({room} restantes)</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="mt-1.5 block w-full text-[14px] text-muted file:mr-3 file:rounded-full file:border-0 file:bg-accent-soft file:px-4 file:py-2 file:font-semibold file:text-[#a94e2b]"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
        )}
      </div>
      {error && <p className="mt-3 text-[14px] text-[#a83a3a]">{error}</p>}
      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy !== null}
          className={`rounded-full px-4 py-2 text-[14px] font-semibold disabled:opacity-60 ${PRO.btn}`}
        >
          {busy ?? "Enregistrer"}
        </button>
        <button type="button" onClick={onClose} className="rounded-full px-3 py-2 text-[14px] font-medium text-muted hover:text-foreground">
          Annuler
        </button>
      </div>
    </div>
  );
}
