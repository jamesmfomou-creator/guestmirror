import { contentGap, EMPTY_FACTS, normalizeContent, type ListingContent } from "@/lib/listingContent";
import { PLATFORMS } from "@/lib/platforms";
import type { ProPlan } from "./quota";
import { startableAnalyses } from "./quota";
import type { BatchItem, BatchItemStatus, CreditSource, Property } from "./types";

// Grouped analysis engine (B2B v1), independent of where a listing comes
// from and of what triggers it. One call = one property analysed (or
// skipped): the trigger is a browser loop today (Vercel Hobby: no long
// background job), a cron or queue later, without changing this file.
//
// Money rules, in order:
//  1. an item is claimed atomically (never analysed twice by two workers);
//  2. no AI call unless a credit (or the daily cap) is available right now;
//  3. the analysis is idempotent per item (attempt id "b2b:<item id>");
//  4. a credit is consumed only for a stored analysis, never for a failure;
//  5. if the credit vanished meanwhile, the report stays locked ("locked")
//     and can be unlocked later like any B2C report.

export interface EngineDeps {
  claimNextItem(batchId: string): Promise<BatchItem | null>;
  getProperty(id: string): Promise<Property | null>;
  finishItem(itemId: string, r: { status: BatchItemStatus; analysisId?: string | null; errorCode?: string | null; creditSource?: CreditSource | null }): Promise<void>;
  refreshBatchStatus(batchId: string): Promise<string>;
  /** Current rights and activity, read fresh for each item. */
  plan(): Promise<ProPlan | null>;
  activity(): Promise<{ running: number; startedToday: number }>;
  airbnbAutoFetchEnabled(): boolean;
  /** Reads an Airbnb listing from its link (B2C extraction). */
  fetchAirbnb(url: string): Promise<{ ok: true; content: ListingContent } | { ok: false; errorCode: string }>;
  loadImages(paths: string[]): Promise<ListingContent["images"]>;
  /** Runs (or finds, for the same attempt id) the analysis; returns its id. */
  runAnalysis(content: ListingContent, attemptId: string): Promise<{ analysisId: string; score: number }>;
  tagAnalysis(analysisId: string, tag: { propertyId: string; platform: string; source: string; batchItemId: string }): Promise<void>;
  consumeCredit(grantId: string, analysisId: string): Promise<{ outcome: string; source?: "monthly" | "pack" | null }>;
  track(event: string, props: Record<string, unknown>): Promise<void>;
}

export type StepResult =
  | { done: true; batchStatus: string }
  | { done: false; itemId: string; propertyId: string; status: BatchItemStatus; errorCode: string | null; analysisId: string | null };

/** The content of a property from what it stores (manual import, or a manual fallback). */
async function storedContent(p: Property, deps: EngineDeps): Promise<ListingContent> {
  return normalizeContent({
    platform: p.platform,
    source: p.source === "pms" ? "pms" : "manual",
    listingUrl: p.listingUrl,
    title: p.manualTitle,
    description: p.manualDescription,
    images: p.imagePaths.length ? await deps.loadImages(p.imagePaths) : [],
    facts: { ...EMPTY_FACTS, city: p.city, propertyType: p.propertyType, guestCapacity: p.guestCapacity, nightlyPrice: p.nightlyPrice },
    galleryImageCount: null,
  });
}

/**
 * The content to analyse, with the fallbacks: an Airbnb link is read only
 * while the switch allows it; a failed or disabled read falls back to the
 * manual import if the property has one; otherwise "manual_import_required".
 */
