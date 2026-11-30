"use client";

import { useState } from "react";
import { Link2, PencilLine, X } from "lucide-react";
import { detectPlatform, PLATFORMS, PLATFORM_IDS, type PlatformId } from "@/lib/platforms";
import { fileToBase64 } from "@/lib/files";
import type { PropertyView } from "@/lib/b2b/portfolio";
import { proFetch, ProApiError } from "./api";

const MAX_PHOTOS = 10;

const inputClass =
  "w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[15px] text-foreground placeholder:text-muted-2 focus:border-foreground/30 focus:outline-none";

/** Text shown under a pasted link: what GuestMirror will do with it. */
function linkHint(platform: PlatformId | null, autoFetch: boolean): string | null {
  if (!platform) return null;
  const p = PLATFORMS[platform];
  if (!p.analysisReady) return `${p.label} reconnu. L'analyse de ces annonces arrive bientôt : tu peux déjà ajouter le logement.`;
  if (p.linkFetch && autoFetch) return `${p.label} reconnu : l'annonce sera lue automatiquement au moment de l'analyse.`;
  if (p.linkFetch) return `${p.label} reconnu. La lecture automatique est désactivée : ajoute ensuite les photos (import manuel).`;
  return `${p.label} reconnu : ajoute ensuite les photos de l'annonce (import manuel).`;
}

/** Uploads photos one by one (compressed in the browser). Returns the last property state. */
export async function uploadPhotos(
  propertyId: string,
  files: File[],
  onProgress: (done: number) => void
): Promise<PropertyView | null> {
  let last: PropertyView | null = null;
  for (let i = 0; i < files.length; i++) {
    const img = await fileToBase64(files[i]);
    const res = await proFetch<{ property: PropertyView }>(`/api/pro/properties/${propertyId}/images`, { method: "POST", body: img });
    last = res.property;
    onProgress(i + 1);
  }
  return last;
}

export function AddPropertyPanel({
  autoFetch,
  onAdded,
  onClose,
}: {
  autoFetch: boolean;
  onAdded: (p: PropertyView) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"link" | "manual">("link");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<PlatformId>("airbnb");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const detected = url.trim() ? detectPlatform(url) : null;

  async function submit() {
    setError(null);
    try {
      if (tab === "link") {
        if (!detected) return setError("Colle le lien complet de l'annonce (https://…).");
        setBusy("Ajout…");
        const { property } = await proFetch<{ property: PropertyView }>("/api/pro/properties", {
          method: "POST",
          body: { kind: "link", url: url.trim(), name: name.trim() || null },
        });
        onAdded(property);
      } else {
        if (!name.trim()) return setError("Donne un nom au logement.");
        setBusy("Ajout…");
        const { property } = await proFetch<{ property: PropertyView }>("/api/pro/properties", {
          method: "POST",
          body: {
            kind: "manual",
            name: name.trim(),
            platform,
            url: url.trim() || null,
            title: title.trim() || null,
            description: description.trim() || null,
          },
        });
        let final = property;
        if (files.length) {
          final = (await uploadPhotos(property.id, files, (n) => setBusy(`Photos ${n}/${files.length}…`))) ?? property;
        }
        onAdded(final);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ProApiError ? err.message : "L'ajout n'a pas abouti. Réessaie.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card mt-5 p-5 sm:p-6" aria-labelledby="add-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="add-title" className="text-lg font-semibold tracking-tight text-foreground">
          Ajouter un logement
        </h2>
        <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-full p-1.5 text-muted hover:bg-background-alt hover:text-foreground">
          <X size={18} />
        </button>
      </div>

      <div role="tablist" className="mt-4 inline-flex rounded-full border border-border bg-background p-1 text-[14px]">
        {(
          [
            ["link", "Par lien", Link2],
            ["manual", "Import manuel", PencilLine],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition-colors ${
              tab === id ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            <Icon size={14} aria-hidden /> {label}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-3">
        {tab === "link" ? (
          <>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Lien de l&apos;annonce</span>
              <input
                className={`${inputClass} mt-1.5`}
                inputMode="url"
                placeholder="https://www.airbnb.fr/rooms/…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            {url.trim() && (
              <p className="text-[13px] text-muted">{detected ? linkHint(detected, autoFetch) : "Ce texte ne ressemble pas à un lien d'annonce."}</p>
            )}
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Nom du logement (facultatif)</span>
              <input className={`${inputClass} mt-1.5`} placeholder="Ex. Studio Vieux-Port" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-[13px] font-medium text-foreground">Nom du logement</span>
                <input className={`${inputClass} mt-1.5`} placeholder="Ex. Studio Vieux-Port" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="block">
                <span className="text-[13px] font-medium text-foreground">Plateforme</span>
                <select className={`${inputClass} mt-1.5`} value={platform} onChange={(e) => setPlatform(e.target.value as PlatformId)}>
                  {PLATFORM_IDS.filter((p) => p !== "unknown").map((p) => (
                    <option key={p} value={p}>
                      {PLATFORMS[p].label}
                      {PLATFORMS[p].analysisReady ? "" : " (bientôt)"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Titre de l&apos;annonce</span>
              <input className={`${inputClass} mt-1.5`} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Description</span>
              <textarea className={`${inputClass} mt-1.5 min-h-28`} value={description} maxLength={8000} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Photos de l&apos;annonce (dans l&apos;ordre, {MAX_PHOTOS} max.)</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="mt-1.5 block w-full text-[14px] text-muted file:mr-3 file:rounded-full file:border-0 file:bg-accent-soft file:px-4 file:py-2 file:font-semibold file:text-accent-hover"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS))}
              />
              {files.length > 0 && <span className="mt-1 block text-[12.5px] text-muted-2">{files.length} photo{files.length > 1 ? "s" : ""} sélectionnée{files.length > 1 ? "s" : ""}</span>}
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Lien de l&apos;annonce (facultatif)</span>
              <input className={`${inputClass} mt-1.5`} inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
          </>
        )}
      </div>

      {error && <p className="mt-3 text-[14px] text-score-low">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={busy !== null}
          className="inline-flex items-center justify-center rounded-full bg-accent px-5 py-2.5 text-[15px] font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ?? "Ajouter le logement"}
        </button>
        <p className="text-[12.5px] text-muted-2">Rien n&apos;est analysé ni facturé à l&apos;ajout.</p>
      </div>
    </section>
  );
}
