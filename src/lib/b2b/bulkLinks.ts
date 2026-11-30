import { detectPlatform, normalizeListingUrl } from "@/lib/platforms";

// "Plusieurs liens" import: one Airbnb link per line, up to BULK_MAX. Pure
// and client-safe: the dashboard shows the same verdict per line before
// sending, and the server re-checks everything. Nothing is fetched here
// (no page read, no AI, no credit): a link only becomes a property.

export const BULK_MAX = 20;

export type BulkLineStatus =
  | "new" // valid Airbnb listing link, not in the account yet
  | "duplicate_in_paste" // same listing earlier in the pasted list
  | "already_added" // already one of the account's properties
  | "invalid" // not a link
  | "not_airbnb" // another platform: manual import instead
  | "not_listing" // an Airbnb link that is not a listing (/rooms/<id>)
  | "over_limit"; // beyond BULK_MAX valid lines

export interface BulkLine {
  line: number;
  input: string;
  status: BulkLineStatus;
  /** Normalized link, for "new" lines. */
  url: string | null;
}

/**
 * Identity of a listing across link variants: an Airbnb room id is the same
 * listing on airbnb.fr, airbnb.com or with tracking parameters.
 */
export function listingKey(rawUrl: string): string | null {
  const url = normalizeListingUrl(rawUrl);
  if (!url) return null;
  if (detectPlatform(url) === "airbnb") {
    const id = url.match(/\/rooms\/(?:plus\/)?(\d{5,})/)?.[1];
    if (id) return `airbnb:${id}`;
  }
  return url;
}

export function planBulkLinks(text: string, existingListingUrls: Iterable<string>): BulkLine[] {
  const existing = new Set<string>();
  for (const u of existingListingUrls) {
    const k = listingKey(u);
    if (k) existing.add(k);
  }
  const seen = new Set<string>();
  const out: BulkLine[] = [];
  let accepted = 0;
  text.split(/\r?\n/).forEach((raw, i) => {
    const input = raw.trim();
    if (!input) return;
    const line = i + 1;
    const platform = detectPlatform(input);
    if (!platform) return void out.push({ line, input, status: "invalid", url: null });
    if (platform !== "airbnb") return void out.push({ line, input, status: "not_airbnb", url: null });
    const key = listingKey(input);
    if (!key || !key.startsWith("airbnb:")) return void out.push({ line, input, status: "not_listing", url: null });
    if (seen.has(key)) return void out.push({ line, input, status: "duplicate_in_paste", url: null });
    seen.add(key);
    if (existing.has(key)) return void out.push({ line, input, status: "already_added", url: null });
    if (accepted >= BULK_MAX) return void out.push({ line, input, status: "over_limit", url: null });
    accepted++;
    out.push({ line, input, status: "new", url: normalizeListingUrl(input) });
  });
  return out;
}

export const BULK_STATUS_LABEL: Record<BulkLineStatus, string> = {
  new: "Prêt à ajouter",
  duplicate_in_paste: "En double dans la liste",
  already_added: "Déjà dans tes logements",
  invalid: "Lien invalide",
  not_airbnb: "Autre plateforme : utilise l'import manuel",
  not_listing: "Ce lien Airbnb n'est pas une annonce",
  over_limit: `Au-delà de ${BULK_MAX} liens`,
};
