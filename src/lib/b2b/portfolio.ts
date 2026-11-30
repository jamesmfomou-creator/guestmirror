import { resolveImageUrls } from "@/lib/images";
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
}

export interface PlanView {
  kind: ProPlan["kind"];
  /** Analyses that may start now (credits or daily cap, minus running ones). */
  startable: number;
  monthly: number | null;
  extra: number | null;
  quota: number | null;
  periodEnd: string | null;
  blockedReason: string | null;
  dailyCap: number | null;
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
  };
}

export function planView(plan: ProPlan, counts: { running: number; startedToday: number }): PlanView {
  const startable = startableAnalyses(plan, counts);
  if (plan.kind === "conciergerie") {
    return { kind: plan.kind, startable, monthly: plan.monthly, extra: plan.extra, quota: plan.quota, periodEnd: plan.periodEnd, blockedReason: plan.blockedReason, dailyCap: null };
  }
  return { kind: plan.kind, startable, monthly: null, extra: null, quota: null, periodEnd: null, blockedReason: null, dailyCap: B2B_LIMITS.unlimitedDailyCap };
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
