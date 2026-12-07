import type { BatchItemStatus } from "@/lib/b2b/types";

/** Dates are shown in Paris time on the server and in the browser alike (no hydration mismatch). */
export const PARIS = "Europe/Paris";

/**
 * "30 nov. à 12:57", identical on the server and in every browser: date and
 * time formatted separately (engines join them differently: "à" vs ",").
 */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: PARIS });
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: PARIS });
  return `${date} à ${time}`;
}

// French wording of the B2B dashboard states. Plain, honest messages: what
// happened and what the owner can do, never a technical code.

export const ITEM_STATUS: Record<BatchItemStatus, string> = {
  queued: "En attente",
  running: "En cours d'analyse…",
  completed: "Terminé",
  locked: "Terminé — rapport à débloquer",
  failed: "Échec",
  skipped: "Non analysé",
  canceled: "Annulé",
};

export function reasonLabel(code: string | null | undefined, platformLabel?: string): string | null {
  if (!code) return null;
  switch (code) {
    case "no_credit":
      return "Plus d'analyse disponible : aucun crédit n'a été utilisé.";
    case "already_running":
      return "Déjà en cours d'analyse (dans un autre onglet ou une autre analyse groupée).";
    case "interrupted":
      return "Analyse interrompue (onglet fermé ou connexion perdue). Aucun crédit n'a été utilisé ; tu peux relancer.";
    case "platform_not_ready":
      return `L'analyse des annonces ${platformLabel ?? "de cette plateforme"} arrive bientôt.`;
    case "manual_import_required":
      return "Ajoute les photos de l'annonce (import manuel) pour l'analyser.";
    case "extraction_failed":
    case "invalid_url":
    case "fetch_failed":
    case "parse_failed":
    case "no_images":
    case "image_download_failed":
      return "L'annonce n'a pas pu être lue automatiquement : ajoute ses photos (import manuel).";
    case "no_access":
      return "Ton abonnement GuestMirror Pro n'est plus actif : aucune analyse n'a été lancée.";
    case "property_removed":
      return "Logement retiré de ton espace.";
    case "ai_budget_exhausted":
    case "ai_budget_unavailable":
      return "Analyse momentanément suspendue (capacité d'analyse atteinte). Aucun crédit n'a été utilisé ; tu peux relancer plus tard.";
    case "credit_error":
      return "Analyse faite, mais le crédit n'a pas pu être vérifié : débloque le rapport depuis sa page.";
    default:
      return "L'analyse n'a pas pu être réalisée. Aucun crédit n'a été utilisé ; tu peux relancer.";
  }
}

export const READINESS: Record<"ready" | "platform_not_ready" | "manual_import_required", { label: string; tone: "ok" | "wait" | "todo" }> = {
  ready: { label: "Prêt à analyser", tone: "ok" },
  manual_import_required: { label: "Import manuel requis", tone: "todo" },
  platform_not_ready: { label: "Bientôt disponible", tone: "wait" },
};
