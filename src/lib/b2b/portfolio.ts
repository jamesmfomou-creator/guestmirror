import { resolveImageUrl, resolveImageUrls } from "@/lib/images";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";
import { airbnbAutoFetchEnabled } from "./runtime";
import { B2B_LIMITS, startableAnalyses, type ProPlan } from "./quota";
import * as store from "./store";
import type { BatchRun, Property, PropertyLastAnalysis } from "./types";

// What the dashboard receives (server -> browser). The owner's own data
// only: property fields, photo links signed for one hour, figures of the
// last analysis. Never another account's row, never report content.

export interface PropertyView {
  id: string;
  name: string;
  platform: PlatformId;
  platformLabel: string;
  source: Property["source"];
  listingUrl: string | null;
  manualTitle: string | null;
  manualDescription: string | null;
  photos: { path: string; url: string }[];
  city: string | null;
  propertyType: string | null;
  guestCapacity: string | null;
  nightlyPrice: string | null;
  /** Can be analysed now, or why not. */
  readiness: "ready" | "platform_not_ready" | "manual_import_required";
  last: PropertyLastAnalysis | null;
  /**
   * Thumbnail: the owner's own imported photo, else the first photo stored
   * with the last report (copied to our bucket when that report was made).
   * Never a hotlink to the platform's servers; null -> placeholder.
   */
  thumbnail: string | null;
}

export interface PlanView {
  kind: ProPlan["kind"];
  /** Analyses that may still be queued (credits minus queued/running items). */
  startable: number;
  /** Items queued or running now, each holding (or about to hold) a credit. */
  pending: number;
  /** Monthly analyses left, and the monthly quota. */
  monthly: number;
  quota: number;
  /** Unused pack analyses (never expire). */
  extra: number;
  periodEnd: string | null;
  blockedReason: ProPlan["blockedReason"];
}

export interface PortfolioView {
  plan: PlanView;
  properties: PropertyView[];
  batches: BatchRun[];
  limits: typeof B2B_LIMITS;
  airbnbAutoFetch: boolean;
}

export function readinessOf(p: Property, autoFetch: boolean): PropertyView["readiness"] {
  if (!PLATFORMS[p.platform].analysisReady) return "platform_not_ready";
  if (p.imagePaths.length > 0) return "ready";
  if (p.source === "link" && p.listingUrl && PLATFORMS[p.platform].linkFetch && autoFetch) return "ready";
  return "manual_import_required";
}

export async function toPropertyView(p: Property, last: PropertyLastAnalysis | null, autoFetch: boolean): Promise<PropertyView> {
  const urls = p.imagePaths.length ? await resolveImageUrls(p.imagePaths) : [];
  const reportPhoto = last?.imagePath && !/^https?:/i.test(last.imagePath) ? await resolveImageUrl(last.imagePath) : null;
  const thumbnail = urls[0] || (reportPhoto && !/^https?:\/\/(?![^/]*supabase)/i.test(reportPhoto) ? reportPhoto : null);
  return {
    id: p.id,
    name: p.name,
    platform: p.platform,
    platformLabel: PLATFORMS[p.platform].label,
    source: p.source,
    listingUrl: p.listingUrl,
    manualTitle: p.manualTitle,
    manualDescription: p.manualDescription,
    photos: p.imagePaths.map((path, i) => ({ path, url: urls[i] ?? "" })),
    city: p.city,
    propertyType: p.propertyType,
    guestCapacity: p.guestCapacity,
    nightlyPrice: p.nightlyPrice,
    readiness: readinessOf(p, autoFetch),
    last,
    thumbnail,
  };
}

export function planView(plan: ProPlan, counts: { pending: number }): PlanView {
  return {
    kind: plan.kind,
    startable: startableAnalyses(plan, counts),
    pending: counts.pending,
    monthly: plan.monthly,
    quota: plan.quota,
    extra: plan.extra,
    periodEnd: plan.periodEnd,
    blockedReason: plan.blockedReason,
  };
}

export async function getPortfolio(email: string, plan: ProPlan): Promise<PortfolioView> {
  const autoFetch = airbnbAutoFetchEnabled();
  const [properties, batches, counts] = await Promise.all([store.listProperties(email), store.listBatches(email, 5), store.activityCounts(email)]);
  const last = await store.lastAnalyses(properties.map((p) => p.id));
  return {
    plan: planView(plan, counts),
    properties: await Promise.all(properties.map((p) => toPropertyView(p, last[p.id] ?? null, autoFetch))),
    batches,
    limits: B2B_LIMITS,
    airbnbAutoFetch: autoFetch,
  };
}
