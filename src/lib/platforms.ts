import { isAirbnbUrl } from "@/lib/airbnbUrl";

// Multi-platform foundation (B2B v1). Pure and client-safe: used by the
// dashboard to label a pasted link, and by the server to tag properties and
// analyses. Recognising a link never fetches it.
//
// Platform readiness: the analysis prompt (lib/ai.ts) is written for Airbnb
// listings (its title rules are Airbnb's). Until a platform has its own
// validated criteria, its properties can be stored but are not analysed:
// the batch engine skips them with "platform_not_ready" instead of producing
// a report that would apply Airbnb's rules to a Booking.com listing.

export const PLATFORM_IDS = ["airbnb", "booking", "abritel", "vrbo", "other", "unknown"] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

export interface PlatformInfo {
  id: PlatformId;
  label: string;
  /** Analysis criteria validated for this platform. */
  analysisReady: boolean;
  /**
   * The listing page may be read automatically from its link. Only Airbnb,
   * as in the B2C journey, and behind its own switch (airbnbAutoFetchEnabled).
   * Booking.com and Vrbo/Abritel forbid automated collection in their terms:
   * their listings come from a manual import or a PMS.
   */
  linkFetch: boolean;
}

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  airbnb: { id: "airbnb", label: "Airbnb", analysisReady: true, linkFetch: true },
  booking: { id: "booking", label: "Booking.com", analysisReady: false, linkFetch: false },
  abritel: { id: "abritel", label: "Abritel", analysisReady: false, linkFetch: false },
  vrbo: { id: "vrbo", label: "Vrbo", analysisReady: false, linkFetch: false },
  other: { id: "other", label: "Autre plateforme", analysisReady: false, linkFetch: false },
  unknown: { id: "unknown", label: "Plateforme non précisée", analysisReady: true, linkFetch: false },
};

export function isPlatformId(value: unknown): value is PlatformId {
  return typeof value === "string" && (PLATFORM_IDS as readonly string[]).includes(value);
}

function parse(rawUrl: string): URL | null {
  try {
    const url = new URL(rawUrl.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Which platform a listing link belongs to. `null` when the text is not an
 * http(s) URL at all; "other" for a valid URL of an unknown site.
 */
export function detectPlatform(rawUrl: string): PlatformId | null {
  const url = parse(rawUrl);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (isAirbnbUrl(url.toString())) return "airbnb";
  if (/(^|\.)booking\.com$/.test(host)) return "booking";
  if (/(^|\.)abritel\.fr$/.test(host)) return "abritel";
  if (/(^|\.)vrbo\.com$/.test(host) || /(^|\.)homeaway\.[a-z.]+$/.test(host)) return "vrbo";
  return "other";
}

/**
 * A stable form of a listing link, so the same listing pasted twice (with
 * tracking parameters, another language subdomain...) is recognised as one
 * property. Keeps scheme + host + path; drops query and fragment except the
 * few parameters that identify a listing.
 */
export function normalizeListingUrl(rawUrl: string): string | null {
  const url = parse(rawUrl);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const platform = detectPlatform(url.toString());
  // Airbnb share links (abnb.me) and Vrbo's ?unitId identify the listing.
  const keep = platform === "vrbo" ? ["unitId"] : [];
  const params = new URLSearchParams();
  for (const k of keep) {
    const v = url.searchParams.get(k);
    if (v) params.set(k, v);
  }
  const query = params.toString();
  return `https://${host}${path}${query ? `?${query}` : ""}`;
}

/** Short default name for a property added from a link ("Airbnb · 12345678"). */
export function defaultPropertyName(rawUrl: string): string {
  const platform = detectPlatform(rawUrl) ?? "unknown";
  const url = parse(rawUrl);
  const id = url?.pathname.match(/(\d{5,})/)?.[1] ?? url?.pathname.split("/").filter(Boolean).pop() ?? "";
  const label = PLATFORMS[platform].label;
  return id ? `${label} · ${id.slice(0, 40)}` : label;
}
