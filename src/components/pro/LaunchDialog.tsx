"use client";

import { useEffect, useRef } from "react";
import type { PropertyView } from "@/lib/b2b/portfolio";

// Confirmation before a grouped analysis: what will be analysed, what it
// uses, what is left. Shown in the page (not window.confirm) so the owner
// sees the cost before anything starts.

export function LaunchDialog({
  properties,
  startable,
  onConfirm,
  onClose,
}: {
  properties: PropertyView[];
  startable: number;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const n = Math.min(properties.length, startable);
  const left = properties.length - n;
  const minutes = Math.max(1, Math.ceil(n / 2) * 2);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="launch-title"
      className="m-auto w-[min(92vw,30rem)] rounded-3xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/40"
      data-launch-dialog
    >
      <div className="p-6">
        <h2 id="launch-title" className="text-lg font-semibold tracking-tight">
          Lancer l&apos;analyse de {n} logement{n > 1 ? "s" : ""}
        </h2>
        <ul className="mt-3 max-h-48 space-y-1 overflow-auto text-[14px] text-muted">
          {properties.slice(0, n).map((p) => (
            <li key={p.id} className="truncate">
              · {p.name} <span className="text-muted-2">({p.platformLabel})</span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-1.5 rounded-2xl bg-background-alt px-4 py-3 text-[14px]">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Analyses utilisées</dt>
            <dd className="font-semibold">{n}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Restantes ensuite</dt>
            <dd className="font-semibold">{Math.max(0, startable - n)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Durée estimée</dt>
            <dd className="font-semibold">environ {minutes} min</dd>
          </div>
        </dl>
        {left > 0 && (
          <p className="mt-3 text-[13.5px] text-score-mid">
            {left} logement{left > 1 ? "s" : ""} de ta sélection ne ser{left > 1 ? "ont" : "a"} pas analysé{left > 1 ? "s" : ""} : il ne te reste que {startable} analyse{startable > 1 ? "s" : ""}.
          </p>
        )}
        <p className="mt-3 text-[13px] leading-relaxed text-muted-2">
          Une analyse qui échoue n&apos;est pas décomptée. Garde cet onglet ouvert pendant l&apos;analyse ; si tu le fermes, tu pourras la reprendre.
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => ref.current?.close()} className="rounded-full px-4 py-2.5 text-[14.5px] font-medium text-muted hover:text-foreground">
            Annuler
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              ref.current?.close();
            }}
            className="btn-sheen rounded-full bg-accent px-6 py-2.5 text-[15px] font-semibold text-accent-foreground hover:bg-accent-hover"
          >
            Lancer l&apos;analyse
          </button>
        </div>
      </div>
    </dialog>
  );
}