export async function resolveContent(
  p: Property,
  deps: EngineDeps
): Promise<{ ok: true; content: ListingContent } | { ok: false; errorCode: string }> {
  const hasManual = p.imagePaths.length > 0;
  if (p.source === "link" && p.listingUrl && PLATFORMS[p.platform].linkFetch) {
    if (deps.airbnbAutoFetchEnabled()) {
      const fetched = await deps.fetchAirbnb(p.listingUrl);
      if (fetched.ok) {
        const c = normalizeContent({
          ...fetched.content,
          facts: {
            ...fetched.content.facts,
            city: fetched.content.facts.city ?? p.city,
            propertyType: p.propertyType ?? fetched.content.facts.propertyType,
            nightlyPrice: p.nightlyPrice ?? fetched.content.facts.nightlyPrice,
          },
        });
        if (!contentGap(c)) return { ok: true, content: c };
      }
      if (!hasManual) return { ok: false, errorCode: fetched.ok ? "manual_import_required" : "extraction_failed" };
    } else if (!hasManual) {
      return { ok: false, errorCode: "manual_import_required" };
    }
  }
  const c = await storedContent(p, deps);
  return contentGap(c) ? { ok: false, errorCode: "manual_import_required" } : { ok: true, content: c };
}

export async function processNextItem(batchId: string, deps: EngineDeps): Promise<StepResult> {
  // Credits first: when nothing can start, leave the queue untouched.
  const plan = await deps.plan();
  if (!plan) return { done: true, batchStatus: await deps.refreshBatchStatus(batchId) };
  const before = await deps.activity();

  const item = await deps.claimNextItem(batchId);
  if (!item) return { done: true, batchStatus: await deps.refreshBatchStatus(batchId) };

  const finish = async (status: BatchItemStatus, extra: { analysisId?: string | null; errorCode?: string | null; creditSource?: CreditSource | null } = {}) => {
    await deps.finishItem(item.id, { status, ...extra });
    await deps.refreshBatchStatus(batchId);
    await deps.track(status === "completed" ? "b2b_item_completed" : status === "locked" ? "b2b_item_locked" : "b2b_item_not_completed", {
      batch_id: batchId,
      batch_item_id: item.id,
      status,
      error_code: extra.errorCode ?? null,
      credit_source: extra.creditSource ?? null,
      analysis_id: extra.analysisId ?? null,
    });
    return { done: false as const, itemId: item.id, propertyId: item.propertyId, status, errorCode: extra.errorCode ?? null, analysisId: extra.analysisId ?? null };
  };

  // `before.running` counts this item only if it was already running (a
  // reclaimed stale item); the others are running elsewhere.
  const othersRunning = Math.max(0, before.running);
  if (startableAnalyses(plan, { running: othersRunning, startedToday: before.startedToday }) <= 0) {
    return finish("skipped", { errorCode: plan.kind === "conciergerie" ? "no_credit" : "daily_cap_reached" });
  }

  const property = await deps.getProperty(item.propertyId);
  if (!property) return finish("skipped", { errorCode: "property_removed" });
  if (!PLATFORMS[property.platform].analysisReady) return finish("skipped", { errorCode: "platform_not_ready" });

  let content: ListingContent;
  try {
    const resolved = await resolveContent(property, deps);
    if (!resolved.ok) return finish(resolved.errorCode === "extraction_failed" ? "failed" : "skipped", { errorCode: resolved.errorCode });
    content = resolved.content;
  } catch {
    return finish("failed", { errorCode: "content_unavailable" });
  }

  let analysisId: string;
  try {
    ({ analysisId } = await deps.runAnalysis(content, `b2b:${item.id}`));
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    return finish("failed", { errorCode: typeof code === "string" ? code.slice(0, 60) : "analysis_failed" });
  }

  try {
    await deps.tagAnalysis(analysisId, { propertyId: property.id, platform: content.platform, source: content.source, batchItemId: item.id });
  } catch {
    // The report exists and is reachable from the batch item: tagging is a convenience.
  }

  if (plan.kind === "unlimited") return finish("completed", { analysisId, creditSource: "unlimited" });

  try {
    const credit = await deps.consumeCredit(plan.grantId, analysisId);
    if (credit.outcome === "consumed" || credit.outcome === "already") {
      return finish("completed", { analysisId, creditSource: credit.source ?? "monthly" });
    }
    return finish("locked", { analysisId, errorCode: "no_credit" });
  } catch {
    return finish("locked", { analysisId, errorCode: "credit_error" });
  }
}
