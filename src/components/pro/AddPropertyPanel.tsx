"use client";

import { useState } from "react";
import { Link2, ListPlus, PencilLine, X } from "lucide-react";
import { detectPlatform, PLATFORMS, PLATFORM_IDS, type PlatformId } from "@/lib/platforms";
import { fileToBase64 } from "@/lib/files";
import type { PropertyView } from "@/lib/b2b/portfolio";
import { proFetch, ProApiError } from "./api";
import { BULK_MAX, BULK_STATUS_LABEL, planBulkLinks, type BulkLine } from "@/lib/b2b/bulkLinks";
import { PRO } from "./tone";

const MAX_PHOTOS = 10;

const inputClass =
  "w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[16px] text-foreground placeholder:text-muted focus:border-foreground/30 focus:outline-none sm:text-[15px]";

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
  existingUrls,
  initialTab = "link",
  onAdded,
  onClose,
}: {
  autoFetch: boolean;
  /** Listing links already in the account (duplicate check before sending). */
  existingUrls: string[];
  initialTab?: "link" | "bulk" | "manual";
  onAdded: (p: PropertyView) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"link" | "bulk" | "manual">(initialTab);
  const [bulkText, setBulkText] = useState("");
  const [bulkResult, setBulkResult] = useState<BulkLine[] | null>(null);
  const preview = bulkText.trim() ? planBulkLinks(bulkText, existingUrls) : [];
  const readyCount = preview.filter((l) => l.status === "new").length;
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
      if (tab === "bulk") {
        if (readyCount === 0) return setError("Aucun lien prêt à ajouter : colle des liens d'annonces Airbnb, un par ligne.");
        setBusy(`Ajout de ${readyCount} logement${readyCount > 1 ? "s" : ""}…`);
        const res = await proFetch<{ lines: BulkLine[]; added: PropertyView[] }>("/api/pro/properties/bulk", { method: "POST", body: { text: bulkText } });
        res.added.forEach(onAdded);
        setBulkResult(res.lines);
        setBulkText("");
        return; // stays open: the owner reads the result line by line
      }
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
            ["bulk", "Plusieurs liens", ListPlus],
            ["manual", "Import manuel", PencilLine],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors sm:px-3.5 ${
              tab === id ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            <Icon size={14} aria-hidden /> {label}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-3">
        {tab === "bulk" ? (
          <>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Liens d&apos;annonces Airbnb, un par ligne ({BULK_MAX} max.)</span>
              <textarea
                className={`${inputClass} mt-1.5 min-h-40 font-mono text-[13.5px] sm:text-[13px]`}
                placeholder={"https://www.airbnb.fr/rooms/…\nhttps://www.airbnb.fr/rooms/…"}
                value={bulkText}
                onChange={(e) => {
                  setBulkText(e.target.value);
                  setBulkResult(null);
                }}
                spellCheck={false}
                data-bulk-input
              />
            </label>
            <BulkLines lines={bulkResult ?? preview} done={bulkResult !== null} />
            <p className="text-[13px] text-muted">
              {autoFetch
                ? "Chaque annonce sera lue au moment de son analyse, pas maintenant."
                : "La lecture automatique est désactivée : il faudra ajouter les photos de chaque logement avant de l'analyser."}
            </p>
          </>
        ) : tab === "link" ? (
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
                className="mt-1.5 block w-full text-[14px] text-muted file:mr-3 file:rounded-full file:border-0 file:bg-accent-soft file:px-4 file:py-2 file:font-semibold file:text-[#a94e2b]"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS))}
              />
              {files.length > 0 && <span className="mt-1 block text-[12.5px] text-muted">{files.length} photo{files.length > 1 ? "s" : ""} sélectionnée{files.length > 1 ? "s" : ""}</span>}
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-foreground">Lien de l&apos;annonce (facultatif)</span>
              <input className={`${inputClass} mt-1.5`} inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
          </>
        )}
      </div>

      {error && <p className="mt-3 text-[14px] text-[#a83a3a]">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={busy !== null}
          className={`inline-flex items-center justify-center rounded-full px-5 py-2.5 text-[15px] font-semibold transition-colors disabled:opacity-60 ${PRO.btn}`}
        >
          {busy ?? (tab === "bulk" ? (readyCount ? `Ajouter ${readyCount} logement${readyCount > 1 ? "s" : ""}` : "Ajouter les logements") : "Ajouter le logement")}
        </button>
        <p className="text-[12.5px] text-muted">Rien n&apos;est analysé ni facturé à l&apos;ajout.</p>
      </div>
    </section>
  );
}

const LINE_TONE: Record<BulkLine["status"], string> = {
  new: "text-[#2c6b45]",
  duplicate_in_paste: "text-muted",
  already_added: "text-muted",
  invalid: "text-[#a83a3a]",
  not_airbnb: "text-[#94531a]",
  not_listing: "text-[#a83a3a]",
  over_limit: "text-[#94531a]",
};

/** Verdict per pasted line (before sending), then what was really added. */
function BulkLines({ lines, done }: { lines: BulkLine[]; done: boolean }) {
  if (!lines.length) return null;
  const added = lines.filter((l) => l.status === "new").length;
  return (
    <div className="rounded-2xl border border-border bg-background" data-bulk-lines>
      <p className="border-b border-border px-4 py-2.5 text-[13.5px] font-medium text-foreground">
        {done
          ? `${added} logement${added > 1 ? "s" : ""} ajouté${added > 1 ? "s" : ""} · ${lines.length - added} ligne${lines.length - added > 1 ? "s" : ""} ignorée${lines.length - added > 1 ? "s" : ""}`
          : `${added} prêt${added > 1 ? "s" : ""} à ajouter sur ${lines.length} ligne${lines.length > 1 ? "s" : ""}`}
      </p>
      <ul className="max-h-60 divide-y divide-border overflow-auto">
        {lines.map((l) => (
          <li key={`${l.line}-${l.input}`} className="flex flex-col gap-0.5 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-bulk-line={l.status}>
            <span className="min-w-0 truncate font-mono text-[12.5px] text-foreground">
              <span className="mr-2 text-muted">{l.line}.</span>
              {l.input}
            </span>
            <span className={`shrink-0 text-[12.5px] font-semibold ${LINE_TONE[l.status]}`}>
              {done && l.status === "new" ? "Ajouté" : BULK_STATUS_LABEL[l.status]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
