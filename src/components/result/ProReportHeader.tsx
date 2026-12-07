import { CalendarDays, FileText, Images, ShieldAlert, Type } from "lucide-react";
import type { ProChecks } from "@/lib/proQuality";

// Top of a B2B (Conciergerie) report, in place of the B2C listing card and
// goal prompt: which platform, which property, when, and exactly what was
// analysed (the owner's title and description, the photos imported for the
// property). Then, when the report has it, what the AI took as declared,
// what it saw on the photos and what is left to confirm (lib/proRules.ts).
// Server component, plain strings only.

export interface ProReportHeaderProps {
  platformLabel: string;
  propertyName: string | null;
  listingTitle: string | null;
  photoUrl: string | null;
  createdAt: string;
  photoCount: number;
  descriptionLength: number | null;
  /** Read from the public listing page (link import): only the public summary and the first photos are seen. */
  fromLink?: { galleryTotal: number | null } | null;
  sources: { declared: string[]; visible: string[]; to_confirm: string[] } | null;
  /** lib/proQuality.ts: masked recommendations and warnings (absent on older reports). */
  checks?: ProChecks | null;
}

const PARIS = "Europe/Paris";

/** What the analysis did NOT see, from the coverage metadata only (never from the AI). */
export function notAnalysedItems(photoCount: number, fromLink: { galleryTotal: number | null } | null | undefined): string[] {
  if (fromLink) {
    const total = fromLink.galleryTotal;
    return [
      total && total > photoCount
        ? `${total === photoCount + 1 ? `Photo ${total}` : `Photos ${photoCount + 1} à ${total}`} de la galerie (au moins ${total} publiées)`
        : "Les photos suivantes de la galerie, s'il y en a",
      "Rubriques détaillées de l'annonce (équipements, règlement, horaires), avis voyageurs, prix et calendrier",
    ];
  }
  return [
    `Les photos de la galerie publiée qui n'ont pas été importées (seules les ${photoCount} photos importées ont été vues)`,
    "Avis voyageurs, prix, calendrier et statistiques de la plateforme",
  ];
}

function SourceList({ label, items, tone }: { label: string; items: string[]; tone: "fact" | "seen" | "check" | "none" }) {
  if (items.length === 0) return null;
  const dot = tone === "fact" ? "bg-[#2c6b45]" : tone === "seen" ? "bg-[#b8522d]" : tone === "check" ? "bg-[#94531a]" : "bg-[#a8a29e]";
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
        <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
        {label}
      </p>
      <ul className="mt-2 space-y-1.5">
        {items.slice(0, 8).map((i) => (
          <li key={i} className="text-[13.5px] leading-snug text-foreground">
            {i}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProReportHeader(p: ProReportHeaderProps) {
  const date = new Date(p.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: PARIS });
  const s = p.sources;
  const hasSources = Boolean(s && (s.declared.length || s.visible.length || s.to_confirm.length));
  return (
    <div className="mx-auto mb-8 w-full max-w-3xl space-y-4" data-pro-report-header>
      <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-card">
        <div className="flex items-start gap-4 p-4 sm:p-5">
          {p.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.photoUrl} alt="Photo n°1 importée pour ce logement" className="h-16 w-20 shrink-0 rounded-xl border border-border object-cover sm:h-[72px] sm:w-24" />
          )}
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-foreground px-2.5 py-0.5 text-[12px] font-semibold text-background" data-pro-platform>
                {p.platformLabel}
              </span>
              <span className="text-[12.5px] font-medium text-muted">Rapport GuestMirror Pro</span>
            </p>
            {p.propertyName && <p className="mt-1.5 text-[16px] font-semibold leading-snug text-foreground">{p.propertyName}</p>}
            {p.listingTitle && p.listingTitle !== p.propertyName && <p className="mt-0.5 line-clamp-2 text-[13.5px] text-muted">« {p.listingTitle} »</p>}
          </div>
        </div>
        <dl className="grid gap-x-4 gap-y-2 border-t border-border px-4 py-3 text-[13px] sm:grid-cols-2 sm:px-5">
          <div className="flex items-center gap-2 text-muted">
            <CalendarDays aria-hidden size={14} className="shrink-0" />
            <dt className="sr-only">Date de l&apos;analyse</dt>
            <dd>Analysé le {date}</dd>
          </div>
          <div className="flex items-center gap-2 text-muted">
            <Images aria-hidden size={14} className="shrink-0" />
            <dt className="sr-only">Photos analysées</dt>
            <dd>
              {p.fromLink
                ? `${p.photoCount === 1 ? "La première photo" : `Les ${p.photoCount} premières photos`} de la galerie${p.fromLink.galleryTotal && p.fromLink.galleryTotal > p.photoCount ? ` (sur au moins ${p.fromLink.galleryTotal} publiées)` : ""}`
                : `${p.photoCount} photo${p.photoCount > 1 ? "s" : ""} importée${p.photoCount > 1 ? "s" : ""} pour ce logement`}
            </dd>
          </div>
          <div className="flex items-center gap-2 text-muted">
            <Type aria-hidden size={14} className="shrink-0" />
            <dt className="sr-only">Titre analysé</dt>
            <dd>{p.fromLink ? "Titre lu sur l'annonce publique" : p.listingTitle ? "Titre fourni" : "Pas de titre fourni"}</dd>
          </div>
          <div className="flex items-center gap-2 text-muted">
            <FileText aria-hidden size={14} className="shrink-0" />
            <dt className="sr-only">Description analysée</dt>
            <dd>{p.fromLink ? "Description publique lue sur l'annonce (peut n'être qu'un résumé)" : p.descriptionLength ? `Description fournie (${p.descriptionLength.toLocaleString("fr-FR")} caractères)` : "Pas de description fournie"}</dd>
          </div>
        </dl>
      </div>

      {p.checks && ((p.checks.masked?.length ?? 0) > 0 || (p.checks.warnings ?? []).some((w) => w.target !== "photo_order")) && (
        <section aria-labelledby="pro-checks" className="rounded-[var(--radius-lg)] border border-[#94531a]/30 bg-[#fbeee0] p-4 text-[#94531a] sm:p-5" data-pro-checks>
          <h2 id="pro-checks" className="flex items-center gap-2 text-[15px] font-semibold">
            <ShieldAlert aria-hidden size={16} className="shrink-0" />
            Contrôles automatiques
          </h2>
          <ul className="mt-2 space-y-1.5 text-[13.5px] leading-snug">
            {(p.checks.warnings ?? []).filter((w) => w.target !== "photo_order").map((w) => (
              <li key={w.message} data-pro-warning>{w.message}</li>
            ))}
            {(p.checks.masked ?? []).map((m) => (
              <li key={m.section + m.title} data-pro-masked>
                Recommandation masquée (« {m.title} ») : {m.reason}.
              </li>
            ))}
          </ul>
        </section>
      )}

      {hasSources && s && (
        <section aria-labelledby="pro-sources" className="rounded-[var(--radius-lg)] border border-border bg-card p-4 sm:p-5" data-pro-sources>
          <h2 id="pro-sources" className="text-[15px] font-semibold text-foreground">
            Ce que l&apos;analyse a pris en compte
          </h2>
          <div className="mt-3 grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <SourceList label="Déclaré dans ton texte" items={s.declared} tone="fact" />
            <SourceList label="Visible sur les photos (non confirmé)" items={s.visible} tone="seen" />
            <SourceList label="À vérifier" items={s.to_confirm} tone="check" />
            <SourceList label="Non analysé" items={notAnalysedItems(p.photoCount, p.fromLink)} tone="none" />
          </div>
        </section>
      )}
    </div>
  );
}
